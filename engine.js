// MIT Generator engine v0: Hindi phrase -> syllables -> weights -> two-pitch melody.
// Pure functions, no DOM, no audio. Works in the browser (as a module) and in Node.
//
//   phraseToMelody(text, settings) -> { ok, words, timeline, settings }  or  { ok:false, error }
//   buildTimeline(words, settings) -> timeline   (call again after the therapist flips a note)
//
// Rules follow the build spec: schwa deletion (final, then V C _ C V right to left),
// syllable = one vowel nucleus, weight = vowel length (1 or 2) + closing consonants,
// heaviest syllable in each word gets the high note. A final है (or हूँ, था...) is low.

export const DEFAULTS = {
  lowHz: 220,
  intervalSemitones: 3,
  syllablesPerSecond: 1,
  tieRule: 'nonfinal', // 'nonfinal' | 'leftmost' | 'rightmost' (see assignPitch)
  functionWordsLow: false, // only used by the 'stress' melody
  melodyMode: 'stress', // 'stress' (heaviest syllable high) | 'natural' (see naturalMelody)
  splits: {}, // the therapist's own splits, such as { 'करवटें': 'कर-व-टें' }. These win over EXCEPTIONS.
};

// One-syllable function words. Only used when settings.functionWordsLow is true.
export const FUNCTION_WORDS = new Set(['है', 'हैं', 'को', 'का', 'के', 'की', 'से', 'में', 'पर', 'था', 'थी', 'थे', 'हो', 'भी', 'ने']);

// When one of these ends a phrase of two or more words, all its syllables are low.
export const FINAL_LOW = new Set(['है', 'हैं', 'हूँ', 'हूं', 'हो', 'था', 'थी', 'थे', 'थीं']);

// For the 'natural' melody: words that join the word before them.
const JOINS_BEFORE = new Set(['ने', 'को', 'में', 'से', 'का', 'की', 'के', 'पर', 'तो', 'भी', ...FINAL_LOW]);
// For the 'natural' melody: closing words that take the word before them into the last group.
const CLOSING = new Set([...FINAL_LOW, 'रहा', 'रही', 'रहे', 'गया', 'गई', 'गए']);

// Words the rules split wrongly, with the right split. A Hindi speaker must check these and
// adds to this list. Each piece between hyphens is one syllable.
export const EXCEPTIONS = new Map([
  ['महानगर', 'म-हा-न-गर'],
  ['कमलनयन', 'क-मल-न-यन'],
  ['करवटें', 'कर-व-टें'],
  ['अनुकरण', 'अ-नु-क-रण'],
  ['प्रगति', 'प्र-ग-ति'],
]);

// Other spellings of the same word: [as typed, as used].
const SPELLINGS = new Map([['चाहिये', 'चाहिए']]);

const NUKTA = '\u093C';
const VIRAMA = '\u094D';
const ANUSVARA = '\u0902';
const CANDRABINDU = '\u0901';
const VISARGA = '\u0903';

const CONS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l',
};
const NUKTA_ROM = { 'ड': 'r', 'ढ': 'rh', 'क': 'q', 'ख': 'kh', 'ग': 'gh', 'ज': 'z', 'फ': 'f' };

// vowel sign -> [roman, long, independent letter]
const MATRA = {
  'ा': ['aa', true, 'आ'], 'ि': ['i', false, 'इ'], 'ी': ['ee', true, 'ई'],
  'ु': ['u', false, 'उ'], 'ू': ['oo', true, 'ऊ'], 'ृ': ['ri', false, 'ऋ'],
  'े': ['e', true, 'ए'], 'ै': ['ai', true, 'ऐ'], 'ो': ['o', true, 'ओ'], 'ौ': ['au', true, 'औ'],
  'ॉ': ['o', true, 'ऑ'], 'ॅ': ['e', true, 'ऍ'],
};
const INDEP = {
  'अ': ['a', false, ''], 'आ': ['aa', true, 'ा'], 'इ': ['i', false, 'ि'], 'ई': ['ee', true, 'ी'],
  'उ': ['u', false, 'ु'], 'ऊ': ['oo', true, 'ू'], 'ऋ': ['ri', false, 'ृ'],
  'ए': ['e', true, 'े'], 'ऐ': ['ai', true, 'ै'], 'ओ': ['o', true, 'ो'], 'औ': ['au', true, 'ौ'],
  'ऑ': ['o', true, 'ॉ'], 'ऍ': ['e', true, 'ॅ'],
};

function vowel(rom, long, indep, matra, inherent) {
  return { t: 'V', rom, long, indep, matra, inherent, nasal: '' };
}

// Step 2 and 3: letters -> consonant and vowel phones, with length marked.
function parseWord(word) {
  const ch = [...word];
  const ph = [];
  let i = 0;
  while (i < ch.length) {
    const c = ch[i];
    if (CONS[c]) {
      const cons = { t: 'C', dev: c, rom: CONS[c] };
      i++;
      if (ch[i] === NUKTA) { cons.dev += NUKTA; cons.rom = NUKTA_ROM[c] || cons.rom; i++; }
      if (ch[i] === VIRAMA) { ph.push(cons); i++; continue; }
      ph.push(cons);
      if (MATRA[ch[i]]) {
        const [rom, long, indep] = MATRA[ch[i]];
        ph.push(vowel(rom, long, indep, ch[i], false));
        i++;
      } else {
        ph.push(vowel('a', false, 'अ', '', true));
      }
    } else if (INDEP[c]) {
      const [rom, long, matra] = INDEP[c];
      ph.push(vowel(rom, long, c, matra, false));
      i++;
    } else if (c === ANUSVARA || c === CANDRABINDU) {
      const last = ph[ph.length - 1];
      if (last && last.t === 'V') last.nasal = c;
      i++;
    } else if (c === VISARGA) {
      ph.push({ t: 'C', dev: VISARGA, rom: 'h' });
      i++;
    } else {
      i++; // stray sign: ignore
    }
  }
  return ph;
}

// Step 4: delete the silent "a".
function deleteSchwa(ph) {
  const vowels = ph.filter((p) => p.t === 'V').length;
  const last = ph[ph.length - 1];
  if (vowels > 1 && last && last.t === 'V' && last.inherent && !last.nasal) {
    const prev = ph[ph.length - 2];
    const before = ph[ph.length - 3];
    const keepYa = prev && prev.rom === 'y' && before && before.t === 'C'; // satya, nitya
    if (!keepYa) ph.pop();
  }
  for (let i = ph.length - 1; i >= 0; i--) {
    const p = ph[i];
    if (p.t !== 'V' || !p.inherent || p.nasal) continue;
    if (i === ph.length - 1) continue; // a kept final vowel
    const a = ph[i - 1], b = ph[i - 2], c = ph[i + 1], d = ph[i + 2];
    if (a && a.t === 'C' && b && b.t === 'V' && c && c.t === 'C' && d && d.t === 'V') ph.splice(i, 1);
  }
  return ph;
}

// Step 5 and 6: split into syllables and weigh them.
function syllabify(ph) {
  const vIdx = [];
  ph.forEach((p, i) => { if (p.t === 'V') vIdx.push(i); });
  if (vIdx.length === 0) return [];
  const sylls = vIdx.map((vi) => ({ onset: [], nucleus: ph[vi], coda: [] }));
  // consonants before the first vowel
  for (let i = 0; i < vIdx[0]; i++) sylls[0].onset.push(ph[i]);
  // consonants between vowels
  for (let k = 1; k < vIdx.length; k++) {
    const between = ph.slice(vIdx[k - 1] + 1, vIdx[k]);
    if (between.length === 1) sylls[k].onset.push(between[0]);
    else if (between.length >= 2) {
      sylls[k - 1].coda.push(between[0]);
      sylls[k].onset.push(...between.slice(1));
    }
  }
  // consonants after the last vowel
  const tail = ph.slice(vIdx[vIdx.length - 1] + 1);
  sylls[sylls.length - 1].coda.push(...tail);
  return sylls.map(finishSyllable);
}

function finishSyllable({ onset, nucleus, coda }) {
  let dev = '';
  onset.forEach((c, i) => { dev += c.dev + (i < onset.length - 1 ? VIRAMA : ''); });
  if (nucleus.inherent) { if (!onset.length) dev += 'अ'; }
  else dev += onset.length ? nucleus.matra : nucleus.indep;
  dev += nucleus.nasal;
  coda.forEach((c) => { dev += c.dev + (c.dev === VISARGA ? '' : VIRAMA); });
  const translit = onset.map((c) => c.rom).join('') + nucleus.rom + (nucleus.nasal ? 'n' : '') + coda.map((c) => c.rom).join('');
  const w = (nucleus.long ? 2 : 1) + coda.length;
  return { text: dev, translit, w, weight: w <= 1 ? 'L' : w === 2 ? 'H' : 'S', pitch: 'L' };
}

// Read a split such as "कर-व-टें" for the word "करवटें". Returns { ok:true, syllables }, or
// { ok:false, error:'split' } if the pieces do not join up to the word, or if any piece is
// not exactly one syllable. A piece may not start with a vowel sign or other mark, because
// the mark would have no letter to sit on and its sound would be lost.
export function readSplit(word, split) {
  const bad = { ok: false, error: 'split', word };
  const tidy = (t) => String(t).normalize('NFD').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  const pieces = tidy(split).split('-').map((p) => p.trim());
  if (pieces.join('') !== tidy(word)) return bad;
  const syllables = [];
  for (const piece of pieces) {
    if (/^\p{M}/u.test(piece)) return bad;
    const found = syllabify(deleteSchwa(parseWord(piece)));
    if (found.length !== 1) return bad;
    syllables.push(found[0]);
  }
  return { ok: true, syllables };
}

// Step 7: one high note per word, on the heaviest syllable. If several are equally heavy:
//   nonfinal  = the rightmost of them that is not the last syllable of the word (the default)
//   leftmost  = the first of them
//   rightmost = the last of them
function assignPitch(syllables, word, settings) {
  if (settings.functionWordsLow && syllables.length === 1 && FUNCTION_WORDS.has(word)) return;
  const top = Math.max(...syllables.map((s) => s.w));
  const tied = syllables.map((_, i) => i).filter((i) => syllables[i].w === top); // places, left to right
  let best;
  if (settings.tieRule === 'leftmost') best = tied[0];
  else if (settings.tieRule === 'rightmost') best = tied[tied.length - 1];
  else {
    const notLast = tied.filter((i) => i < syllables.length - 1);
    best = notLast.length ? notLast[notLast.length - 1] : tied[0]; // the last syllable wins only if alone
  }
  syllables[best].pitch = 'H';
}

// The other melody, 'natural', follows how a Hindi sentence is usually said: each group of words
// starts low and rises at its end, and the last group falls. It is still being tested.
//   last group      the last word, plus the word before it for as long as the group begins with a
//                   closing word such as है or रही. First syllable high, the rest low.
//   earlier groups  one word each, plus any small words that join it. Last syllable high, the rest low.
function naturalMelody(words) {
  let start = words.length - 1; // where the last group begins
  while (start > 0 && CLOSING.has(words[start].text)) start--;
  const groups = [];
  words.slice(0, start).forEach((w) => {
    if (groups.length && JOINS_BEFORE.has(w.text)) groups[groups.length - 1].push(...w.syllables);
    else groups.push([...w.syllables]);
  });
  groups.forEach((g) => g.forEach((sy, i) => { sy.pitch = i === g.length - 1 ? 'H' : 'L'; }));
  words.slice(start).flatMap((w) => w.syllables).forEach((sy, i) => { sy.pitch = i === 0 ? 'H' : 'L'; });
}

export function noteName(hz) {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return names[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

export function highHz(settings) {
  return settings.lowHz * Math.pow(2, settings.intervalSemitones / 12);
}

// Step 8: one beat per syllable.
export function buildTimeline(words, settings) {
  const s = { ...DEFAULTS, ...settings };
  const dur = 1000 / s.syllablesPerSecond;
  const hi = highHz(s);
  const out = [];
  words.forEach((w, wi) => w.syllables.forEach((sy) => {
    const freqHz = sy.pitch === 'H' ? hi : s.lowHz;
    out.push({
      idx: out.length, word: wi, startMs: Math.round(out.length * dur), durMs: Math.round(dur),
      freqHz: Math.round(freqHz * 100) / 100, note: noteName(freqHz),
      text: sy.text, translit: sy.translit, pitch: sy.pitch,
    });
  }));
  return out;
}

export function phraseToMelody(text, settings = {}) {
  const s = { ...DEFAULTS, ...settings };
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'empty' };
  if (/[A-Za-z]/.test(text)) return { ok: false, error: 'latin' };
  const clean = text.normalize('NFD').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[\u0964\u0965.,;:!?"'()\-–—…]/g, ' ');
  const tokens = clean.split(/\s+/).filter(Boolean);
  const words = [];
  for (const tok of tokens) {
    if (!/[\u0900-\u097F]/.test(tok) || /[0-9\u0966-\u096F]/.test(tok)) return { ok: false, error: 'unsupported' };
    const typed = tok.normalize('NFC'), word = SPELLINGS.get(typed) || typed;
    const split = (s.splits && s.splits[word]) || EXCEPTIONS.get(word);
    let syllables;
    if (split) {
      const r = readSplit(word, split);
      if (!r.ok) return r;
      syllables = r.syllables;
    } else {
      syllables = syllabify(deleteSchwa(parseWord(word.normalize('NFD'))));
    }
    if (!syllables.length) continue;
    assignPitch(syllables, word, s);
    words.push({ text: word, syllables });
  }
  if (!words.length) return { ok: false, error: 'empty' };
  const last = words[words.length - 1];
  // A phrase of one word always uses the 'stress' result: the research did not cover it.
  if (words.length > 1 && s.melodyMode === 'natural') naturalMelody(words);
  else if (words.length > 1 && FINAL_LOW.has(last.text)) last.syllables.forEach((sy) => { sy.pitch = 'L'; });
  return { ok: true, words, timeline: buildTimeline(words, s), settings: s };
}

export const ERROR_MESSAGES = {
  empty: { hi: 'कृपया हिन्दी वाक्य लिखें।', en: 'Please type a Hindi phrase.' },
  latin: { hi: 'कृपया देवनागरी में लिखें (जैसे: मुझे पानी चाहिए)।', en: 'Please type in Devanagari (for example: मुझे पानी चाहिए).' },
  unsupported: { hi: 'इस वाक्य में अक्षर या चिह्न समझ नहीं आए। केवल हिन्दी शब्द लिखें।', en: 'Some characters are not supported. Use Hindi words only.' },
  split: { hi: 'यह बँटवारा सही नहीं है। हर हिस्से में एक ही अक्षर-ध्वनि हो और सब हिस्से जुड़कर वही शब्द बनाएँ (जैसे: कर-व-टें)।', en: 'That split does not work. Each piece must be one syllable, and the pieces must join up to the same word (for example: कर-व-टें).' },
};

// Compact text form used by the test key: "mu(L) jhe(H) / paa(H) nee(H)" and "L H / H L".
export function describe(result) {
  const syl = result.words.map((w) => w.syllables.map((s) => `${s.translit}(${s.weight})`).join(' ')).join(' / ');
  const mel = result.words.map((w) => w.syllables.map((s) => s.pitch).join(' ')).join(' / ');
  return { syl, mel };
}
