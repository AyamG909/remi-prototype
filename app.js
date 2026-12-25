// The app: everything on screen and every sound. The Hindi rules are in engine.js, the menu
// text is in strings.js, the practice steps are in steps.json, and the rules for moving through
// them are in practice.js.
import { phraseToMelody, readSplit, buildTimeline, noteName, ERROR_MESSAGES, EXCEPTIONS } from './engine.js';
import { firstTry, firstPlace, stepAt, score, tryAgain, isUnfinished, playList, percent, sessionsInARow, readyToMoveUp } from './practice.js';
import { TEXT } from './strings.js';

const $ = (id) => document.getElementById(id);

// ---- small helpers ---------------------------------------------------------------
// Everything saved stays on this device, in the browser's localStorage.
function read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }

// Make an element with text (textContent, so text is never run as HTML).
function make(tag, text, cls) {
  const el = document.createElement(tag); el.textContent = text || ''; if (cls) el.className = cls; return el;
}

// Menu language: 'en' or 'hi'. English is the default until a Hindi speaker has checked strings.js.
const LANG_KEY = 'mitgen.lang.v0';
let lang = read(LANG_KEY) === 'hi' ? 'hi' : 'en';
// Look up menu text and fill in parts such as {n}.
function txt(key, parts = {}) {
  return TEXT[key][lang === 'hi' ? 1 : 0].replace(/\{(\w+)\}/g, (_, name) => parts[name]);
}

// ---- the phrase and its melody ---------------------------------------------------
let current = null;   // { text, words, fade, splits, questions, melody }
let timeline = [];
let timers = [];
let ctx = null;
let playing = false;

function settings() {
  return {
    lowHz: +$('low').value, intervalSemitones: +$('interval').value,
    syllablesPerSecond: +$('speed').value, tieRule: $('tie').value, functionWordsLow: $('fw').checked,
  };
}
function updateLabels() {
  $('speedV').textContent = (+$('speed').value).toFixed(1) + '/s';
  $('lowV').textContent = $('low').value + ' Hz (' + noteName(+$('low').value) + ')';
  $('intervalV').textContent = $('interval').value + ' st';
}

// A new phrase starts at the full melody. Rewording a phrase from a pack keeps everything else
// the therapist set for it, except the flipped notes.
function convert() {
  build({ ...(editing !== null && current ? phraseOnScreen() : {}), text: $('phrase').value, flips: [] });
}

// Bring the tune into view; on a phone it can start below the edge of the screen.
function showResult() { if (current) $('result').scrollIntoView({ block: 'start' }); }

// The notes the therapist flipped by hand, in order: 'H', 'L', or null if not flipped.
function flippedNotes() { return current.words.flatMap((w) => w.syllables).map((s) => s.manual || null); }

// The phrase on screen in the form that is saved: { text, flips, fade, splits, questions, melody }.
function phraseOnScreen() {
  const flips = flippedNotes(), { text, fade, splits, questions, melody } = current;
  return { text: text.trim(), flips: flips.some(Boolean) ? flips : [], fade, splits, questions, melody };
}

// Turn a phrase into a melody, then put back any notes flipped by hand. Only text is needed.
// splits holds the therapist's own splits for words in this phrase, as { word: 'कर-व-टें' }.
// questions holds the therapist's own questions about the phrase, for steps III.3 and IV.4.
// melody is 'stress' or 'natural' (see engine.js). Notes flipped by hand win over both.
function build({ text, flips = [], fade = 'full', splits = {}, questions = [], melody = 'stress' }) {
  stop(); $('saveMsg').textContent = '';
  const r = phraseToMelody(text, { ...settings(), splits, melodyMode: melody });
  if (!r.ok) {
    $('msg').textContent = ERROR_MESSAGES[r.error][lang];
    $('result').hidden = $('patientCard').hidden = true; current = null; renderSteps(); return;
  }
  $('msg').textContent = '';
  const all = r.words.flatMap((w) => w.syllables);
  // If the engine now splits this phrase differently, old flips would land on the wrong syllables: skip them.
  // This is also what clears them when the therapist's split changes the number of syllables.
  all.forEach((s) => { s.auto = s.pitch; }); // the note the rules chose, so a flip can be undone
  if (flips.length === all.length) all.forEach((s, i) => { if (flips[i]) s.pitch = s.manual = flips[i]; });
  // Forget splits for words that are no longer in the phrase.
  const used = Object.entries(splits).filter(([word]) => r.words.some((w) => w.text === word));
  current = { text, words: r.words, fade, splits: Object.fromEntries(used), questions, melody };
  $('questions').value = questions.join('\n');
  render(); fillSplitBox();
}

// ---- the therapist's own split of a word --------------------------------------------
// List each word of the phrase once, and stay on the same word if it is still there.
function fillSplitBox() {
  const pick = $('splitWord'), before = pick.value, words = [...new Set(current.words.map((w) => w.text))];
  pick.replaceChildren(...words.map((w) => { const o = make('option', w); o.value = w; return o; }));
  if (words.includes(before)) pick.value = before;
  showSplit();
}
// Show the split in use, or the plain word, ready for hyphens to be typed in.
function showSplit() {
  const word = $('splitWord').value;
  $('splitInput').value = current.splits[word] || EXCEPTIONS.get(word) || word;
  $('splitMsg').textContent = '';
}
function useSplit() {
  if (!current) return;
  const word = $('splitWord').value, typed = $('splitInput').value.normalize('NFC').replace(/\s/g, '');
  const splits = { ...current.splits };
  if (!typed || typed === word) delete splits[word]; // no hyphens: back to the automatic split
  else if (readSplit(word, typed).ok) splits[word] = typed;
  else { $('splitMsg').textContent = ERROR_MESSAGES.split[lang]; return; }
  build({ ...phraseOnScreen(), splits });
}

// One tile per syllable. A high tile sits higher on the page, so the row draws the tune.
function tile(s, note) {
  const el = document.createElement('div');
  el.className = 'syl ' + s.pitch;
  el.innerHTML = `<div class="dev">${s.text}</div><div class="tr">${s.translit}</div>` +
    `<div class="mark">${s.pitch === 'H' ? 'H ↑' : 'L ↓'}</div><div class="note">${note}</div><div class="hand">✋</div>`;
  return el;
}

function render() {
  timeline = tuneLine();
  const box = $('words'); box.innerHTML = '';
  let i = 0;
  current.words.forEach((w) => {
    const wd = make('div', '', 'word');
    w.syllables.forEach((s) => {
      const idx = i++, el = tile(s, timeline[idx].note);
      el.dataset.idx = idx; el.tabIndex = 0; el.setAttribute('role', 'button');
      const flip = () => {
        if (inPatientView() || inDemo()) return; // only the therapist can flip notes
        s.pitch = s.pitch === 'H' ? 'L' : 'H';
        s.manual = s.pitch === s.auto ? null : s.pitch; // a second tap undoes the flip
        stop(); $('saveMsg').textContent = ''; render();
      };
      el.onclick = flip;
      el.onkeydown = (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault(); flip(); $('words').querySelectorAll('.syl')[idx].focus();
      };
      wd.append(el);
    });
    box.append(wd);
  });
  $('melody').value = current.melody; $('fade').value = current.fade; $('silent').hidden = current.fade !== 'text' || !!stepNow();
  $('result').hidden = $('patientCard').hidden = false;
  keepPhrase(); renderSteps();
}

// ---- sound -----------------------------------------------------------------
// The beats of the phrase on screen, with the two notes this many semitones apart.
function lineWith(semitones) { return buildTimeline(current.words, { ...settings(), intervalSemitones: semitones }); }
// The tune by itself, outside a step. Fade level 2 halves the gap between the two notes.
function tuneLine() { return lineWith(settings().intervalSemitones / (current.fade === 'half' && !stepNow() ? 2 : 1)); }

function tone(freq, startSec, durSec, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(0, startSec);
  g.gain.linearRampToValueAtTime(vol, startSec + 0.03);
  g.gain.setValueAtTime(vol, startSec + durSec * 0.8);
  g.gain.linearRampToValueAtTime(0, startSec + durSec * 0.95);
  o.connect(g).connect(ctx.destination); o.start(startSec); o.stop(startSec + durSec);
}

let hindiVoice = null;
function pickVoice() {
  const voices = 'speechSynthesis' in window ? speechSynthesis.getVoices() : [];
  hindiVoice = voices.find((v) => /^hi/i.test(v.lang)) || null;
  $('voiceInfo').textContent = hindiVoice ? txt('voice_found', { name: hindiVoice.name }) : txt('voice_none');
}
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = pickVoice; // phones load voices late

// Give the voice something to say. onStart runs when it really begins, onEnd when it finishes.
let utterance = null; // kept here because some browsers lose the events otherwise
function speak(text, { pitch = 1, rate = 1, volume = 1 }, onStart, onEnd) {
  const u = new SpeechSynthesisUtterance(text);
  u.voice = hindiVoice; u.lang = hindiVoice.lang;
  u.pitch = Math.min(2, pitch); u.rate = rate; u.volume = volume;
  u.onstart = onStart; u.onend = onEnd; u.onerror = onEnd;
  utterance = u;
  speechSynthesis.speak(u);
}

let run = 0;      // goes up on every play or stop, so late events from an old run are ignored
let startWait = 1000; // how long to wait for the voice to report that it started (ms)
let voiceLag = 0; // how long this voice took to start last time (ms); we ask that much earlier

// Do something later, unless Stop or another Play comes first.
function later(fn, ms) {
  const mine = run;
  timers.push(setTimeout(() => { if (run === mine) fn(); }, Math.max(0, ms)));
}

// Get ready to play. This must happen inside the tap itself, or phones block the sound.
let voiceWoken = false;
function startSound() {
  stop();
  playing = true; document.body.classList.add('playing');
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  // Some phones only let the voice speak later if it was first used during a tap.
  if (hindiVoice && !voiceWoken) { voiceWoken = true; const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); }
}

// Go through the beats once, then call done. The voice leads: a phone takes a moment to start
// speaking, so each tone and tap mark waits for the voice to begin. Without a voice, the beats
// simply follow the clock.
//   line    the beats, from buildTimeline
//   voice   say each syllable?      tones   play each note?      tap   show the tap marks?
//   volume  how loud beat k is, from 1 (full) to 0 (silent)
function playBeats({ line, voice, tones, tap, volume = () => 1 }, done) {
  const mine = run;
  const useVoice = voice && hindiVoice, toneVolume = useVoice ? 0.08 : 0.25; // softer under a voice
  const speaksAt = (k) => useVoice && k < line.length && volume(k) > 0; // is there a syllable to say on beat k?
  const semitones = 12 * Math.log2(Math.max(...line.map((t) => t.freqHz)) / settings().lowHz);
  let voiceBusy = false, whenVoiceEnds = null;

  // Show the tap mark and sound the tone for beat k, then line up the next beat.
  function beat(k) {
    const t = line[k], began = performance.now();
    if (tap) $('words').querySelectorAll('.syl').forEach((e) => e.classList.toggle('now', +e.dataset.idx === k));
    if (tones && volume(k) > 0) tone(t.freqHz, ctx.currentTime + 0.01, t.durMs / 1000, toneVolume * volume(k));
    const finished = () => { clearTapMark(); done(); };
    const next = () => (k + 1 < line.length ? prepare(k + 1) : later(finished, began + t.durMs + 100 - performance.now()));
    const speaksNext = speaksAt(k + 1), last = k + 1 === line.length;
    later(() => {
      // Never start new speech, or finish, while the voice is still talking.
      if (voiceBusy && (speaksNext || last)) whenVoiceEnds = next; else next();
    }, t.durMs - (speaksNext ? Math.min(voiceLag, t.durMs / 2) : 0));
  }

  // Ask the voice to speak if needed, and run the beat when it really starts.
  function prepare(k) {
    if (!speaksAt(k)) { beat(k); return; }
    const t = line[k], asked = performance.now();
    let started = false, ended = false;
    const start = () => { if (started || run !== mine) return; started = true; beat(k); };
    const end = () => {
      if (ended || run !== mine) return;
      ended = true; voiceBusy = false; start();
      const fn = whenVoiceEnds; whenVoiceEnds = null; if (fn) fn();
    };
    const onStart = () => {
      if (!started && run === mine) { voiceLag = performance.now() - asked; startWait = 1000; }
      start();
    };
    voiceBusy = true;
    speak(t.text, {
      pitch: t.pitch === 'H' ? Math.pow(2, semitones / 12) : 1,
      rate: Math.max(0.5, Math.min(1.4, 1.1 / (t.durMs / 1000))), volume: volume(k),
    }, onStart, end);
    // Some phones never report when the voice starts or ends. Then carry on by the clock,
    // and wait less next time.
    later(() => { if (!started) { startWait = 250; start(); later(end, t.durMs - 50); } }, startWait);
    later(end, startWait + t.durMs + 2000);
  }
  prepare(0);
}

// Say a whole sentence in one go, at the voice's normal pitch and speed, then call done.
function saySentence(text, done) {
  const mine = run, guess = 800 + text.length * 120; // roughly how long it takes (ms)
  let started = false, ended = false;
  const end = () => { if (!ended && run === mine) { ended = true; done(); } };
  speak(text, {}, () => { started = true; }, end);
  later(() => { if (!started) later(end, guess); }, 1000); // a phone that never reports: go by the guess
  later(end, guess * 2 + 4000);
}

function clearTapMark() { document.querySelectorAll('.syl.now').forEach((e) => e.classList.remove('now')); }

// End the sound but leave the sign up, so "Your turn" stays until someone presses something.
function finish() {
  run++;
  timers.forEach(clearTimeout); timers = [];
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  clearTapMark();
  if (ctx) { ctx.close(); ctx = null; }
  playing = false; document.body.classList.remove('playing');
}
// Stop everything, including waits, and take the sign down.
function stop() { finish(); $('sign').hidden = true; document.body.classList.remove('noTap'); }

// ---- playing the tune by itself ------------------------------------------------------
// Used when no step is running. The three fade levels belong here and are not part of the steps.
// Without a Hindi voice the tone always plays, or there would be no sound at all.
function singSound() {
  const mode = $('mode').value;
  return { voice: mode !== 'tone', tones: mode !== 'voice' || !hindiVoice };
}
function playTune() {
  if (!current) return;
  startSound();
  const silent = current.fade === 'text'; // fade level 3: only the tap marks move
  const semitones = settings().intervalSemitones / (current.fade === 'half' ? 2 : 1);
  playBeats({ line: lineWith(semitones), tap: true, ...(silent ? { voice: false, tones: false } : singSound()) }, stop);
}

// ---- playing a step ------------------------------------------------------------------
// Each step in steps.json has a play list. Its parts run in order.
// The signs are for the patient, so they are always in both languages: [Hindi, English].
const SIGNS = {
  listen: ['सुनिए', 'Listen'],
  together: ['साथ में', 'Together'],
  wait: ['रुकिए', 'Wait'],
  turn: ['आपकी बारी', 'Your turn'],
  tap: ['बाएँ हाथ से थपकी दीजिए', 'Tap with the left hand'],
  sayAloud: ['चिकित्सक: यह वाक्य बोलकर सुनाएँ', 'Therapist: say the phrase aloud'],
  askAloud: ['चिकित्सक: यह सवाल बोलकर पूछें', 'Therapist: ask this aloud'],
  askOwn: ['चिकित्सक: इस वाक्य के बारे में एक सवाल पूछें', 'Therapist: ask a question about the phrase'],
};
// name is the main sign. tap adds the left hand line. question is shown as typed.
function showSign(name, { tap = false, question = '' } = {}) {
  const [hi, en] = SIGNS[name];
  $('signHi').textContent = hi; $('signEn').textContent = en;
  $('signQuestion').textContent = question;
  $('signTap').textContent = tap ? SIGNS.tap.join(' · ') : '';
  document.body.classList.toggle('noTap', !tap);
  $('sign').hidden = false;
}

// "Speech-song" has the rhythm of the tune but an almost flat pitch. The chapter gives no
// number, so 1 semitone between the notes is OUR APPROXIMATION. A therapist must check it.
const SPEECH_SONG_SEMITONES = 1;
const GAP = 600; // a short breath between two parts (ms)
let questionTurn = 0; // goes through the therapist's questions one by one

function pauseSeconds() { return progress.pause || (stepFile ? stepFile.pauseBetweenPhrases : 6); }
function hasVoice() { return !!hindiVoice; }

// Play one part of a step, then call done.
function playPart(part, done) {
  const tap = !!part.tap, hold = () => later(done, pauseSeconds() * 1000);

  if (part.do === 'wait') {
    showSign('wait');
    later(done, (part.seconds === 'pause' ? pauseSeconds() : part.seconds) * 1000);
    return;
  }
  if (part.do === 'turn') { // the app is silent; the tap marks go through the phrase once
    showSign('turn', { tap });
    if (tap) playBeats({ line: tuneLine(), voice: false, tones: false, tap }, done); else done();
    return;
  }
  if (part.do === 'ask') {
    const own = part.text === 'fromPhrase', list = current.questions;
    const question = own ? list[questionTurn++ % list.length] : part.text; // undefined if there are none
    if (!question) { showSign('askOwn'); hold(); return; }                 // never make one up
    if (!hasVoice()) { showSign('askAloud', { question }); hold(); return; }
    showSign('listen', { question });
    const sung = part.sung && phraseToMelody(question, { ...settings(), melodyMode: current.melody });
    // A sung question the engine cannot read, such as one with numbers, is spoken instead.
    if (sung && sung.ok) playBeats({ line: sung.timeline, voice: true, tones: singSound().tones, tap: false }, done);
    else saySentence(question, done);
    return;
  }

  // hum, sing, speechsong or speak
  showSign(part.who === 'app' ? 'listen' : 'together', { tap });
  if (part.do === 'speak') {
    if (hasVoice()) saySentence(current.text, done); else { showSign('sayAloud'); hold(); }
    return;
  }
  const line = part.do === 'speechsong' ? lineWith(SPEECH_SONG_SEMITONES) : tuneLine();
  // 'fade' starts at full volume and is silent from about halfway. Tap marks go on. The chapter
  // only says to fade, so "halfway" is our choice. A phrase of one syllable is too short to fade.
  const volume = part.who === 'fade' ? (k) => Math.max(0, 1 - k / (line.length / 2)) : () => 1;
  playBeats({ line, tap, volume, ...(part.do === 'hum' ? { voice: false, tones: true } : singSound()) }, done);
}

function playStep() {
  startSound();
  const parts = playList(levelNow(), progress.place).flatMap((p) => Array(p.times || 1).fill(p));
  const next = (i) => {
    if (i === parts.length) { if (parts[i - 1].do === 'turn') finish(); else stop(); return; }
    // No extra gap before a wait or the patient's turn, so waits last as long as they say.
    const after = parts[i + 1], gap = !after || ['wait', 'turn'].includes(after.do) ? 0 : GAP;
    playPart(parts[i], () => later(() => next(i + 1), gap));
  };
  next(0);
}

// Help in steps that list firstSound: only the first syllable, then the patient's turn again.
function playFirstSound() {
  const step = stepNow(); if (!step) return;
  const tap = !!step.play.find((p) => p.do === 'turn').tap;
  startSound(); showSign('listen', { tap });
  playBeats({ line: tuneLine().slice(0, 1), voice: true, tones: singSound().tones, tap }, () => { finish(); showSign('turn', { tap }); });
}

// The main Play button: the current step if this phrase is in progress, or else just the tune.
function play() {
  if (!current) return;
  const step = stepNow();
  if (step) playStep(); else playTune();
}

// ---- saved phrases and packs ---------------------------------------------------
// The starter packs are the 20 test phrases. A pack is stored on this device only once it has
// been changed, so packs nobody has edited pick up any new starter phrases we ship later.
const STARTER = {
  family: ['माँ', 'पापा', 'भैया', 'दादी', 'बहन', 'मेरा बेटा आ गया'],
  needs: ['पानी दो', 'मुझे पानी चाहिए', 'भूख लगी है', 'दवाई दो', 'मुझे बैठना है', 'मुझे नींद आ रही है', 'घर चलो'],
  greetings: ['नमस्ते', 'धन्यवाद', 'हाँ', 'नहीं', 'कैसे हैं आप', 'मैं ठीक हूँ', 'आज बारिश है'],
};
const PACKS = ['mine', 'family', 'needs', 'greetings']; // their names are in strings.js, as pack_mine and so on
const packName = (id) => txt('pack_' + id);
const PACK_KEY = 'mitgen.packs.v0';
const OLD_SAVED_KEY = 'mitgen.saved.v0'; // the plain list used before there were packs

function changedPacks() { return read(PACK_KEY) || {}; }
// A pack is a list of { text, flips, fade, splits, questions, melody }. flips is empty if no note was flipped by hand.
// splits, questions and melody are missing on phrases saved before v1.1; build() fills them in.
// fade is 'full', 'half' or 'text'; a phrase without one is 'full'.
function loadPack(id) {
  const plain = (list) => list.map((text) => ({ text, flips: [] }));
  return changedPacks()[id] || plain(id === 'mine' ? read(OLD_SAVED_KEY) || [] : STARTER[id]);
}
function storePack(id, list) {
  if (write(PACK_KEY, { ...changedPacks(), [id]: list })) return true;
  $('saveMsg').textContent = txt('save_failed'); return false;
}

let editing = null; // the text of the phrase being edited, if any
function openPhrase(p) { $('phrase').value = p.text; build(p); go('practice'); }

function renderSaved() {
  const ul = $('saved'), id = $('pack').value, list = loadPack(id); ul.innerHTML = '';
  if (!list.length) ul.append(make('li', txt('pack_empty'), 'small'));
  list.forEach((p, i) => {
    const li = make('li'), text = make('span', p.text); text.lang = 'hi'; li.append(text);
    const tags = [];
    if (p.flips.some(Boolean)) tags.push(txt('tag_flips'));
    if (p.splits && Object.keys(p.splits).length) tags.push(txt('tag_split'));
    if (p.melody === 'natural') tags.push(txt('melody_natural'));
    if (p.fade === 'half') tags.push(txt('tag_fade', { n: 2 }));
    if (p.fade === 'text') tags.push(txt('tag_fade', { n: 3 }));
    if (tags.length) li.append(make('small', tags.join(', '), 'small'));
    const open = make('button', txt('open'));
    open.onclick = () => { editing = null; openPhrase(p); showResult(); };
    const edit = make('button', txt('edit'), 'secondary');
    edit.onclick = () => {
      openPhrase(p); editing = p.text; $('phrase').focus();
      $('msg').textContent = txt('editing');
    };
    const del = make('button', txt('delete'), 'secondary');
    del.onclick = () => { storePack(id, loadPack(id).filter((_, k) => k !== i)); renderSaved(); };
    const buttons = make('div', '', 'acts'); buttons.append(open, edit, del); // keep the three together
    li.append(buttons); ul.append(li);
  });
  $('restorePack').hidden = id === 'mine' || !changedPacks()[id];
}

function savePhrase() {
  if (!current || $('phrase').value !== current.text) convert(); // the text changed since the last Convert
  if (!current) return;                                          // not a phrase we can use: convert() has said why
  const id = $('pack').value, phrase = phraseOnScreen(), text = phrase.text;
  let list = loadPack(id);
  let at = editing === null ? -1 : list.findIndex((p) => p.text === editing);
  if (at < 0) at = list.findIndex((p) => p.text === text);
  if (at >= 0) { list[at] = phrase; list = list.filter((p, k) => k === at || p.text !== text); } // replace, no duplicates
  else list.unshift(phrase);
  if (!storePack(id, list)) return;
  editing = null; $('msg').textContent = '';
  $('saveMsg').textContent = txt('saved_in', { pack: packName(id) }); renderSaved();
}

PACKS.forEach((id) => { const o = make('option'); o.value = id; o.dataset.t = 'pack_' + id; $('pack').append(o); });
$('pack').onchange = () => { editing = null; renderSaved(); };
$('restorePack').onclick = () => {
  const id = $('pack').value;
  if (!confirm(txt('restore_ask', { pack: packName(id) }))) return;
  const packs = changedPacks(); delete packs[id]; write(PACK_KEY, packs); renderSaved();
};

// ---- steps, scoring and sessions --------------------------------------------------
// The steps live in steps.json and the rules in practice.js. The therapist decides whether each
// try was correct, and the points follow from that. The app never listens to anyone.
//
// Where the therapist is up to, saved on this device after every tap:
//   level      'I' to 'IV', or null until the therapist picks one
//   place      the step inside that level (see practice.js)
//   phrase     the phrase in progress, as { text, flips, fade, splits, questions, melody }, or null
//   left       the phrase just done or left, as { text, result }, or null
//   session    the open session, as { date, level, points, possible, phrases }, or null
//   countFrom  how many sessions were saved when this level began; earlier ones do not count
//   rule       the therapist's own { percent, sessionsInARow }, or null to use steps.json
//   pause      the therapist's own pause in seconds, or null to use steps.json
const PROGRESS_KEY = 'remi.progress.v2', SESSIONS_KEY = 'remi.sessions.v2';
let stepFile = null;
let progress = { level: null, place: null, phrase: null, left: null, session: null, countFrom: 0, rule: null, pause: null, ...(read(PROGRESS_KEY) || fromV1()) };

// v1.1 scored tries as right or wrong, so its sessions are left alone and never counted here.
// Only the level, the phrase and the therapist's numbers carry over.
function fromV1() {
  const { level, phrase, rule, pause } = read('remi.progress.v1') || {};
  return { level, phrase, rule, pause };
}

function savedSessions() { return read(SESSIONS_KEY) || []; }
function saveProgress() { if (!write(PROGRESS_KEY, progress)) $('stepMsg').textContent = txt('save_failed'); }
function levelNow() { return stepFile && stepFile.levels.find((l) => l.id === progress.level); }
function levelAfter() { return stepFile.levels[stepFile.levels.indexOf(levelNow()) + 1]; } // undefined after the last
function moveUpRule() { return progress.rule || stepFile.levelUp; }
function countedSessions() { return savedSessions().slice(progress.countFrom); }

// Is the phrase on screen the one in progress?
function onPhrase() { return !!(current && progress.phrase && current.text.trim() === progress.phrase.text); }
// The step to play, or null if the phrase on screen is not in progress.
function stepNow() {
  const level = onPhrase() && levelNow();
  return level ? stepAt(level, progress.place) : null;
}
// Remember flipped notes, splits, questions and the fade level of the phrase in progress.
function keepPhrase() { if (onPhrase()) { progress.phrase = phraseOnScreen(); saveProgress(); } }

function startLevel(id) {
  const level = stepFile.levels.find((l) => l.id === id);
  progress = { ...progress, level: id, place: level ? firstPlace(level) : null, phrase: null, left: null, countFrom: savedSessions().length };
}

// The phrase in progress is done or left: another one must be chosen.
function leavePhrase(result) { progress.left = { text: progress.phrase.text, result }; progress.phrase = null; }

// The therapist tapped a result: 'yes', 'cue' or 'no'. The rules in practice.js give the points.
function scoreTry(answer) {
  const session = progress.session;
  if (!session || !onPhrase() || progress.place.state === 'backup') return;
  stop();
  const { result, place, points, possible } = score(levelNow(), progress.place, answer);
  session.points += points; session.possible += possible;
  if (!session.phrases.includes(progress.phrase.text)) session.phrases.push(progress.phrase.text);
  progress.place = place;
  if (result === 'finished' || result === 'dropped') leavePhrase(result);
  $('stepMsg').textContent = result === 'next' ? txt('did_next', { step: place.stepId }) : '';
  saveProgress(); renderSteps();
}

// Show the card. Nothing is changed here, so it is safe to call at any time.
function renderSteps() {
  if (!stepFile) return;
  const level = levelNow(), show = (id, yes) => { $(id).hidden = !yes; };
  show('stepWarn', !stepFile.checkedByTherapist);
  show('levelPick', !level); show('levelNow', level);
  renderSessions(); $('pause').value = pauseSeconds();
  const playing = stepNow(); // Play runs this step, if there is one
  show('playHint', playing); show('tune', playing); show('silent', current && current.fade === 'text' && !playing);
  if (playing) $('playHint').textContent = txt(progress.place.state === 'backup' ? 'play_backup' : 'play_step', { step: playing.id });
  // Inside a step the fade level is not used, so the note names on the tiles can change.
  if (current) { timeline = tuneLine(); $('words').querySelectorAll('.note').forEach((el, i) => { el.textContent = timeline[i].note; }); }
  if (!level) return;

  const { session, place, phrase, left } = progress, rule = moveUpRule(), last = !levelAfter();
  const parts = { n: sessionsInARow(countedSessions(), level.id, rule.percent), need: rule.sessionsInARow, percent: rule.percent };
  $('levelName').textContent = level.name;
  $('levelRun').textContent = level.scored ? txt('level_run', parts) + (last ? ' · ' + txt('level_last') : '') : txt('level_unscored');
  show('comfortable', !level.scored); // Level I: the therapist simply decides
  show('moveUpBox', level.scored && !session && readyToMoveUp(countedSessions(), level.id, rule));
  $('moveUpText').textContent = txt(last ? 'levels_complete' : 'move_up_text', parts); show('moveUp', !last);

  show('sessionStart', level.scored && !session); show('sessionEnd', session); show('sessionScore', session);
  if (session) $('sessionScore').textContent = session.possible ? txt('session_score', { ...session, percent: percent(session) }) : txt('session_none');
  $('levelChange').disabled = !!session; // a session belongs to one level

  // Which phrase? After one is finished or dropped, a different one must be chosen.
  const same = current && left && left.text === current.text.trim();
  show('phraseBox', !onPhrase()); show('phraseBack', phrase); show('phraseUse', current && !same);
  $('phraseUse').textContent = txt(phrase ? 'phrase_instead' : 'phrase_use');
  $('phraseText').textContent = phrase ? txt('phrase_other', { phrase: phrase.text })
    : left && (same || !current) ? txt('phrase_' + left.result, { phrase: left.text })
    : current ? txt('phrase_ready', { phrase: current.text.trim() }) : txt('phrase_none');

  show('stepNow', onPhrase());
  const step = stepAt(level, place), list = playList(level, place), { state } = place;
  $('stepOf').textContent = txt('step_of', { a: level.steps.indexOf(step) + 1, b: level.steps.length });
  $('stepName').textContent = step.id + ' ' + step.name; $('stepWhat').textContent = step.what;
  show('songNote', list.some((p) => p.do === 'speechsong'));
  show('noQuestions', list.some((p) => p.text === 'fromPhrase') && !(current && current.questions.length));
  show('firstSound', step.rule === 'cue');

  show('nextTune', step.rule === 'none');
  show('scoreHint', level.scored && !session);
  show('backupBox', session && state === 'backup');
  $('backupText').textContent = txt('backup_text', { step: step.id, backup: step.backup });
  $('tryAgain').textContent = txt('try_again', { step: step.id });
  show('retryNote', session && state === 'retry'); show('bonusText', session && state === 'bonus');
  // Which buttons? They depend on the step's rule.
  const [yes, no] = state === 'bonus' ? ['yes', 'no'] : step.rule === 'single' ? ['acceptable', 'not_acceptable'] : ['correct', 'not_correct'];
  show('scoreBox', session && state !== 'backup'); show('scoreCue', step.rule === 'cue');
  $('scoreYes').textContent = txt(yes); $('scoreNo').textContent = txt(no);
}

// The Progress section: the latest sessions, newest first, and the numbers for moving up.
function renderSessions() {
  const level = levelNow(), rule = moveUpRule(), all = savedSessions();
  const run = level && { n: sessionsInARow(countedSessions(), level.id, rule.percent), need: rule.sessionsInARow, percent: rule.percent };
  $('sessionRun').textContent = level ? `${txt('session_level', { level: level.id })}. ${level.scored ? txt('level_run', run) : txt('level_unscored')}` : '';
  $('rulePercent').value = rule.percent; $('ruleSessions').value = rule.sessionsInARow;
  $('sessionList').replaceChildren(...all.slice(-10).reverse().map((s) => {
    const li = make('li');
    li.append(make('span', s.date), make('span', txt('session_level', s)), make('span', txt('session_row', s)), make('span', percent(s) + '%'));
    return li;
  }));
  if (!all.length) $('sessionList').append(make('li', txt('sessions_none'), 'small'));
}

$('levelSet').onclick = () => { startLevel($('level').value); $('stepMsg').textContent = ''; saveProgress(); renderSteps(); };
$('levelChange').onclick = () => {
  if (progress.session || !confirm(txt('level_change_ask'))) return;
  startLevel(null); $('stepMsg').textContent = ''; saveProgress(); renderSteps();
};
// Only these two buttons move a patient up. It never happens by itself.
$('moveUp').onclick = $('comfortable').onclick = () => {
  stop(); startLevel(levelAfter().id); $('stepMsg').textContent = txt('moved_up'); saveProgress(); renderSteps();
};
$('nextTune').onclick = () => { stop(); leavePhrase('tune'); $('stepMsg').textContent = ''; saveProgress(); renderSteps(); };
$('sessionStart').onclick = () => {
  progress.session = { date: dayKey(new Date()), level: progress.level, points: 0, possible: 0, phrases: [] };
  progress.left = null; // a new session may use any phrase again
  $('stepMsg').textContent = ''; saveProgress(); renderSteps();
};
$('sessionEnd').onclick = () => {
  const s = progress.session;
  if (isUnfinished(progress.place) && !confirm(txt('session_unfinished_ask'))) return;
  // If saving fails, keep the session open so its points are not lost.
  if (s.possible && !write(SESSIONS_KEY, [...savedSessions(), s])) { $('stepMsg').textContent = txt('save_failed'); return; }
  $('stepMsg').textContent = s.possible ? txt('session_saved', { ...s, percent: percent(s) }) : txt('session_empty');
  // A step that was not finished does not count. The next session begins it again.
  progress.place = firstTry(progress.place.stepId);
  stop(); progress.session = null; saveProgress(); renderSteps();
};
$('phraseUse').onclick = () => {
  progress.phrase = phraseOnScreen(); progress.place = firstPlace(levelNow()); progress.left = null;
  $('stepMsg').textContent = ''; saveProgress(); renderSteps();
};
$('phraseBack').onclick = () => { editing = null; openPhrase(progress.phrase); showResult(); };
$('scoreYes').onclick = () => scoreTry('yes');
$('scoreCue').onclick = () => scoreTry('cue');
$('scoreNo').onclick = () => scoreTry('no');
$('tryAgain').onclick = () => { stop(); progress.place = tryAgain(progress.place); saveProgress(); renderSteps(); };
$('rulePercent').onchange = $('ruleSessions').onchange = () => {
  // Keep to whole numbers inside the limits. An empty box goes back to the number in steps.json.
  const number = (id, max, usual) => Math.min(max, Math.max(1, Math.round(+$(id).value) || usual));
  progress.rule = {
    percent: number('rulePercent', 100, stepFile.levelUp.percent),
    sessionsInARow: number('ruleSessions', 50, stepFile.levelUp.sessionsInARow),
  };
  saveProgress(); renderSteps();
};

$('pause').onchange = () => {
  progress.pause = Math.min(30, Math.max(1, Math.round(+$('pause').value) || stepFile.pauseBetweenPhrases));
  saveProgress(); renderSteps();
};
// One question on each line. They belong to the phrase, so Save keeps them with it.
$('questions').oninput = () => {
  if (!current) return;
  current.questions = $('questions').value.split('\n').map((q) => q.trim()).filter(Boolean);
  $('saveMsg').textContent = ''; keepPhrase(); renderSteps();
};

async function loadSteps() {
  try { stepFile = await (await fetch('steps.json')).json(); } catch { $('stepFail').hidden = false; return; }
  $('level').replaceChildren(...stepFile.levels.map((l) => { const o = make('option', l.name); o.value = l.id; return o; }));
  // If there is no saved step, or it is no longer in steps.json, begin that level again.
  const level = levelNow();
  if (level && !(progress.place && stepAt(level, progress.place))) progress.place = firstPlace(level);
  renderSteps();
}
loadSteps();

// ---- therapist and patient views -------------------------------------------------
// Everything here stays on this device. The PIN is not security: anyone who clears the
// browser's data can remove it. It only stops a patient changing things by accident.
const PIN_KEY = 'mitgen.pin.v0', VIEW_KEY = 'mitgen.patient.v0', LOG_KEY = 'mitgen.log.v0';
let pin = read(PIN_KEY);
function inPatientView() { return document.body.classList.contains('patient'); }

// Ask for four digits. check(digits) returns an error message, or '' to accept and close.
let checkPin = null;
function askPin(title, check) {
  checkPin = check; $('pinTitle').textContent = title; $('pinMsg').textContent = ''; $('pinInput').value = '';
  if (!$('pinBox').open) $('pinBox').showModal();
  $('pinInput').focus();
}
$('pinForm').onsubmit = (e) => {
  e.preventDefault();
  // Hindi keyboards can type Hindi digits, so turn those into 0 to 9.
  const digits = $('pinInput').value.replace(/[\u0966-\u096F]/g, (d) => d.charCodeAt(0) - 0x966);
  if (!/^[0-9]{4}$/.test(digits)) { $('pinMsg').textContent = txt('pin_four'); return; }
  const before = checkPin, error = checkPin(digits);
  if (error) { $('pinMsg').textContent = error; $('pinInput').value = ''; $('pinInput').focus(); }
  else if (checkPin === before) $('pinBox').close(); // stay open if the check asked a second question
};
$('pinCancel').onclick = () => $('pinBox').close();

function setPin(then) {
  askPin(txt('pin_choose'), (first) => {
    askPin(txt('pin_again'), (second) => {
      if (second !== first) return txt('pin_differ');
      pin = first; write(PIN_KEY, pin); then(); return '';
    });
    return '';
  });
}

function showPatient() { go('practice'); document.body.classList.add('patient'); showToday(); }
function openPatient() {
  stop();
  // Remember the phrase, flipped notes and settings, so a reload stays in the patient view.
  write(VIEW_KEY, { ...phraseOnScreen(), settings: settings(), mode: $('mode').value });
  showPatient();
}
$('toPatient').onclick = () => {
  $('viewMsg').textContent = current ? '' : txt('need_phrase');
  if (!current) return;
  if (pin) openPatient(); else setPin(openPatient);
};
$('changePin').onclick = () => setPin(() => { $('viewMsg').textContent = txt('pin_saved'); });
$('toTherapist').onclick = () => askPin(txt('pin_title'), (typed) => {
  if (typed !== pin) return txt('pin_wrong');
  stop(); write(VIEW_KEY, null); document.body.classList.remove('patient'); return '';
});

// After a reload, go back to the patient view if that is where we were.
function restoreView() {
  const v = read(VIEW_KEY);
  if (!v || !pin) {
    if (progress.phrase) openPhrase(progress.phrase); // carry on with the phrase in progress
    return;
  }
  $('speed').value = v.settings.syllablesPerSecond; $('low').value = v.settings.lowHz;
  $('interval').value = v.settings.intervalSemitones; $('tie').value = v.settings.tieRule;
  $('fw').checked = v.settings.functionWordsLow; $('mode').value = v.mode;
  if (!$('mode').value) $('mode').value = 'both'; // a sound option that no longer exists
  updateLabels(); $('phrase').value = v.text; build(v);
  if (current) showPatient();
}

// ---- practice log ------------------------------------------------------------------
// "I practised" counts attempts per day and per step, as { '2026-12-24': { stepId: 3 } }.
// No names and no sound: only a date, a step and a number, kept on this device.
const TARGET = { min: 5, max: 10 }; // attempts per day, from the project plan
function dayKey(d) {
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; // the local date, not UTC
}
function attemptsOn(log, key) { return Object.values(log[key] || {}).reduce((a, b) => a + b, 0); }

function showToday() {
  const log = read(LOG_KEY) || {}, n = attemptsOn(log, dayKey(new Date()));
  $('today').replaceChildren(
    make('span', `आज: ${n} (लक्ष्य: ${TARGET.min} से ${TARGET.max})`),
    make('span', `Today: ${n} (target: ${TARGET.min} to ${TARGET.max})`),
  );
  $('logToday').textContent = txt('log_today', { n, ...TARGET });
  $('logTarget').textContent = txt('log_target', TARGET);
  drawLog(log);
}

function drawLog(log) {
  const days = [];
  for (let back = 6; back >= 0; back--) {
    const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - back);
    days.push({ d, n: attemptsOn(log, dayKey(d)) });
  }
  const top = Math.max(TARGET.max, ...days.map((x) => x.n)) * 1.2; // leave room above for the number
  const pct = (n) => (n / top) * 100 + '%';
  const plot = $('logPlot'), names = $('logDays'); plot.innerHTML = ''; names.innerHTML = '';
  const band = make('div'); band.id = 'logBand';
  band.style.bottom = pct(TARGET.min); band.style.height = pct(TARGET.max - TARGET.min); plot.append(band);
  days.forEach(({ d, n }) => {
    const col = make('div', '', 'day'), bar = make('div', '', 'bar'), count = make('div', String(n), 'count');
    bar.style.height = pct(n); count.style.bottom = pct(n);
    col.title = txt('log_day', { n, day: d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) });
    col.append(bar, count); plot.append(col);
    const name = make('span', d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-GB', { weekday: 'short' }));
    name.append(make('br'), String(d.getDate())); names.append(name);
  });
  plot.setAttribute('aria-label', txt('log_week') + ' ' + days.map(({ d, n }) => `${dayKey(d)}: ${n}`).join(', '));
}

// Download rows as a CSV file, which opens in Excel or Google Sheets.
function download(name, header, rows) {
  // The first character tells Excel that the file is UTF-8, so Hindi shows correctly.
  const url = URL.createObjectURL(new Blob(['\uFEFF' + [header, ...rows].join('\r\n') + '\r\n'], { type: 'text/csv' }));
  const a = make('a'); a.href = url; a.download = `${name}-${dayKey(new Date())}.csv`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
// The name of a step in the practice log. Rows from before v1.1 used placeholder steps.
function stepLabel(id) {
  if (id === 'none') return 'No step set';
  if (id.startsWith('placeholder-')) return 'Old placeholder step';
  const step = stepFile && stepFile.levels.flatMap((l) => l.steps).find((s) => s.id === id);
  return step ? step.id + ' ' + step.name : id;
}
// Home practice: one row per day and step.
$('csv').onclick = () => {
  const log = read(LOG_KEY) || {}, cell = (v) => '"' + String(v).replace(/"/g, '""') + '"';
  const rows = Object.keys(log).sort().flatMap((date) =>
    Object.entries(log[date]).map(([id, n]) => [date, n, cell(stepLabel(id))].join(',')));
  $('logMsg').textContent = rows.length ? '' : txt('csv_empty');
  if (rows.length) download('practice-log', 'date,attempts,step', rows);
};
// Therapist sessions: one row each. No names and no phrases.
$('sessionCsv').onclick = () => {
  const rows = savedSessions().map((s) => [s.date, s.level, s.points, s.possible, percent(s)].join(','));
  $('sessionMsg').textContent = rows.length ? '' : txt('csv_empty');
  if (rows.length) download('sessions', 'date,level,points,possible,percent', rows);
};
// The page may stay open past midnight, so refresh the count when someone comes back to it.
document.addEventListener('visibilitychange', () => { if (!document.hidden) showToday(); });

$('practised').onclick = () => {
  const log = read(LOG_KEY) || {}, key = dayKey(new Date()), day = log[key] || (log[key] = {});
  const step = progress.place ? progress.place.stepId : 'none'; // home practice never counts towards a session
  day[step] = (day[step] || 0) + 1;
  if (write(LOG_KEY, log)) showToday(); else $('today').textContent = txt('save_failed');
};

// ---- first-run screen ------------------------------------------------------------
$('continue').onclick = () => {
  write('mitgen.consent.v0', true); // remembered on this device, so it is shown only once
  document.documentElement.classList.remove('firstRun'); scrollTo(0, 0);
};

// ---- sections: Practice, Phrases, Progress, More -----------------------------------
function go(name) {
  document.querySelector('main').dataset.tab = name;
  document.querySelectorAll('nav button').forEach((b) => {
    if (b.dataset.go === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  scrollTo(0, 0);
}
document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => { stop(); go(b.dataset.go); }; });

['मुझे पानी चाहिए', 'नमस्ते', 'मुझे बैठना है'].forEach((text) => {
  const b = make('button', text);
  b.onclick = () => { editing = null; $('phrase').value = text; convert(); showResult(); };
  $('examples').append(b);
});

// ---- demo screen, for filming --------------------------------------------------------
// Shows only the syllables, the notes, the signs and Play. If a phrase is in progress, Play runs
// its current step; otherwise it plays an example phrase. Close it with the x or the Esc key.
function inDemo() { return document.body.classList.contains('demo'); }
function openDemo() {
  if (!stepNow()) { editing = null; $('phrase').value = 'मुझे पानी चाहिए'; build({ text: 'मुझे पानी चाहिए', ...(progress.phrase && progress.phrase.text === 'मुझे पानी चाहिए' ? progress.phrase : {}) }); }
  go('practice');
  document.body.classList.add('demo');
  // Full screen hides the browser's own bars. Some phones do not allow it, which is fine.
  try { document.documentElement.requestFullscreen().catch(() => {}); } catch { /* not supported */ }
}
function closeDemo() {
  if (!inDemo()) return;
  stop(); document.body.classList.remove('demo');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
$('demoExit').onclick = closeDemo;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDemo(); });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) closeDemo(); });

// ---- menu language -------------------------------------------------------------------
function showLanguage() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = txt(el.dataset.t); });
  $('lang').textContent = lang === 'hi' ? 'English' : 'हिन्दी'; // the button names the other language
  $('msg').textContent = $('saveMsg').textContent = $('viewMsg').textContent = $('logMsg').textContent = $('sessionMsg').textContent = $('stepMsg').textContent = $('splitMsg').textContent = '';
  pickVoice(); renderSaved(); renderSteps(); showToday();
}
$('lang').onclick = () => { lang = lang === 'hi' ? 'en' : 'hi'; write(LANG_KEY, lang); showLanguage(); };

// The worked example on the How it works card comes from the real engine.
function showExample() {
  const r = phraseToMelody('मुझे पानी चाहिए');
  let i = 0;
  r.words.forEach((w) => {
    const word = make('div', '', 'word');
    w.syllables.forEach((s) => word.append(tile(s, r.timeline[i++].note)));
    $('howWords').append(word);
  });
}

$('convert').onclick = () => { convert(); showResult(); };
$('demo').onclick = openDemo;
$('play').onclick = play;
$('tune').onclick = playTune;
$('firstSound').onclick = playFirstSound;
$('fade').onchange = () => { if (!current) return; stop(); current.fade = $('fade').value; $('saveMsg').textContent = ''; render(); };
$('melody').onchange = () => { if (current) build({ ...phraseOnScreen(), melody: $('melody').value }); };
$('stop').onclick = stop;
$('save').onclick = savePhrase;
$('splitWord').onchange = showSplit;
$('splitUse').onclick = useSplit;
['speed', 'low', 'interval', 'tie', 'fw'].forEach((id) => $(id).addEventListener('input', () => {
  updateLabels(); if (current) build(phraseOnScreen()); // keep what the therapist set for this phrase
}));
updateLabels(); showLanguage(); showExample(); go('practice'); restoreView();

// ---- offline copy and updates ------------------------------------------------------
// sw.js keeps a copy of the app, so it opens offline. When a newer copy has been downloaded,
// show a button. The page never reloads by itself, so practice is not interrupted.
if ('serviceWorker' in navigator) {
  const hadCopy = !!navigator.serviceWorker.controller; // false on the very first visit
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadCopy) $('update').hidden = false; });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    // Look for a new version when someone comes back to the page.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}
$('update').onclick = () => location.reload();
