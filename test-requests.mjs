// Tests for the home practice list and phrase requests. Run with: node test-requests.mjs
import { HOME_LIMIT, isTicked, tickPhrase, untickPhrase, updatePhrase, movePlace, isTimeToChange,
  ASK_LIMIT, addAsk, waitingAsks, notYet, removeAsk, tidyText } from './requests.js';

let bad = 0, count = 0;
function check(name, got, want) {
  count++;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log((ok ? 'ok    ' : 'WRONG ') + name + (ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));
}
const p = (text, more = {}) => ({ text, flips: [], ...more });
const texts = (list) => list.map((x) => x.text).join(' ');
const five = ['a', 'b', 'c', 'd', 'e'].map((t) => p(t));

check('the limit is 5', HOME_LIMIT, 5);
check('tick adds at the end', texts(tickPhrase(five.slice(0, 2), p('x')).list), 'a b x');
check('the whole phrase is kept', tickPhrase([], p('a', { flips: ['H'], fade: 'half', melody: 'natural' })).list, [p('a', { flips: ['H'], fade: 'half', melody: 'natural' })]);
check('the fifth fits', tickPhrase(five.slice(0, 4), p('x')).ok, true);
check('the sixth does not, and nothing changes', tickPhrase(five, p('x')), { ok: false, list: five });
check('a ticked phrase is not added twice, even when full', tickPhrase(five, p('c')), { ok: true, list: five });
check('is it ticked?', [isTicked(five, 'c'), isTicked(five, 'x')], [true, false]);
check('untick', texts(untickPhrase(five, 'c')), 'a b d e');
check('untick something that is not there', untickPhrase(five, 'x'), five);
check('an edit keeps its place', updatePhrase(five, 'b', p('b', { fade: 'half' }))[1], p('b', { fade: 'half' }));
check('an edit can change the words', texts(updatePhrase(five, 'b', p('x'))), 'a x c d e');
check('an edit into a phrase already ticked leaves one', texts(updatePhrase(five, 'b', p('d'))), 'a d c e');
check('an edit of a phrase that is not ticked does nothing', updatePhrase(five, 'x', p('y')), five);
check('Next goes right round', [0, 1, 2].map((i) => movePlace(i, 1, 3)), [1, 2, 0]);
check('Back goes right round', [0, 1, 2].map((i) => movePlace(i, -1, 3)), [2, 0, 1]);
check('one phrase stays where it is', [movePlace(0, 1, 1), movePlace(0, -1, 1)], [0, 0]);

check('reminder after 7 days, not 6', [isTimeToChange('2026-12-22', '2026-12-28'), isTimeToChange('2026-12-21', '2026-12-28')], [false, true]);
check('reminder across a new year', isTimeToChange('2026-12-28', '2027-01-04'), true);
check('no date saved: no reminder', isTimeToChange(null, '2026-12-28'), false);

// Phrases a patient asks for
const ask = (list, text, approved = []) => addAsk(list, text, '2026-12-28', approved);
const one = ask([], ' चाय  दो। ').list;
check('a request is tidied and waits, without saying who asked', one, [{ id: 1, text: 'चाय दो', asked: '2026-12-28', status: 'waiting' }]);
check('the same words are not added twice', ask(one, 'चाय दो'), { result: 'known', list: one });
check('nor after Not yet', ask(notYet(one, 1), 'चाय दो.').result, 'known');
check('nor if already approved', ask([], 'पानी दो', ['पानी दो']), { result: 'known', list: [] });
let ten = []; for (let i = 0; i < ASK_LIMIT; i++) ten = ask(ten, 'क' + 'ा'.repeat(i)).list;
check('ten can wait', [ASK_LIMIT, waitingAsks(ten).length], [10, 10]);
check('the eleventh cannot', ask(ten, 'नया'), { result: 'full', list: ten });
check('Not yet makes room and keeps the request', [ask(notYet(ten, 3), 'नया').result, notYet(ten, 3).length], ['added', 10]);
check('ids are never shared', new Set(ask(removeAsk(ten, 4), 'नया').list.map((a) => a.id)).size, 10);
check('remove', removeAsk(one, 1), []);
check('tidying leaves the words alone', tidyText('मुझे पानी चाहिए'), 'मुझे पानी चाहिए');

console.log(`\n${count - bad} of ${count} home practice and request checks pass`);
if (bad) process.exitCode = 1;
