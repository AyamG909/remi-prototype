// Tests for the step, points and session rules. Run with: node test-steps.mjs
import { readFileSync } from 'node:fs';
import { firstTry, firstPlace, stepAt, score, tryAgain, isUnfinished, playList, percent, sessionsInARow, readyToMoveUp } from './practice.js';

const file = JSON.parse(readFileSync(new URL('./steps.json', import.meta.url)));
const level = (id) => file.levels.find((l) => l.id === id);
let bad = 0, count = 0;
function check(name, got, want) {
  count++;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log((ok ? 'ok    ' : 'WRONG ') + name + (ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));
}

// The steps file
const steps = file.levels.flatMap((l) => l.steps);
check('step numbers', steps.map((s) => s.id), ['I.1', 'II.1', 'II.2', 'II.3', 'II.4', 'III.1', 'III.2', 'III.3', 'IV.1', 'IV.2', 'IV.3', 'IV.4']);
check('not marked as checked by a therapist', file.checkedByTherapist, false);
check('only Level I is not scored', file.levels.map((l) => l.scored), [false, true, true, true]);
check('most points for a phrase', file.levels.map((l) => l.steps.reduce((n, s) => n + s.max, 0)), [0, 6, 5, 9]);

// Every step: what each answer gives, as [result, points, possible, step after]
const LEFT = { II: 'II.1', III: 'III.1', IV: 'IV.1' };
for (const l of file.levels.filter((x) => x.scored)) l.steps.forEach((s, i) => {
  const next = l.steps[i + 1], on = (p) => [next ? 'next' : 'finished', p, s.max, (next || l.steps[0]).id];
  const left = ['dropped', 0, s.max, LEFT[l.id]];
  const got = (place, answer) => { const r = score(l, place, answer); return [r.result, r.points, r.possible, r.place.stepId]; };
  const first = firstTry(s.id), retry = tryAgain({ ...first, state: 'backup' });
  if (s.rule === 'single') check(`${s.id} yes, no`, [got(first, 'yes'), got(first, 'no')], [on(1), left]);
  if (s.rule === 'cue') check(`${s.id} yes, after first sound, no`, ['yes', 'cue', 'no'].map((a) => got(first, a)), [on(2), on(1), left]);
  if (s.rule === 'backup') {
    check(`${s.id} first no: backup, no points yet`, score(l, first, 'no'), { result: 'backup', place: { stepId: s.id, state: 'backup', points: 0 }, points: 0, possible: 0 });
    check(`${s.id} no on the retry: left, no second backup`, got(retry, 'no'), left);
    if (!s.bonus) check(`${s.id} yes, yes on the retry`, [got(first, 'yes'), got(retry, 'yes')], [on(2), on(1)]);
    else check(`${s.id} yes, yes on the retry: ask the wider question`, [first, retry].map((p) => { const r = score(l, p, 'yes'); return [r.result, r.possible, r.place.points]; }), [['bonus', 0, 2], ['bonus', 0, 1]]);
  }
});

// What Play runs in the backup state
const backupOf = (l, id) => playList(level(l), { stepId: id, state: 'backup', points: 0 });
const play = (l, id) => stepAt(level(l), { stepId: id }).play;
check('backup for III.2 is one sing run that fades, no solo first', backupOf('III', 'III.2'), [{ do: 'sing', who: 'fade', times: 1, tap: true }]);
check('backup for III.3 is all of III.2', backupOf('III', 'III.3'), play('III', 'III.2'));
check('backup for IV.1 is its own', backupOf('IV', 'IV.1'), stepAt(level('IV'), { stepId: 'IV.1' }).backupPlay);
check('backup for IV.2 is one speechsong run that fades', backupOf('IV', 'IV.2'), [{ do: 'speechsong', who: 'fade', times: 1, tap: true }]);
check('backup for IV.3 is all of IV.2', backupOf('IV', 'IV.3'), play('IV', 'IV.2'));
check('backup for IV.4 is all of IV.3', backupOf('IV', 'IV.4'), play('IV', 'IV.3'));
check('the retry plays the step itself', playList(level('III'), { stepId: 'III.3', state: 'retry', points: 0 }), play('III', 'III.3'));

// Ending a session in the middle of a step: that step gives no points and adds nothing to the total.
function endAfter(id, answers) { // 't' means the backup was played and the step is tried again
  const l = level(id); let place = firstPlace(l), points = 0, possible = 0;
  for (const a of answers) {
    if (a === 't') { place = tryAgain(place); continue; }
    const r = score(l, place, a); place = r.place; points += r.points; possible += r.possible;
  }
  return { points, possible, unfinished: isUnfinished(place), nextSession: firstTry(place.stepId) };
}
const ended = (points, possible, unfinished, stepId) => ({ points, possible, unfinished, nextSession: { stepId, state: 'first', points: 0 } });
check('end during a backup', endAfter('III', ['yes', 'no']), ended(1, 1, true, 'III.2'));
check('end during a retry', endAfter('III', ['yes', 'no', 't']), ended(1, 1, true, 'III.2'));
check('end during the wider question', endAfter('IV', ['yes', 'yes', 'yes', 'yes']), ended(6, 6, true, 'IV.4'));
check('end between steps: nothing is lost', endAfter('III', ['yes', 'yes']), ended(3, 3, false, 'III.3'));

// IV.4 failed on the retry: 0 of 3, the phrase is left and the wider question is not asked.
check('IV.4 failed on the retry', score(level('IV'), tryAgain({ stepId: 'IV.4', state: 'backup', points: 0 }), 'no'),
  { result: 'dropped', place: { stepId: 'IV.1', state: 'first', points: 0 }, points: 0, possible: 3 });

// The chapter's two worked examples. Each number is the points for one step. They are turned
// into the therapist's answers and played through the rules.
function session(id, phrases) {
  const l = level(id), total = { level: id, points: 0, possible: 0 };
  for (const phrase of phrases) {
    let place = firstPlace(l), result;
    for (const want of phrase) {
      const step = stepAt(l, place);
      const top = step.max - (step.bonus || 0);
      let answers;
      if (step.rule === 'single') answers = [want ? 'yes' : 'no'];
      else if (!want) answers = ['no', 'no'];
      else if (step.bonus) answers = { 3: ['yes', 'yes'], 2: ['yes', 'no'], 1: ['no', 'yes', 'no'] }[want];
      else answers = want === top ? ['yes'] : ['no', 'yes'];
      let earned = 0;
      for (const a of answers) {
        if (place.state === 'backup') place = tryAgain(place);
        const r = score(l, place, a); ({ place, result } = r);
        earned += r.points; total.possible += r.possible;
      }
      if (earned !== want) total.wrong = `${step.id} gave ${earned}, not ${want}`;
      total.points += earned;
    }
    if (!['finished', 'dropped'].includes(result)) total.wrong = 'a phrase did not end';
  }
  return { ...total, percent: percent(total) };
}
check('worked example, Level III', session('III', [[1, 2, 2], [1, 1, 1], [1, 1, 2], [1, 1, 0], [1, 0]]), { level: 'III', points: 15, possible: 23, percent: 65 });
check('worked example, Level IV', session('IV', [[2, 2, 1, 2], [2, 1, 1, 3], [1, 2, 2, 3], [2, 2, 2, 1], [2, 2, 2, 2]]), { level: 'IV', points: 37, possible: 45, percent: 82 });

// Moving up
const rule = file.levelUp, s = (points, possible, l = 'II') => ({ date: '2026-12-25', level: l, points, possible, phrases: [] });
const good = (n) => Array(n).fill(s(18, 20));
check('10 sessions at 90%', readyToMoveUp(good(10), 'II', rule), true);
check('9 sessions at 90%', readyToMoveUp(good(9), 'II', rule), false);
check('a low session breaks the run', sessionsInARow([...good(9), s(17, 20), ...good(3)], 'II', 90), 3);
check('sessions at another level do not count', readyToMoveUp(good(10), 'III', rule), false);
check('a different rule', readyToMoveUp(good(5), 'II', { percent: 90, sessionsInARow: 5 }), true);
check('89.6% shows as 89 and does not count', [percent(s(112, 125)), sessionsInARow([s(112, 125)], 'II', 90)], [89, 0]);

check('the wider question in IV.4 plays its own question', playList(level('IV'), { stepId: 'IV.4', state: 'bonus', points: 2 })[0].text, 'wider');

console.log(`\n${count - bad} of ${count} step checks pass`);
if (bad) process.exitCode = 1;
