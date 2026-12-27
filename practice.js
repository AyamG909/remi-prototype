// The rules for moving through the MIT steps, giving points and moving up a level.
// Pure functions: no screen, no sound, no saving. Test them with: node test-steps.mjs
//
// The therapist taps the result of each try. Nothing here listens to anyone.
//
// Each step in steps.json has a rule:
//   none    not scored (Level I)
//   single  1 point, or 0 and the phrase is left
//   cue     2 points, 1 if the first sound was given, or 0 and the phrase is left
//   backup  2 points. If the first try fails, an easier step is played as a backup and the step is
//           tried once more: 1 point, or 0 and the phrase is left. There is never a second backup.
//
// A "place" says where a phrase is inside a level:
//   stepId  the step being practised, such as 'III.2'
//   state   'first'   the first try
//           'backup'  the first try failed, so the backup is being played (not scored)
//           'retry'   the second and last try
//           'bonus'   step IV.4 only: was a wider question answered too?
//   points  points already earned in this step while the bonus is asked, otherwise 0

export function firstTry(stepId) { return { stepId, state: 'first', points: 0 }; }
export function firstPlace(level) { return firstTry(level.steps[0].id); }
export function stepAt(level, place) { return level.steps.find((s) => s.id === place.stepId); }

// The therapist's answer after a try: 'yes', 'cue' (correct after the first sound) or 'no'.
// Gives back { result, place, points, possible }. result is one of:
//   next      go on to the next step with the same phrase
//   finished  that was the last step: choose another phrase
//   dropped   leave this phrase: choose another
//   backup    play the backup, then try again
//   bonus     ask whether a wider question was answered
// possible is 0 until the step is finished, so an unfinished step never counts.
export function score(level, place, answer) {
  const step = stepAt(level, place), yes = answer !== 'no';
  const leave = { result: 'dropped', place: firstPlace(level), points: 0, possible: step.max };
  const goOn = (points) => {
    const next = level.steps[level.steps.indexOf(step) + 1];
    return { result: next ? 'next' : 'finished', place: next ? firstTry(next.id) : firstPlace(level), points, possible: step.max };
  };
  if (place.state === 'bonus') return goOn(place.points + (yes ? step.bonus : 0));
  if (step.rule === 'single') return yes ? goOn(1) : leave;
  if (step.rule === 'cue') return yes ? goOn(answer === 'cue' ? 1 : 2) : leave;
  // backup
  if (!yes && place.state === 'retry') return leave;
  if (!yes) return { result: 'backup', place: { ...place, state: 'backup' }, points: 0, possible: 0 };
  const points = place.state === 'retry' ? 1 : 2;
  if (step.bonus) return { result: 'bonus', place: { ...place, state: 'bonus', points }, points: 0, possible: 0 };
  return goOn(points);
}

// After the backup has been played: the second and last try.
export function tryAgain(place) { return { ...place, state: 'retry' }; }

// Has this step been tried but not finished? If the session ends now, the step is not counted,
// and the next session begins it again with firstTry.
export function isUnfinished(place) { return place.state !== 'first'; }

// What Play should run now: the step itself, its backup, or the wider question in IV.4.
export function playList(level, place) {
  const step = stepAt(level, place);
  if (place.state === 'bonus') return [{ do: 'ask', text: 'wider', sung: false, tap: false }, { do: 'turn', tap: false }];
  if (place.state !== 'backup') return step.play;
  if (step.backupPlay) return step.backupPlay; // IV.1 has its own
  const easier = level.steps.find((s) => s.id === step.backup);
  // A "together" step (III.1 or IV.1) used as a backup is one single run: start together, then fade.
  const last = easier.play[easier.play.length - 1];
  if (last.who === 'together' || last.who === 'fade') return [{ ...last, who: 'fade', times: 1 }];
  return easier.play;
}

// A session is { date, level, points, possible, phrases }.
// Rounded down, so 89.6% never shows as 90%.
export function percent(session) { return session.possible ? Math.floor((session.points * 100) / session.possible) : 0; }

// How many of the latest sessions in a row are at this level and reach the wanted percentage?
export function sessionsInARow(sessions, levelId, wanted) {
  let n = 0;
  for (let i = sessions.length - 1; i >= 0; i--) {
    const s = sessions[i];
    if (s.level !== levelId || !s.possible || s.points * 100 < wanted * s.possible) break;
    n++;
  }
  return n;
}
// Only a suggestion. The therapist decides.
export function readyToMoveUp(sessions, levelId, rule) {
  return sessionsInARow(sessions, levelId, rule.percent) >= rule.sessionsInARow;
}
