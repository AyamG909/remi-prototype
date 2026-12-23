// MIT Generator engine v0: Hindi phrase -> syllables -> weights -> two-pitch melody.
// Pure functions, no DOM, no audio. Works in the browser (as a module) and in Node.
//
//   phraseToMelody(text, settings) -> { ok, words, timeline, settings }  or  { ok:false, error }
//   buildTimeline(words, settings) -> timeline   (call again after the therapist flips a note)
//
// Rules follow the build spec: schwa deletion (final, then V C _ C V right to left),
// syllable = one vowel nucleus, weight = vowel length (1 or 2) + closing consonants,
// heaviest syllable in each word gets the high note.

export const DEFAULTS = {
  lowHz: 220,
  intervalSemitones: 3,
  syllablesPerSecond: 1,
  tieRule: 'leftmost', // 'leftmost' | 'rightmost'
  functionWordsLow: false,
};

// One-syllable function words. Only used when settings.functionWordsLow is true.
export const FUNCTION_WORDS = new Set(['है', 'हैं', 'को', 'का', 'के', 'की', 'से', 'में', 'पर', 'था', 'थी', 'थे', 'हो', 'भी', 'ने']);

// Words where schwa deletion is known to go wrong. A Hindi speaker adds to this list.
// Value = the word's phones are left exactly as written (no deletion at all).
export const EXCEPTIONS = new Set([]);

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

// Step 7: one high note per word.
function assignPitch(syllables, word, settings) {
  if (settings.functionWordsLow && syllables.length === 1 && FUNCTION_WORDS.has(word)) return;
  let best = 0;
  syllables.forEach((s, i) => {
    if (s.w > syllables[best].w || (s.w === syllables[best].w && settings.tieRule === 'rightmost')) best = i;
  });
  syllables[best].pitch = 'H';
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
    let ph = parseWord(tok);
    if (!ph.length) continue;
    if (!EXCEPTIONS.has(tok.normalize('NFC'))) ph = deleteSchwa(ph);
    const syllables = syllabify(ph);
    if (!syllables.length) continue;
    assignPitch(syllables, tok.normalize('NFC'), s);
    words.push({ text: tok.normalize('NFC'), syllables });
  }
  if (!words.length) return { ok: false, error: 'empty' };
  return { ok: true, words, timeline: buildTimeline(words, s), settings: s };
}

export const ERROR_MESSAGES = {
  empty: { hi: 'कृपया हिन्दी वाक्य लिखें।', en: 'Please type a Hindi phrase.' },
  latin: { hi: 'कृपया देवनागरी में लिखें (जैसे: मुझे पानी चाहिए)।', en: 'Please type in Devanagari (for example: मुझे पानी चाहिए).' },
  unsupported: { hi: 'इस वाक्य में अक्षर या चिह्न समझ नहीं आए। केवल हिन्दी शब्द लिखें।', en: 'Some characters are not supported. Use Hindi words only.' },
};

// Compact text form used by the test key: "mu(L) jhe(H) / paa(H) nee(H)" and "L H / H L".
export function describe(result) {
  const syl = result.words.map((w) => w.syllables.map((s) => `${s.translit}(${s.weight})`).join(' ')).join(' / ');
  const mel = result.words.map((w) => w.syllables.map((s) => s.pitch).join(' ')).join(' / ');
  return { syl, mel };
}
