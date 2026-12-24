// Run: node test.mjs
// The answer key is the 20-phrase table from the build spec. Those splits were MY GUESSES.
// A Hindi speaker must correct them; edit KEY below and re-run.
import { phraseToMelody, readSplit, describe, buildTimeline, noteName, DEFAULTS, EXCEPTIONS } from './engine.js';

// [Hindi, syllables and weights, melody]
const KEY = [
  ['माँ', 'maan(H)', 'H'], // spec table said "maa"; the engine writes the nasal as n
  ['पापा', 'paa(H) paa(H)', 'H L'],
  ['भैया', 'bhai(H) yaa(H)', 'H L'],
  ['दादी', 'daa(H) dee(H)', 'H L'],
  ['बहन', 'ba(L) han(H)', 'L H'],
  ['पानी दो', 'paa(H) nee(H) / do(H)', 'H L / H'],
  ['मुझे पानी चाहिए', 'mu(L) jhe(H) / paa(H) nee(H) / chaa(H) hi(L) e(H)', 'L H / H L / H L L'],
  ['भूख लगी है', 'bhookh(S) / la(L) gee(H) / hai(H)', 'H / L H / L'],
  ['दवाई दो', 'da(L) vaa(H) ee(H) / do(H)', 'L H L / H'],
  ['मुझे बैठना है', 'mu(L) jhe(H) / baith(S) naa(H) / hai(H)', 'L H / H L / L'],
  ['नमस्ते', 'na(L) mas(H) te(H)', 'L H L'],
  ['धन्यवाद', 'dhan(H) ya(L) vaad(S)', 'L L H'],
  ['हाँ', 'haan(H)', 'H'],
  ['नहीं', 'na(L) heen(H)', 'L H'],
  ['कैसे हैं आप', 'kai(H) se(H) / hain(H) / aap(S)', 'H L / H / H'],
  ['मैं ठीक हूँ', 'main(H) / theek(S) / hoon(H)', 'H / H / L'],
  ['आज बारिश है', 'aaj(S) / baa(H) rish(H) / hai(H)', 'H / H L / L'],
  ['घर चलो', 'ghar(H) / cha(L) lo(H)', 'H / L H'],
  ['मुझे नींद आ रही है', 'mu(L) jhe(H) / neend(S) / aa(H) / ra(L) hee(H) / hai(H)', 'L H / H / H / L H / L'],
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

// Cases added in v1.1: words with a fixed split, the other spelling of चाहिए, and है alone.
const EXTRA = [
  ['महानगर', 'ma(L) haa(H) na(L) gar(H)', 'L H L L'],
  ['कमलनयन', 'ka(L) mal(H) na(L) yan(H)', 'L H L L'],
  ['करवटें', 'kar(H) va(L) ten(H)', 'H L L'],
  ['अनुकरण', 'a(L) nu(L) ka(L) ran(H)', 'L L L H'],
  ['प्रगति', 'pra(L) ga(L) ti(L)', 'L H L'],
  ['मुझे पानी चाहिये', 'mu(L) jhe(H) / paa(H) nee(H) / chaa(H) hi(L) e(H)', 'L H / H L / H L L'],
  ['है', 'hai(H)', 'H'],
];
let extraOk = 0;
for (const [hi, sylKey, melKey] of EXTRA) {
  const x = phraseToMelody(hi), d = x.ok ? describe(x) : { syl: 'ERROR ' + x.error, mel: '' };
  if (d.syl === sylKey && d.mel === melKey) extraOk++;
  else console.log(`MISMATCH ${hi}\n  want: ${sylKey}  |  ${melKey}\n  got : ${d.syl}  |  ${d.mel}`);
}
console.log(`New v1.1 cases:        ${extraOk}/${EXTRA.length}`);

// The two melodies side by side: [Hindi, stress, natural].
const MODES = [
  ['मुझे पानी चाहिए', 'L H / H L / H L L', 'L H / L H / H L L'],
  ['मुझे बैठना है', 'L H / H L / L', 'L H / H L / L'],
  ['पानी दो', 'H L / H', 'L H / H'],
  ['दवाई दो', 'L H L / H', 'L L H / H'],
  ['घर चलो', 'H / L H', 'H / H L'],
  ['कैसे हैं आप', 'H L / H / H', 'L L / H / H'],
  ['मुझे नींद आ रही है', 'L H / H / H / L H / L', 'L H / H / H / L L / L'],
  ['मेरा बेटा आ गया', 'H L / H L / H / L H', 'L H / L H / H / L L'],
  ['माँ को दवाई दो', 'H / H / L H L / H', 'L / H / L L H / H'],
  ['नमस्ते', 'L H L', 'L H L'], // one word: natural uses the stress result
];
let stressOk = 0, naturalOk = 0;
for (const [hi, stress, natural] of MODES) {
  const a = describe(phraseToMelody(hi)).mel, b = describe(phraseToMelody(hi, { melodyMode: 'natural' })).mel;
  if (a === stress) stressOk++; else console.log(`MISMATCH stress ${hi}: want ${stress}, got ${a}`);
  if (b === natural) naturalOk++; else console.log(`MISMATCH natural ${hi}: want ${natural}, got ${b}`);
}
console.log(`Melody modes:          stress ${stressOk}/${MODES.length}, natural ${naturalOk}/${MODES.length}`);

// Splits: good ones are read, bad ones give a clear error, and the therapist's split wins.
const badSplits = [
  ['करवटें', 'करव-टें'],    // first piece has two syllables
  ['करवटें', 'कर-व-टे'],    // does not join up to the word
  ['करवटें', 'कर--व-टें'],  // empty piece
  ['करवटें', 'कर-व-ट-ें'],  // a piece that is only a vowel sign
  ['करवटें', 'hello'],
];
const splitsOk = [...EXCEPTIONS].every(([w, x]) => readSplit(w, x).ok)
  && badSplits.every(([w, x]) => readSplit(w, x).error === 'split')
  && phraseToMelody('करवटें', { splits: { 'करवटें': 'करव-टें' } }).error === 'split'
  && describe(phraseToMelody('महानगर', { splits: { 'महानगर': 'म-हान-गर' } })).syl === 'ma(L) haan(S) gar(H)';
console.log(`Splits read and checked: ${splitsOk ? 'yes' : 'NO'}`);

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
