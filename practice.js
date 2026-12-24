// The rules for moving through the MIT steps, scoring a session and moving up a level.
// Pure functions: no screen, no sound, no saving. Test them with: node test-steps.mjs
//
// The therapist says whether each try was correct. Nothing here listens to anyone.
//
// A "place" says where a phrase is inside a level:
//   stepId    the step being practised, such as 'III.2'
//   returned  true if a failed later step sent the phrase back here
//   asking    true while the therapist must choose what to do after a failed try

export function firstPlace(level) { return { stepId: level.steps[0].id, returned: false, asking: false }; }

// One scored try. Gives back { result, place }. result is one of:
//   next      go on to the next step with the same phrase
//   finished  that was the last step: choose another phrase
//   dropped   leave this phrase: choose another
//   back      return to an earlier step with the same phrase
//   again     do the same step again
//   ask       the chapter gives no rule, so the therapist decides (see choose below)
export function score(level, place, correct) {
  const at = level.steps.findIndex((s) => s.id === place.stepId), step = level.steps[at];
  const to = (stepId, returned = false) => ({ stepId, returned, asking: false });
  if (correct) {
    const next = level.steps[at + 1];
    return next ? { result: 'next', place: to(next.id) } : { result: 'finished', place: firstPlace(level) };
  }
  // A phrase that was sent back and then fails again is dropped, whatever this step's own rule is.
  if (place.returned || step.onFail.do === 'drop') return { result: 'dropped', place: firstPlace(level) };
  if (step.onFail.do === 'back') return { result: 'back', place: to(step.onFail.to, true) };
  if (step.onFail.do === 'again') return { result: 'again', place: to(step.id) };
  return { result: 'ask', place: { ...place, asking: true } };
}

// Is there an earlier step in this level to go back to?
export function canGoBack(level, place) { return level.steps[0].id !== place.stepId; }

// The therapist's answer after 'ask': 'again', 'back' (one step) or 'leave' (this phrase).
export function choose(level, place, choice) {
  const at = level.steps.findIndex((s) => s.id === place.stepId);
  if (choice === 'leave') return { result: 'dropped', place: firstPlace(level) };
  const step = choice === 'back' && at > 0 ? level.steps[at - 1] : level.steps[at];
  return { result: step === level.steps[at] ? 'again' : 'back', place: { stepId: step.id, returned: false, asking: false } };
}

// A session is { date, level, tries, correct }. Rounded down, so 89.6% never shows as 90%.
export function percent(session) { return session.tries ? Math.floor((session.correct * 100) / session.tries) : 0; }

// How many of the latest sessions in a row are at this level and reach the wanted percentage?
export function sessionsInARow(sessions, levelId, wanted) {
  let n = 0;
  for (let i = sessions.length - 1; i >= 0; i--) {
    const s = sessions[i];
    if (s.level !== levelId || !s.tries || s.correct * 100 < wanted * s.tries) break;
    n++;
  }
  return n;
}
// Only a suggestion. The therapist must press Move up.
export function readyToMoveUp(sessions, levelId, rule) {
  return sessionsInARow(sessions, levelId, rule.percent) >= rule.sessionsInARow;
}
