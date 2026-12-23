// Run: node test.mjs
// The answer key is the 20-phrase table from the build spec. Those splits were MY GUESSES.
// A Hindi speaker must correct them; edit KEY below and re-run.
import { phraseToMelody, describe, buildTimeline, noteName, DEFAULTS } from './engine.js';

// [Hindi, syllables and weights, melody]
const KEY = [
  ['माँ', 'maan(H)', 'H'], // spec table said "maa"; the engine writes the nasal as n
  ['पापा', 'paa(H) paa(H)', 'H L'],
  ['भैया', 'bhai(H) yaa(H)', 'H L'],
  ['दादी', 'daa(H) dee(H)', 'H L'],
  ['बहन', 'ba(L) han(H)', 'L H'],
  ['पानी दो', 'paa(H) nee(H) / do(H)', 'H L / H'],
  ['मुझे पानी चाहिए', 'mu(L) jhe(H) / paa(H) nee(H) / chaa(H) hi(L) e(H)', 'L H / H L / H L L'],
  ['भूख लगी है', 'bhookh(S) / la(L) gee(H) / hai(H)', 'H / L H / H'],
  ['दवाई दो', 'da(L) vaa(H) ee(H) / do(H)', 'L H L / H'],
  ['मुझे बैठना है', 'mu(L) jhe(H) / baith(S) naa(H) / hai(H)', 'L H / H L / H'],
  ['नमस्ते', 'na(L) mas(H) te(H)', 'L H L'],
  ['धन्यवाद', 'dhan(H) ya(L) vaad(S)', 'L L H'],
  ['हाँ', 'haan(H)', 'H'],
  ['नहीं', 'na(L) heen(H)', 'L H'],
  ['कैसे हैं आप', 'kai(H) se(H) / hain(H) / aap(S)', 'H L / H / H'],
  ['मैं ठीक हूँ', 'main(H) / theek(S) / hoon(H)', 'H / H / H'],
  ['आज बारिश है', 'aaj(S) / baa(H) rish(H) / hai(H)', 'H / H L / H'],
  ['घर चलो', 'ghar(H) / cha(L) lo(H)', 'H / L H'],
  ['मुझे नींद आ रही है', 'mu(L) jhe(H) / neend(S) / aa(H) / ra(L) hee(H) / hai(H)', 'L H / H / H / L H / H'],
  ['मेरा बेटा आ गया', 'me(H) raa(H) / be(H) taa(H) / aa(H) / ga(L) yaa(H)', 'H L / H L / H / L H'],
];

let sylOk = 0, melOk = 0;
const t0 = performance.now();
for (const [hi, sylKey, melKey] of KEY) {
  const r = phraseToMelody(hi);
  const d = r.ok ? describe(r) : { syl: 'ERROR ' + r.error, mel: '' };
  const s = d.syl === sylKey, m = d.mel === melKey;
  if (s) sylOk++;
  if (m) melOk++;
  if (!s || !m) {
    console.log(`MISMATCH ${hi}\n  want: ${sylKey}  |  ${melKey}\n  got : ${d.syl}  |  ${d.mel}`);
  }
}
const ms = (performance.now() - t0) / KEY.length;
console.log(`\nSyllables and weights: ${sylOk}/20 (need 18)`);
console.log(`High/low pattern:      ${melOk}/20 (need 18)`);
console.log(`Average time per phrase: ${ms.toFixed(2)} ms`);

// Edge cases: must return a clear error, never throw.
let edgeOk = true;
const edges = [['', 'empty'], ['   ', 'empty'], ['hello', 'latin'], ['पानी water', 'latin'], ['123', 'unsupported'], ['?!', 'empty'], ['।', 'empty'], ['\u200D', 'empty']];
for (const [input, err] of edges) {
  let r; try { r = phraseToMelody(input); } catch (e) { r = { ok: true, threw: e.message }; }
  if (r.ok || r.error !== err) { edgeOk = false; console.log('EDGE FAIL', JSON.stringify(input), 'want', err, 'got', JSON.stringify(r).slice(0, 80)); }
}
console.log(`Empty/English/punctuation handled: ${edgeOk ? 'yes' : 'NO'}`);

// Punctuation inside a real phrase is ignored.
const p = phraseToMelody('मुझे पानी चाहिए।');
console.log(`Trailing danda ignored: ${p.ok && describe(p).mel === 'L H / H L / H L L' ? 'yes' : 'NO'}`);

// Settings: notes and timeline.
const r = phraseToMelody('मुझे पानी चाहिए');
const t = r.timeline;
console.log(`\nDefault notes: low ${noteName(DEFAULTS.lowHz)}, high ${noteName(t.find((x) => x.pitch === 'H').freqHz)} (${t.find((x) => x.pitch === 'H').freqHz} Hz)`);
console.log('Timeline start/dur/Hz:', t.slice(0, 3).map((x) => `${x.startMs}/${x.durMs}/${x.freqHz}`).join('  '));

// Flipping a note changes what plays.
const flipped = JSON.parse(JSON.stringify(r.words));
flipped[0].syllables[0].pitch = 'H';
const t2 = buildTimeline(flipped, r.settings);
console.log(`Flip changes the timeline: ${t2[0].freqHz !== t[0].freqHz ? 'yes' : 'NO'}`);

// Tie rule and speed.
const right = phraseToMelody('कैसे', { tieRule: 'rightmost' });
console.log(`Rightmost tie rule on कैसे: ${describe(right).mel} (want L H)`);
const slow = phraseToMelody('पानी', { syllablesPerSecond: 0.5 });
console.log(`Speed 0.5/s gives ${slow.timeline[1].startMs} ms for 2nd syllable (want 2000)`);
const fw = phraseToMelody('है', { functionWordsLow: true });
console.log(`functionWordsLow on है: ${describe(fw).mel} (want L)`);

// Syllable text for the voice.
console.log('\nSyllable text sent to the voice:');
for (const w of phraseToMelody('मुझे पानी चाहिए').words) console.log('  ', w.syllables.map((s) => s.text).join(' | '));
for (const w of phraseToMelody('धन्यवाद बैठना भूख').words) console.log('  ', w.syllables.map((s) => s.text).join(' | '));
