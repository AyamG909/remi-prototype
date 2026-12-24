// Tests for the step and session rules. Run with: node test-steps.mjs
import { readFileSync } from 'node:fs';
import { firstPlace, score, choose, canGoBack, percent, sessionsInARow, readyToMoveUp } from './practice.js';

const file = JSON.parse(readFileSync(new URL('./steps.json', import.meta.url)));
const level = (id) => file.levels.find((l) => l.id === id);
const at = (stepId, returned = false) => ({ stepId, returned, asking: false });
let bad = 0, count = 0;
function check(name, got, want) {
  count++;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log((ok ? 'ok    ' : 'WRONG ') + name + (ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));
}

// The steps file
const steps = file.levels.flatMap((l) => l.steps);
check('levels', file.levels.map((l) => l.id), ['I', 'II', 'III', 'IV']);
check('step numbers', steps.map((s) => s.id), ['I.1', 'II.1', 'II.2', 'II.3', 'II.4', 'III.1', 'III.2', 'III.3', 'IV.1', 'IV.2', 'IV.3', 'IV.4']);
check('not marked as checked by a therapist', file.checkedByTherapist, false);
check('every "back" goes to an earlier step of the same level', file.levels.every((l) => l.steps.every((s, i) =>
  s.onFail.do !== 'back' || l.steps.slice(0, i).some((x) => x.id === s.onFail.to))), true);

// All correct: each level runs from its first step to its last, then the phrase is finished
for (const l of file.levels) {
  let place = firstPlace(l), result = 'next'; const seen = [];
  while (result === 'next') { seen.push(place.stepId); ({ place, result } = score(l, place, true)); }
  check(`level ${l.id} all correct`, [seen, result, place], [l.steps.map((s) => s.id), 'finished', firstPlace(l)]);
}

// One failed try at each step
const fails = { 'I.1': 'again', 'II.1': 'dropped', 'II.2': 'dropped', 'II.3': 'dropped', 'II.4': 'ask', 'III.1': 'ask',
  'III.2': 'ask', 'III.3': 'back', 'IV.1': 'again', 'IV.2': 'back', 'IV.3': 'ask', 'IV.4': 'ask' };
for (const l of file.levels) for (const s of l.steps) check(`fail at ${s.id}`, score(l, at(s.id), false).result, fails[s.id]);

check('failed III.3 returns to III.2', score(level('III'), at('III.3'), false).place, at('III.2', true));
check('then a fail at III.2 drops the phrase', score(level('III'), at('III.2', true), false), { result: 'dropped', place: at('III.1') });
check('a correct III.2 goes on and forgets the return', score(level('III'), at('III.2', true), true).place, at('III.3'));
check('failed IV.2 returns to IV.1', score(level('IV'), at('IV.2'), false).place, at('IV.1', true));
check('then a fail at IV.1 drops the phrase', score(level('IV'), at('IV.1', true), false).result, 'dropped');

// The therapist's choices
const asking = { ...at('II.4'), asking: true };
check('II.4 waits for the therapist', score(level('II'), at('II.4'), false).place, asking);
check('choose again', choose(level('II'), asking, 'again'), { result: 'again', place: at('II.4') });
check('choose back', choose(level('II'), asking, 'back'), { result: 'back', place: at('II.3') });
check('choose leave', choose(level('II'), asking, 'leave'), { result: 'dropped', place: at('II.1') });
check('no going back from III.1', [canGoBack(level('III'), at('III.1')), canGoBack(level('III'), at('III.2'))], [false, true]);

// Sessions
const rule = file.levelUp, s = (correct, tries, l = 'II') => ({ date: '2026-12-25', level: l, tries, correct });
const good = (n) => Array(n).fill(s(9, 10));
check('10 sessions at 90%', readyToMoveUp(good(10), 'II', rule), true);
check('9 sessions at 90%', readyToMoveUp(good(9), 'II', rule), false);
check('a low session breaks the run', sessionsInARow([...good(9), s(8, 10), ...good(3)], 'II', 90), 3);
check('sessions at another level do not count', readyToMoveUp(good(10), 'III', rule), false);
check('a different rule', readyToMoveUp(good(5), 'II', { percent: 90, sessionsInARow: 5 }), true);
check('89.6% shows as 89 and does not count', [percent(s(112, 125)), sessionsInARow([s(112, 125)], 'II', 90)], [89, 0]);

console.log(`\n${count - bad} of ${count} step checks pass`);
if (bad) process.exitCode = 1;
