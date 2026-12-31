// The app: everything on screen and every sound. The Hindi rules are in engine.js, the menu
// text is in strings.js, the practice steps are in steps.json, and the rules for moving through
// them are in practice.js.
import { phraseToMelody, readSplit, buildTimeline, noteName, ERROR_MESSAGES, EXCEPTIONS } from './engine.js';
import { firstTry, firstPlace, stepAt, score, tryAgain, isUnfinished, playList, percent, sessionsInARow, readyToMoveUp } from './practice.js';
import { isTicked, tickPhrase, untickPhrase, updatePhrase, movePlace, isTimeToChange,
  addAsk, waitingAsks, notYet, removeAsk, hasText } from './requests.js';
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
const LANG_KEY = 'mitgen.lang.v0', LOG_KEY = 'mitgen.log.v0', MINE_KEY = 'remi.mine.v1';
let lang = read(LANG_KEY) === 'hi' ? 'hi' : 'en';
// Look up menu text and fill in parts such as {n}.
function txt(key, parts = {}) {
  return TEXT[key][lang === 'hi' ? 1 : 0].replace(/\{(\w+)\}/g, (_, name) => parts[name]);
}

// ---- the phrase and its melody ---------------------------------------------------
let current = null;   // { text, words, fade, splits, questions, wider, melody }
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
  build({ ...((editing !== null || changing !== null) && current ? phraseOnScreen() : {}), text: $('phrase').value, flips: [] });
}

// Bring the tune into view; on a phone it can start below the edge of the screen.
function showResult() { if (current) $('result').scrollIntoView({ block: 'start' }); }

// Show the phrase turning into its tune: the syllables stand in a flat line, then rise or fall to
// their notes one by one. Only for show: Play works at any moment and ends it.
let revealTimer = null;
function reveal() {
  endReveal();
  if (!current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const tiles = $('words').querySelectorAll('.syl');
  tiles.forEach((el, i) => el.style.setProperty('--i', i));
  $('words').classList.add('reveal');
  revealTimer = setTimeout(endReveal, 700 + tiles.length * 220 + 500); // matches style.css
}
function endReveal() { clearTimeout(revealTimer); $('words').classList.remove('reveal'); }

// The notes the therapist flipped by hand, in order: 'H', 'L', or null if not flipped.
function flippedNotes() { return current.words.flatMap((w) => w.syllables).map((s) => s.manual || null); }

// The phrase on screen in the form that is saved: { text, flips, fade, splits, questions, melody }.
function phraseOnScreen() {
  const flips = flippedNotes(), { text, fade, splits, questions, wider, melody } = current;
  return { text: text.trim(), flips: flips.some(Boolean) ? flips : [], fade, splits, questions, wider, melody };
}

// Turn a phrase into a melody, then put back any notes flipped by hand. Only text is needed.
// splits holds the therapist's own splits for words in this phrase, as { word: 'कर-व-टें' }.
// questions and wider hold the therapist's own questions about the phrase, for steps III.3 and IV.4.
// melody is 'stress' or 'natural' (see engine.js). Notes flipped by hand win over both.
function build({ text, flips = [], fade = 'full', splits = {}, questions = [], wider = [], melody = 'stress' }) {
  stop(); $('saveMsg').textContent = '';
  const r = phraseToMelody(text, { ...settings(), splits, melodyMode: melody });
  if (!r.ok) {
    $('msg').textContent = ERROR_MESSAGES[r.error][lang];
    $('result').hidden = true; current = null; showPatientCard(); renderSteps(); return;
  }
  $('msg').textContent = '';
  const all = r.words.flatMap((w) => w.syllables);
  // If the engine now splits this phrase differently, old flips would land on the wrong syllables: skip them.
  // This is also what clears them when the therapist's split changes the number of syllables.
  all.forEach((s) => { s.auto = s.pitch; }); // the note the rules chose, so a flip can be undone
  if (flips.length === all.length) all.forEach((s, i) => { if (flips[i]) s.pitch = s.manual = flips[i]; });
  // Forget splits for words that are no longer in the phrase.
  const used = Object.entries(splits).filter(([word]) => r.words.some((w) => w.text === word));
  current = { text, words: r.words, fade, splits: Object.fromEntries(used), questions, wider, melody };
  $('questions').value = questions.join('\n'); $('wider').value = wider.join('\n');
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
    `<div class="mark">${s.pitch === 'H' ? 'H ↑' : 'L ↓'}</div><div class="note">${note}</div><div class="hand"><svg viewBox="0 0 48 48" aria-hidden="true"><use href="#tapHand"/></svg></div>`;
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
        if (inPatientView() || inDemo() || progress.running) return; // only the therapist, and not during a session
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
  document.body.classList.toggle('longPhrase', timeline.length > 8); // smaller tiles, so home practice still fits a small phone
  $('melody').value = current.melody; $('fade').value = current.fade; $('silent').hidden = current.fade !== 'text' || !!stepNow();
  $('result').hidden = false; showPatientCard();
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

// A hum, for Level I: a soft "mmm" on each beat, sliding from the note before. A voice has many
// overtones, which a plain tone lacks; they also let a small phone speaker play these low notes.
const HUM = [1, 0.7, 0.42, 0.2, 0.1, 0.06, 0.035, 0.02]; // how strong each overtone is, chosen by ear
function hum(freq, from, startSec, durSec, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain(), soft = ctx.createBiquadFilter();
  const wobble = ctx.createOscillator(), depth = ctx.createGain(), end = startSec + durSec;
  o.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(HUM.length + 1), new Float32Array([0, ...HUM])));
  o.frequency.setValueAtTime(from, startSec);
  o.frequency.exponentialRampToValueAtTime(freq, startSec + 0.09);
  wobble.frequency.value = 5; depth.gain.setValueAtTime(0, startSec); // a slight wobble once the note has settled
  depth.gain.setValueAtTime(0, startSec + Math.min(0.3, durSec / 2)); depth.gain.linearRampToValueAtTime(freq * 0.006, end);
  soft.type = 'lowpass'; soft.frequency.value = 1100;
  g.gain.setValueAtTime(0, startSec);
  g.gain.linearRampToValueAtTime(vol, startSec + Math.min(0.09, durSec / 4));
  g.gain.linearRampToValueAtTime(vol * 0.8, startSec + durSec * 0.8);
  g.gain.linearRampToValueAtTime(0, startSec + durSec * 0.98);
  wobble.connect(depth).connect(o.frequency); o.connect(soft).connect(g).connect(ctx.destination);
  o.start(startSec); wobble.start(startSec); o.stop(end); wobble.stop(end);
}

let hindiVoice = null;
function pickVoice() {
  const voices = 'speechSynthesis' in window ? speechSynthesis.getVoices() : [];
  hindiVoice = voices.find((v) => /^hi/i.test(v.lang)) || null;
  $('voiceInfo').textContent = hindiVoice ? txt('voice_found', { name: hindiVoice.name }) : txt('voice_none');
}
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = pickVoice; // phones load voices late

// ऐ before य sounds wrong when the voice says one syllable at a time: भै already ends in the "y" sound
// that starts या, so it comes out twice. The tiles and the tune do not change, only what is said:
//   भैया, मैया (ै then या): said as one word, भइया, across both beats. The tone carries the tune.
//   तैयार (ै then another य): the first syllable is said as तय.
// Both were chosen by ear. Gives back { text, beats }, or null if the beat before already said it.
function sayAs(line, k) {
  const t = line[k], aiYa = (x, y) => x && y && x.word === y.word && x.text.endsWith('ै') && y.text.startsWith('य');
  if (aiYa(line[k - 1], t) && t.text === 'या') return null;
  if (!aiYa(t, line[k + 1])) return { text: t.text, beats: 1 };
  const start = t.text.slice(0, -1);
  return line[k + 1].text === 'या' ? { text: start + 'इया', beats: 2 } : { text: start + 'य', beats: 1 };
}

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
  endReveal(); playing = true; document.body.classList.add('playing');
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
//   flat    leave the voice at its own pitch (speech-song)?      humming  hum the notes instead of plain tones?
function playBeats({ line, voice, tones, tap, volume = () => 1, flat = false, humming = false }, done) {
  const mine = run;
  const useVoice = voice && hindiVoice, toneVolume = useVoice ? 0.08 : 0.25; // softer under a voice
  const speaksAt = (k) => useVoice && k < line.length && volume(k) > 0 && sayAs(line, k) !== null; // is there a syllable to say on beat k?
  const semitones = 12 * Math.log2(Math.max(...line.map((t) => t.freqHz)) / settings().lowHz);
  let voiceBusy = false, whenVoiceEnds = null;

  // Show the tap mark and sound the tone for beat k, then line up the next beat.
  function beat(k) {
    const t = line[k], began = performance.now();
    if (tap) $('words').querySelectorAll('.syl').forEach((e) => e.classList.toggle('now', +e.dataset.idx === k));
    if (humming && tones && volume(k) > 0) hum(t.freqHz, line[Math.max(0, k - 1)].freqHz, ctx.currentTime + 0.01, t.durMs / 1000, 0.32 * volume(k));
    else if (tones && volume(k) > 0) tone(t.freqHz, ctx.currentTime + 0.01, t.durMs / 1000, toneVolume * volume(k));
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
    const say = sayAs(line, k), high = t.pitch === 'H' && !flat ? semitones : 0;
    speak(say.text, {
      pitch: Math.pow(2, high / say.beats / 12), // a word across two beats stays between the two notes
      rate: say.beats > 1 ? Math.max(0.55, Math.min(1.1, 0.65 / (t.durMs / 1000))) : Math.max(0.5, Math.min(1.4, 1.1 / (t.durMs / 1000))),
      volume: volume(k),
    }, onStart, end);
    // Some phones never report when the voice starts or ends. Then carry on by the clock,
    // and wait less next time.
    later(() => { if (!started) { startWait = 250; start(); later(end, t.durMs * say.beats - 50); } }, startWait);
    later(end, startWait + t.durMs * say.beats + 2000);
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
function stop() { finish(); $('sign').hidden = true; showAbout(null); document.body.classList.remove('noTap'); }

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
  singIt: ['चिकित्सक: आप गाएँ', 'Therapist: you sing'],
  humIt: ['चिकित्सक: आप गुनगुनाएँ', 'Therapist: you hum'],
  saySong: ['चिकित्सक: लय में बोलें, गाएँ नहीं', 'Therapist: say this in speech-song'],
  askAloud: ['चिकित्सक: यह सवाल बोलकर पूछें', 'Therapist: ask this aloud'],
  question: ['सवाल सुनिए', 'Listen to the question'],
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

// In a question step the tiles still show the phrase, not the question, so say so. In II.4 the phrase
// is the answer. In the other steps any fitting answer counts, so it is only what the question is about.
const ABOUT = {
  answer: ['जवाब', 'Answer'],
  about: ['सवाल इस वाक्य के बारे में है', 'The question is about this phrase'],
};
function showAbout(name) {
  document.body.classList.toggle('questionStep', !!name); $('askAbout').hidden = !name;
  if (name) { const [hi, en] = ABOUT[name]; $('askAbout').children[0].textContent = hi; $('askAbout').children[1].textContent = en; }
}

// "Speech-song" keeps the slow rhythm and stress of the tune, but the pitch moves as in speech. So
// there are no tones: the voice says each syllable at its own pitch, the stressed ones louder.
// A phone voice cannot really do this. It is OUR APPROXIMATION, and a therapist must check it.
const SONG_SOFT = 0.8;
const HOLD = 4000;    // time for the therapist to say something aloud (ms)
const LEAD_IN = 900;  // a short breath after a score, before the next step plays (ms)
const GAP = 600; // a short breath between two parts (ms)
let questionTurn = 0; // goes through the therapist's questions one by one

function pauseSeconds() { return progress.pause || (stepFile ? stepFile.pauseBetweenPhrases : 6); }
function selfSinging() { return progress.running && $('self').checked; } // the therapist sings; Remi shows the beat
function hasVoice() { return !!hindiVoice && !selfSinging(); }

// Play one part of a step, then call done.
function playPart(part, done) {
  const tap = !!part.tap, hold = () => later(done, HOLD);

  if (part.do === 'wait') {
    showSign('wait');
    later(done, part.seconds * 1000);
    return;
  }
  if (part.do === 'turn') { // the app is silent; the tap marks go through the phrase once
    showSign('turn', { tap });
    if (tap) playBeats({ line: tuneLine(), voice: false, tones: false, tap }, done); else done();
    return;
  }
  if (part.do === 'ask') {
    showAbout(part.text === 'fromPhrase' || part.text === 'wider' ? 'about' : 'answer');
    const list = { fromPhrase: current.questions, wider: current.wider }[part.text];
    const question = list ? list[questionTurn++ % list.length] : part.text; // undefined if there are none
    if (!question) { showSign('askOwn'); hold(); return; }                 // never make one up
    if (!hasVoice()) { showSign('askAloud', { question }); hold(); return; }
    showSign('question', { question });
    const sung = part.sung && phraseToMelody(question, { ...settings(), melodyMode: current.melody });
    // A sung question the engine cannot read, such as one with numbers, is spoken instead.
    if (sung && sung.ok) playBeats({ line: sung.timeline, voice: true, tones: singSound().tones, tap: false }, done);
    else saySentence(question, done);
    return;
  }

  // hum, sing, speechsong or speak
  showAbout(null);
  showSign(part.who === 'app' ? 'listen' : 'together', { tap });
  if (part.do === 'speak') {
    if (hasVoice()) saySentence(current.text, done); else { showSign('sayAloud'); hold(); }
    return;
  }
  const line = tuneLine(), song = part.do === 'speechsong';
  // 'fade' starts at full volume and is silent from about halfway. Tap marks go on. The chapter
  // only says to fade, so "halfway" is our choice. A phrase of one syllable is too short to fade.
  const fading = part.who === 'fade' ? (k) => Math.max(0, 1 - k / (line.length / 2)) : () => 1;
  const volume = song ? (k) => fading(k) * (line[k].pitch === 'H' ? 1 : SONG_SOFT) : fading;
  if (song && !hasVoice()) showSign('saySong', { tap });
  else if (selfSinging() && part.who === 'app') showSign(part.do === 'hum' ? 'humIt' : 'singIt', { tap });
  const sound = selfSinging() ? { voice: false, tones: false } : song ? { voice: true, tones: false, flat: true } : part.do === 'hum' ? { voice: false, tones: true, humming: true } : singSound();
  playBeats({ line, tap, volume, ...sound }, done);
}

// wait is how long to leave before the first part (ms).
function playStep(wait = 0) {
  startSound();
  const parts = playList(levelNow(), progress.place).flatMap((p) => Array(p.times || 1).fill(p));
  const next = (i) => {
    if (i === parts.length) { if (parts[i - 1].do === 'turn') finish(); else stop(); return; }
    // No extra gap before a wait or the patient's turn, so waits last as long as they say.
    const after = parts[i + 1], gap = !after || ['wait', 'turn'].includes(after.do) ? 0 : GAP;
    playPart(parts[i], () => later(() => next(i + 1), gap));
  };
  later(() => next(0), wait);
}

// Help in steps that list firstSound: only the first syllable, then the patient's turn again.
function playFirstSound() {
  if (!stepNow()) return;
  const tap = true; // this help always comes with hand tapping, even in II.4
  startSound(); showSign('listen', { tap });
  playBeats({ line: tuneLine().slice(0, 1), voice: true, tones: singSound().tones, tap }, () => { finish(); showSign('turn', { tap }); });
}

// The main Play button: the current step in a session, or else just the tune.
function play(wait) {
  if (!current) return;
  if (stepNow()) playStep(wait); else playTune();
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
// A pack is a list of { text, flips, fade, splits, questions, wider, melody }. flips is empty if no note was flipped by hand.
// splits, questions and melody are missing on phrases saved before v1.1; build() fills them in.
// fade is 'full', 'half' or 'text'; a phrase without one is 'full'.
function loadPack(id) {
  if (id === 'mine' && who !== '1') return read(own(MINE_KEY)) || []; // each patient has their own saved phrases
  const plain = (list) => list.map((text) => ({ text, flips: [] }));
  return changedPacks()[id] || plain(id === 'mine' ? read(OLD_SAVED_KEY) || [] : STARTER[id]);
}
function storePack(id, list) {
  if (id === 'mine' && who !== '1' ? write(own(MINE_KEY), list) : write(PACK_KEY, { ...changedPacks(), [id]: list })) return true;
  $('saveMsg').textContent = txt('save_failed'); return false;
}

let editing = null; // the text of the phrase being edited, if any
let changing = null; // the id of the request being changed before it is approved, if any
function openPhrase(p) { $('phrase').value = p.text; build(p); go('phrases'); }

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
    open.onclick = () => { editing = changing = null; openPhrase(p); showResult(); };
    const edit = make('button', txt('edit'), 'secondary');
    edit.onclick = () => {
      openPhrase(p); editing = p.text; changing = null; $('phrase').focus();
      $('msg').textContent = txt('editing');
    };
    const del = make('button', txt('delete'), 'secondary');
    del.onclick = () => {
      if (storePack(id, loadPack(id).filter((_, k) => k !== i))) changeHome(id, p.text, null);
      renderSaved(); renderSteps();
    };
    const buttons = make('div', '', 'acts'); buttons.append(open, edit, del); // keep the three together
    li.append(buttons, homeTick(p)); ul.append(li);
  });
  $('restorePack').hidden = id === 'mine' || !changedPacks()[id];
  showPatientCard(); renderAsks();
}

// ---- the home practice list -----------------------------------------------------------
// The phrases ticked for this patient's home practice. The rules are in requests.js. The list
// keeps its own copy of each phrase, so changeHome must be called whenever a pack changes.
const HOME_KEY = 'remi.home.v1', HOME_DATE_KEY = 'remi.homeDate.v1', HOME_ON_KEY = 'remi.homeOn.v1';
function homeList() { return read(own(HOME_KEY)) || []; }
// Save the list and the day it changed, for the reminder on the setup card.
function storeHome(list) { return write(own(HOME_KEY), list) && write(own(HOME_DATE_KEY), dayKey(new Date())); }
// Has the therapist allowed home practice for this patient? Off until they tick it.
function homeOn() { return read(own(HOME_ON_KEY)) === true; }
$('homeOn').onchange = () => {
  $('homeMsg').textContent = write(own(HOME_ON_KEY), $('homeOn').checked) ? '' : txt('save_failed');
  // Phrases ticked before v1.4.3 have no date, so count the 7 days from now.
  if (homeOn() && homeList().length && !read(own(HOME_DATE_KEY))) write(own(HOME_DATE_KEY), dayKey(new Date()));
  showPatientCard();
};
// Only a reminder. It never blocks anything.
function showReminder() {
  $('homeOld').hidden = !(homeOn() && homeList().length && isTimeToChange(read(own(HOME_DATE_KEY)), dayKey(new Date())));
}

function homeTick(p) {
  const label = make('label', '', 'crit'), box = make('input'), msg = make('div', '', 'msg');
  box.type = 'checkbox'; box.checked = isTicked(homeList(), p.text); msg.setAttribute('role', 'status');
  box.onchange = () => {
    const r = box.checked ? tickPhrase(homeList(), p) : { ok: true, list: untickPhrase(homeList(), p.text) };
    const saved = r.ok && storeHome(r.list);
    if (!saved) box.checked = !box.checked;
    document.querySelectorAll('#saved .msg').forEach((m) => { m.textContent = ''; });
    msg.textContent = !r.ok ? txt('home_full') : saved ? '' : txt('save_failed');
    if (saved && box.checked) closeAsk(p.text); // ticking a phrase approves it
    showPatientCard();
  };
  label.append(box, make('span', txt('home_tick')));
  const row = make('div', '', 'home'); row.append(label, msg); return row;
}

// A phrase in a pack was edited (phrase is the new version) or deleted (phrase is null), so do the
// same to its copies. Every patient sees the starter packs, so for those look at every patient's
// list, but leave alone a patient who has the same words in their own saved phrases.
function changeHome(pack, oldText, phrase) {
  const now = who;
  patients.filter((p) => p.id === now || pack !== 'mine').forEach((p) => {
    who = p.id; // own() and loadPack() now mean this patient
    const list = homeList();
    if (who !== now && loadPack('mine').some((x) => x.text === oldText)) return;
    if (isTicked(list, oldText)) storeHome(phrase ? updatePhrase(list, oldText, phrase) : untickPhrase(list, oldText));
  });
  who = now;
}

// Home practice can be opened if a phrase is ticked or there is one on screen.
function showPatientCard() {
  $('patientCard').hidden = !current && !homeList().length;
  $('homeOn').checked = homeOn(); showReminder();
}

function savePhrase() {
  if (!current || $('phrase').value !== current.text) convert(); // the text changed since the last Convert
  if (!current) return;                                          // not a phrase we can use: convert() has said why
  if (changing !== null) { saveChanged(); return; }
  const id = $('pack').value, phrase = phraseOnScreen(), text = phrase.text;
  let list = loadPack(id);
  let at = editing === null ? -1 : list.findIndex((p) => p.text === editing);
  if (at < 0) at = list.findIndex((p) => p.text === text);
  const oldText = at >= 0 ? list[at].text : text;
  if (at >= 0) { list[at] = phrase; list = list.filter((p, k) => k === at || p.text !== text); } // replace, no duplicates
  else list.unshift(phrase);
  if (!storePack(id, list)) return;
  changeHome(id, oldText, phrase);
  if (id === 'mine') closeAsk(text); // the therapist has saved it for this patient, so it is approved
  editing = null; $('msg').textContent = '';
  $('saveMsg').textContent = txt('saved_in', { pack: packName(id) }); renderSaved(); renderSteps();
}

PACKS.forEach((id) => { const o = make('option'); o.value = id; o.dataset.t = 'pack_' + id; $('pack').append(o); $('set').append(o.cloneNode(true)); });
$('pack').onchange = () => { editing = changing = null; renderSaved(); };
$('restorePack').onclick = () => {
  const id = $('pack').value;
  if (!confirm(txt('restore_ask', { pack: packName(id) }))) return;
  const before = loadPack(id), packs = changedPacks(); delete packs[id];
  if (write(PACK_KEY, packs)) before.forEach((p) => changeHome(id, p.text, STARTER[id].includes(p.text) ? { text: p.text, flips: [] } : null));
  renderSaved();
};

// ---- phrases the patient asks for: the therapist's side --------------------------------
// Requests wait here, on this device, until the therapist decides. Until then a phrase is not
// practised anywhere. The rules are in requests.js.
const ASKS_KEY = 'remi.asks.v1';
function asks() { return read(own(ASKS_KEY)) || []; }
function storeAsks(list) { return write(own(ASKS_KEY), list); }
// Is this phrase waiting for approval, or put off until later?
function isAsked(text) { return hasText(asks().map((a) => a.text), text); }
// The therapist approved these words some other way, by saving or ticking them.
function closeAsk(text) {
  if (!isAsked(text)) return;
  storeAsks(asks().filter((a) => !hasText([a.text], text))); renderAsks();
}
// The phrase to approve. If a pack already has these words, use the notes set there.
function askedPhrase(a) { return PACKS.flatMap(loadPack).find((p) => hasText([p.text], a.text)) || { text: a.text, flips: [] }; }

function renderAsks() {
  const list = asks(), waiting = waitingAsks(list), later = list.filter((a) => a.status === 'later');
  $('asksOpen').hidden = !waiting.length; $('asksOpen').textContent = txt('asks_waiting', { n: waiting.length });
  $('askList').replaceChildren(...waiting.map(askRow));
  $('laterList').replaceChildren(...later.map(askRow));
  $('laterTitle').hidden = !later.length;
  $('askCard').hidden = !list.length && !$('askMsg').textContent;
}
function askRow(a) {
  const li = make('li'), text = make('span', a.text), acts = make('div', '', 'acts'); text.lang = 'hi';
  const p = askedPhrase(a), r = phraseToMelody(p.text, { splits: p.splits });
  const n = r.ok ? r.words.flatMap((w) => w.syllables).length : 0;
  const button = (key, fn, cls) => { const b = make('button', txt(key), cls); b.onclick = fn; acts.append(b); };
  button('ask_hear', () => hearTune(p), 'secondary');
  button('ask_approve', () => approve(a, p));
  button('ask_change', () => {
    openPhrase(p); editing = null; changing = a.id; $('pack').value = 'mine'; renderSaved(); showResult();
    $('msg').textContent = txt('ask_changing'); $('phrase').focus();
  }, 'secondary');
  if (a.status === 'waiting') button('ask_not_yet', () => { stop(); storeAsks(notYet(asks(), a.id)); $('askMsg').textContent = ''; renderAsks(); }, 'secondary');
  else button('delete', () => { stop(); storeAsks(removeAsk(asks(), a.id)); $('askMsg').textContent = ''; renderAsks(); }, 'secondary');
  li.append(text, make('small', txt('ask_info', { n, date: a.asked }), 'small'), acts);
  return li;
}
// Play the tune of a request without opening it, so the phrase on screen is left alone.
function hearTune(p) {
  const r = phraseToMelody(p.text, { ...settings(), splits: p.splits, melodyMode: p.melody });
  if (!r.ok) return;
  const all = r.words.flatMap((w) => w.syllables);
  if (p.flips.length === all.length) all.forEach((s, i) => { if (p.flips[i]) s.pitch = p.flips[i]; });
  startSound();
  playBeats({ line: buildTimeline(r.words, settings()), tap: false, ...singSound() }, stop);
}
// Save the phrase for this patient, tick it for home practice if there is room, and close the
// request. Gives back what to tell the therapist.
function approve(a, phrase) {
  stop();
  const mine = loadPack('mine').filter((p) => p.text !== phrase.text);
  if (!storePack('mine', [phrase, ...mine])) { $('askMsg').textContent = txt('save_failed'); return false; }
  changeHome('mine', phrase.text, phrase);
  const r = tickPhrase(homeList(), phrase);
  if (r.ok) storeHome(r.list);
  storeAsks(removeAsk(asks(), a.id)); closeAsk(phrase.text);
  $('askMsg').textContent = txt(r.ok ? 'ask_approved' : 'ask_approved_full', { phrase: phrase.text });
  renderSaved(); renderSteps(); return true;
}
// Save was pressed after Change: approve the phrase as it is now.
function saveChanged() {
  const a = asks().find((x) => x.id === changing);
  if (!a) { changing = null; savePhrase(); return; } // it was closed in the meantime: an ordinary save
  if (!approve(a, phraseOnScreen())) { $('saveMsg').textContent = txt('save_failed'); return; }
  changing = null; $('msg').textContent = ''; $('saveMsg').textContent = $('askMsg').textContent;
}
$('asksOpen').onclick = () => { stop(); $('askMsg').textContent = ''; renderAsks(); go('phrases'); };

// ---- patients on this device ---------------------------------------------------------
// One device can hold several patients. Each has a short code, never a name, and its own level,
// sessions, practice log and saved phrases. The first patient uses the same storage as before
// v1.3, so nothing is lost. All of it stays on this device.
const WHO_KEY = 'remi.who.v1', PATIENTS_KEY = 'remi.patients.v1';
let patients = read(PATIENTS_KEY) || [{ id: '1', code: 'P1' }];
let who = patients.some((p) => p.id === read(WHO_KEY)) ? read(WHO_KEY) : patients[0].id;
function own(key) { return who === '1' ? key : key + '.' + who; } // this patient's storage key

function renderPatients() {
  $('patientPick').replaceChildren(...patients.map((p) => { const o = make('option', p.code); o.value = p.id; return o; }));
  $('patientPick').value = who; $('patientDelete').hidden = patients.length < 2;
}
function switchPatient(id) {
  stop(); $('homeMsg').textContent = $('askMsg').textContent = ''; editing = changing = null; who = id; write(WHO_KEY, id); progress = loadProgress(); undoTo = null;
  prepareLevel(); renderPatients(); renderSaved(); renderSteps(); showToday();
}
$('patientPick').onchange = () => switchPatient($('patientPick').value);
$('patientAdd').onclick = () => {
  const code = (prompt(txt('patient_ask')) || '').trim().slice(0, 12);
  if (!code) return;
  if (patients.some((p) => p.code === code)) { $('stepMsg').textContent = txt('patient_same'); return; }
  const id = String(Math.max(...patients.map((p) => +p.id)) + 1);
  if (!write(PATIENTS_KEY, [...patients, { id, code }])) { $('stepMsg').textContent = txt('save_failed'); return; }
  patients = read(PATIENTS_KEY); $('stepMsg').textContent = ''; switchPatient(id);
};
$('patientDelete').onclick = () => {
  const p = patients.find((x) => x.id === who);
  if (!confirm(txt('patient_delete_ask', { code: p.code }))) return;
  [PROGRESS_KEY, SESSIONS_KEY, LOG_KEY, MINE_KEY, HOME_KEY, HOME_DATE_KEY, HOME_ON_KEY, ASKS_KEY].forEach((k) => localStorage.removeItem(own(k)));
  if (who === '1') { storePack('mine', []); localStorage.removeItem('remi.progress.v1'); }
  patients = patients.filter((x) => x.id !== who); write(PATIENTS_KEY, patients); switchPatient(patients[0].id);
};

// ---- steps, scoring and sessions --------------------------------------------------
// The steps live in steps.json and the rules in practice.js. The therapist decides whether each
// try was correct, and the points follow from that. The app never listens to anyone.
//
// Where this patient is up to, saved on this device after every tap:
//   level      'I' to 'IV'
//   place      the step inside that level (see practice.js)
//   running    is the session screen open?
//   queue      the phrases still to come in this session
//   total      how many phrases this session began with
//   phrase     the phrase in progress, as { text, flips, fade, splits, questions, wider, melody }, or null
//   session    the open session, as { date, level, points, possible, phrases, tries }, or null in Level I
//              tries is a list of { phrase, step, points, max, helped }, for the session note
//   countFrom  how many sessions were saved when this level began; earlier ones do not count
//   rule       the therapist's own { percent, sessionsInARow }, or null to use steps.json
//   pause      the therapist's own pause in seconds, or null to use steps.json
const PROGRESS_KEY = 'remi.progress.v2', SESSIONS_KEY = 'remi.sessions.v2', AUTO_KEY = 'remi.auto.v1', SELF_KEY = 'remi.self.v1';
const RECENT = 8; // the chapter: use a phrase in about every ninth session at most
let stepFile = null;
let undoTo = null; // progress as it was before the last score, so a wrong tap can be undone
function loadProgress() {
  return { level: null, place: null, running: false, queue: [], total: 0, phrase: null, session: null, countFrom: 0, rule: null, pause: null,
    ...(read(own(PROGRESS_KEY)) || (who === '1' ? fromV1() : {})) };
}
// v1.1 scored tries as right or wrong, so its sessions are left alone and never counted here.
// Only the level, the phrase and the therapist's numbers carry over.
function fromV1() {
  const { level, phrase, rule, pause } = read('remi.progress.v1') || {};
  return { level, phrase, rule, pause };
}
let progress = loadProgress();

function savedSessions() { return read(own(SESSIONS_KEY)) || []; }
function saveProgress() { if (!write(own(PROGRESS_KEY), progress)) $('stepMsg').textContent = txt('save_failed'); }
function levelNow() { return stepFile && stepFile.levels.find((l) => l.id === progress.level); }
function levelAfter() { return stepFile.levels[stepFile.levels.indexOf(levelNow()) + 1]; } // undefined after the last
function moveUpRule() { return progress.rule || stepFile.levelUp; }
function countedSessions() { return savedSessions().slice(progress.countFrom); }
function autoPlay() { return $('auto').checked; }

// Is a session open, with this phrase on screen?
function onPhrase() { return !!(progress.running && current && progress.phrase && current.text.trim() === progress.phrase.text); }
// The step to play, or null outside a session.
function stepNow() {
  const level = onPhrase() && levelNow();
  return level ? stepAt(level, progress.place) : null;
}
// Remember what the therapist changes about the phrase in progress.
function keepPhrase() { if (onPhrase()) { progress.phrase = phraseOnScreen(); saveProgress(); } }

function startLevel(id) {
  const level = stepFile.levels.find((l) => l.id === id);
  progress = { ...progress, level: id, place: firstPlace(level), phrase: null, countFrom: savedSessions().length };
}
// A new patient begins at Level I. A saved step that is no longer in steps.json begins its level again.
function prepareLevel() {
  if (!stepFile) return;
  if (!levelNow()) startLevel(stepFile.levels[0].id);
  if (!(progress.place && stepAt(levelNow(), progress.place))) progress.place = firstPlace(levelNow());
}

// The phrases for the next session: those not used lately come first, then the longest unused.
function phrasesInSet() {
  const set = $('set').value, list = set === 'all' ? PACKS.flatMap(loadPack) : loadPack(set);
  // Leave out phrases still waiting for approval, even if a starter pack has the same words.
  return list.filter((p, i) => list.findIndex((q) => q.text === p.text) === i && !isAsked(p.text));
}
function lastUsed(text) { return savedSessions().findLastIndex((s) => (s.phrases || []).includes(text)); }
function isRecent(text) { const at = lastUsed(text); return at >= 0 && at >= savedSessions().length - RECENT; }
function pickPhrases() {
  const list = phrasesInSet().map((p) => [lastUsed(p.text), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return list.slice(0, +$('count').value || list.length);
}

// first is a phrase to begin with ("Practise this now"). A phrase left unfinished then comes second,
// from the start of the level.
function startSession(first = null) {
  stop(); endReveal();
  const open = progress.phrase;
  if (first && !(open && open.text === first.text)) { progress.place = firstPlace(levelNow()); progress.phrase = first; }
  const list = pickPhrases().filter((p) => !(progress.phrase && p.text === progress.phrase.text));
  if (first) {
    if (open && open.text !== first.text) { const at = list.findIndex((p) => p.text === open.text); if (at >= 0) list.splice(at, 1); list.unshift(open); }
    list.length = Math.min(list.length, Math.max(0, +$('count').value - 1)); // the count includes the first phrase
  }
  if (!list.length && !progress.phrase) { $('stepMsg').textContent = txt('set_empty'); return; }
  const level = levelNow();
  progress.queue = list; progress.total = list.length + (progress.phrase ? 1 : 0); progress.running = true;
  progress.session = level.scored ? { date: dayKey(new Date()), level: level.id, points: 0, possible: 0, phrases: [], tries: [] } : null;
  undoTo = null; $('stepMsg').textContent = '';
  // A phrase left in the middle of a level last time goes on from the step it had reached.
  if (progress.phrase) { build(progress.phrase); openRun(); } else { openRun(); nextPhrase(false); }
  saveProgress();
}
function openRun() { $('runStage').append($('stage')); document.body.classList.add('running'); renderSteps(); }
function closeRun() { $('result').prepend($('stage')); document.body.classList.remove('running'); endPause(); }

// Bring up the next phrase. The first one waits for Play, so everyone can settle.
function nextPhrase(playIt) {
  endPause();
  const p = progress.queue.shift();
  if (!p) { renderSteps(); return; }
  progress.place = firstPlace(levelNow()); progress.phrase = null;
  build(p);
  if (!current) { nextPhrase(playIt); return; } // a phrase the engine cannot read: go on to the next
  progress.phrase = phraseOnScreen(); saveProgress(); renderSteps();
  if (playIt && autoPlay()) play();
}

// The pause between two phrases. Hold stops the countdown until Next is pressed.
let pauseTimer = null, pauseLeft = 0;
function startPause() {
  endPause();
  if (progress.queue.length && autoPlay()) {
    pauseLeft = pauseSeconds();
    pauseTimer = setInterval(() => { pauseLeft--; if (pauseLeft <= 0) nextPhrase(true); else renderPause(); }, 1000);
  }
  renderSteps();
}
function endPause() { clearInterval(pauseTimer); pauseTimer = null; }
function renderPause() {
  $('pauseText').textContent = pauseTimer ? txt('pause_count', { n: pauseLeft }) : txt('pause_hold');
}
$('hold').onclick = () => { endPause(); renderSteps(); };
$('nextPhrase').onclick = () => nextPhrase(true);

function remember() { undoTo = JSON.stringify(progress); }

// The therapist tapped a result: 'yes', 'cue' or 'no'. The rules in practice.js give the points.
function scoreTry(answer) {
  const session = progress.session, before = progress.place;
  if (!session || !onPhrase() || before.state === 'backup') return;
  remember(); stop();
  const text = progress.phrase.text, { result, place, points, possible } = score(levelNow(), before, answer);
  session.points += points; session.possible += possible;
  if (possible) (session.tries = session.tries || []).push({ phrase: text, step: before.stepId, points, max: possible });
  if (!session.phrases.includes(text)) session.phrases.push(text);
  progress.place = place;
  if (result === 'finished' || result === 'dropped') { progress.phrase = null; saveProgress(); startPause(); return; }
  saveProgress(); renderSteps();
  if (autoPlay()) play(LEAD_IN); // the next step, the backup or the wider question
}
$('undo').onclick = () => {
  if (!undoTo) return;
  stop(); endPause();
  progress = JSON.parse(undoTo); undoTo = null; const place = progress.place;
  build(progress.phrase); progress.place = place; saveProgress(); renderSteps();
};

function endSession() {
  const s = progress.session;
  if (s && progress.phrase && isUnfinished(progress.place) && !confirm(txt('session_unfinished_ask'))) return;
  // If saving fails, keep the session open so its points are not lost.
  if (s && s.possible && !write(own(SESSIONS_KEY), [...savedSessions(), s])) { alert(txt('save_failed')); return; }
  stop(); closeRun();
  // A step that was not finished does not count. The next session begins it again.
  if (progress.phrase) progress.place = firstTry(progress.place.stepId);
  progress.session = null; progress.running = false; progress.queue = []; undoTo = null; saveProgress();
  $('stepMsg').textContent = !s ? '' : s.possible ? txt('session_saved', { ...s, percent: percent(s) }) : txt('session_empty');
  go('practice'); renderSteps(); if (current) render();
  if (s && s.possible) openNote(s);
}

// Show the setup card, and the session screen if it is open. Nothing is changed here, so it is
// safe to call at any time.
function renderSteps() {
  if (!stepFile || !levelNow()) return;
  const level = levelNow(), show = (id, yes) => { $(id).hidden = !yes; };
  const { session, place, phrase, running } = progress, rule = moveUpRule(), last = !levelAfter();
  renderSessions(); $('pause').value = pauseSeconds(); $('level').value = level.id;
  show('silent', current && current.fade === 'text' && !running);
  if (current) { timeline = tuneLine(); $('words').querySelectorAll('.note').forEach((el, i) => { if (timeline[i]) el.textContent = timeline[i].note; }); }

  // Setup
  const parts = { n: sessionsInARow(countedSessions(), level.id, rule.percent), need: rule.sessionsInARow, percent: rule.percent };
  $('levelRun').textContent = level.scored ? txt('level_run', parts) + (last ? ' · ' + txt('level_last') : '') : txt('level_unscored');
  show('comfortable', !level.scored); // Level I: the therapist simply decides
  show('moveUpBox', level.scored && readyToMoveUp(countedSessions(), level.id, rule));
  $('moveUpText').textContent = txt(last ? 'levels_complete' : 'move_up_text', parts); show('moveUp', !last);
  const picked = pickPhrases(), again = picked.filter((p) => isRecent(p.text)).length;
  $('setInfo').textContent = !picked.length ? txt('set_empty') : again ? txt('set_recent', { n: again }) : '';
  $('sessionStart').textContent = phrase ? txt('session_resume', { phrase: phrase.text }) : txt('session_start');
  if (!running) return;

  // The session screen
  const active = onPhrase(), waiting = !active && progress.queue.length > 0;
  const number = progress.total - progress.queue.length;
  $('runTitle').textContent = txt('session_level', { level: level.id }) + ' · ' + txt('run_phrase', { a: Math.max(1, number), b: progress.total });
  $('sessionScore').textContent = session && session.possible ? txt('session_score', { ...session, percent: percent(session) }) : level.scored ? txt('session_none') : txt('level_unscored');
  $('undo').disabled = !undoTo;
  show('stepNow', active); show('runStage', active); show('runFoot', active);
  show('pauseBox', waiting); show('doneBox', !active && !waiting);
  if (waiting) {
    $('pauseNext').textContent = progress.queue[0].text; show('hold', pauseTimer); renderPause();
  }
  if (!active) return;

  const step = stepAt(level, place), list = playList(level, place), { state } = place;
  $('stepOf').textContent = txt('step_of', { a: level.steps.indexOf(step) + 1, b: level.steps.length });
  $('stepName').textContent = step.id + ' ' + step.name;
  $('stepWhat').textContent = state === 'backup' ? txt('backup_text', { step: step.id, backup: step.backup }) : state === 'bonus' ? txt('bonus_text') : step.what;
  show('songNote', list.some((p) => p.do === 'speechsong'));
  const asks = list.find((p) => p.text === 'fromPhrase' || p.text === 'wider');
  show('noQuestions', asks && !(asks.text === 'wider' ? current.wider : current.questions).length);
  show('retryNote', state === 'retry');
  show('firstSound', step.rule === 'cue'); show('nextTune', step.rule === 'none');
  show('tryAgain', state === 'backup'); $('tryAgain').textContent = txt('try_again', { step: step.id });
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
    const li = make('li'), b = make('button', '', 'secondary');
    b.append(make('span', s.date), make('span', txt('session_level', s)), make('span', txt('session_row', s)), make('b', percent(s) + '%'));
    b.onclick = () => openNote(s); li.append(b);
    return li;
  }));
  if (!all.length) $('sessionList').append(make('li', txt('sessions_none'), 'small'));
}

$('level').onchange = () => {
  const id = $('level').value;
  if ((progress.phrase || countedSessions().length) && !confirm(txt('level_change_ask'))) { $('level').value = progress.level; return; }
  startLevel(id); $('stepMsg').textContent = ''; saveProgress(); renderSteps();
};
// Only these two buttons move a patient up. It never happens by itself.
$('moveUp').onclick = $('comfortable').onclick = () => {
  stop(); startLevel(levelAfter().id); $('stepMsg').textContent = txt('moved_up'); saveProgress(); renderSteps();
};
$('nextTune').onclick = () => { stop(); progress.phrase = null; saveProgress(); startPause(); };
$('set').onchange = $('count').onchange = renderSteps;
$('auto').checked = read(AUTO_KEY) !== false;
$('auto').onchange = () => write(AUTO_KEY, autoPlay());
$('self').checked = read(SELF_KEY) === true;
$('self').onchange = () => write(SELF_KEY, $('self').checked);
$('sessionStart').onclick = () => startSession();
$('sessionEnd').onclick = $('doneEnd').onclick = endSession;
$('scoreYes').onclick = () => scoreTry('yes');
$('scoreCue').onclick = () => scoreTry('cue');
$('scoreNo').onclick = () => scoreTry('no');
$('tryAgain').onclick = () => {
  stop(); progress.place = tryAgain(progress.place); saveProgress(); renderSteps();
  if (autoPlay()) play(LEAD_IN);
};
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

// A small Bluetooth clicker or a keyboard can run the session, so a hand stays free.
//   Page Down or right arrow = correct (or go on)   Page Up or left arrow = not correct   space = Play or Stop
document.addEventListener('keydown', (e) => {
  if (!document.body.classList.contains('running') || document.querySelector('dialog[open]') || e.repeat) return;
  const press = (...ids) => { const id = ids.find((x) => $(x).offsetParent); if (id) $(id).click(); };
  if (e.key === 'PageDown' || e.key === 'ArrowRight') press('scoreYes', 'tryAgain', 'nextTune', 'nextPhrase', 'doneEnd');
  else if (e.key === 'PageUp' || e.key === 'ArrowLeft') press('scoreNo');
  else if (e.key === ' ') press('play');
  else return;
  e.preventDefault();
});

// One question on each line. They belong to the phrase, so Save keeps them with it.
// The first box is for steps III.3 and IV.4, the second for the wider question in IV.4.
['questions', 'wider'].forEach((id) => { $(id).oninput = () => {
  if (!current) return;
  current[id] = $(id).value.split('\n').map((q) => q.trim()).filter(Boolean);
  $('saveMsg').textContent = '';
}; });

// ---- the session note ----------------------------------------------------------------
// A one-page record for the therapist's own file. It leaves the device only if the therapist
// shares, copies or prints it. It has the patient's code, never a name.
let noteOf = null;
function noteText(s) {
  const level = stepFile.levels.find((l) => l.id === s.level), log = read(own(LOG_KEY)) || {};
  const lines = [txt('note_title'), '', `${txt('note_patient')}: ${patients.find((p) => p.id === who).code}`, `${txt('note_date')}: ${s.date}`,
    level.name, txt('session_row', s) + ` (${percent(s)}%)`, ''];
  s.phrases.forEach((text, i) => {
    lines.push(`${i + 1}. ${text}`);
    const tries = (s.tries || []).filter((t) => t.phrase === text);
    if (tries.length) lines.push('   ' + tries.map((t) => `${t.step}: ${t.points}/${t.max}`).join('   '));
  });
  let home = 0;
  for (let back = 0; back < 7; back++) { const d = new Date(); d.setDate(d.getDate() - back); home += attemptsOn(log, dayKey(d)); }
  return [...lines, '', txt('note_home', { n: home }), '', txt('note_end')].join('\n');
}
function openNote(s) {
  noteOf = s; $('noteText').textContent = noteText(s); $('noteMsg').textContent = '';
  if (!$('noteBox').open) $('noteBox').showModal();
}
$('noteShare').onclick = async () => {
  const text = noteText(noteOf);
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); $('noteMsg').textContent = txt('note_copied'); }
  } catch (e) { if (e.name !== 'AbortError') $('noteMsg').textContent = txt('note_failed'); }
};
$('notePrint').onclick = () => window.print();
$('noteClose').onclick = () => $('noteBox').close();

// ---- backup --------------------------------------------------------------------------
// Everything Remi has saved, in one file the therapist keeps. Nothing is sent anywhere.
const OURS = /^(remi|mitgen)\./;
$('backupSave').onclick = () => {
  const data = Object.fromEntries(Object.keys(localStorage).filter((k) => OURS.test(k)).map((k) => [k, localStorage.getItem(k)]));
  saveFile(`remi-backup-${dayKey(new Date())}.json`, JSON.stringify({ app: 'remi', saved: dayKey(new Date()), data }), 'application/json');
};
$('backupLoad').onchange = async () => {
  const file = $('backupLoad').files[0]; $('backupLoad').value = '';
  if (!file) return;
  let data;
  try {
    const f = JSON.parse(await file.text()); data = f.app === 'remi' && f.data;
    if (!data || !Object.entries(data).every(([k, v]) => { if (!OURS.test(k) || typeof v !== 'string') return false; JSON.parse(v); return true; })) throw 0;
  } catch { $('backupMsg').textContent = txt('backup_bad'); return; }
  if (!confirm(txt('backup_ask', { date: JSON.parse(await file.text()).saved }))) return;
  const before = Object.fromEntries(Object.keys(localStorage).filter((k) => OURS.test(k)).map((k) => [k, localStorage.getItem(k)]));
  const swap = (d) => { Object.keys(localStorage).filter((k) => OURS.test(k)).forEach((k) => localStorage.removeItem(k)); Object.entries(d).forEach(([k, v]) => localStorage.setItem(k, v)); };
  try { swap(data); } catch { swap(before); $('backupMsg').textContent = txt('save_failed'); return; }
  location.reload();
};

async function loadSteps() {
  try { stepFile = await (await fetch('steps.json')).json(); } catch { $('stepFail').hidden = false; return; }
  $('level').replaceChildren(...stepFile.levels.map((l) => { const o = make('option', l.name); o.value = l.id; return o; }));
  prepareLevel(); renderPatients();
  if (progress.running && !inPatientView()) { // carry on with an open session after a reload
    const { place, phrase } = progress;
    if (phrase) { build(phrase); progress.place = place; }
    openRun();
  }
  renderSteps();
}

// ---- therapist and patient views -------------------------------------------------
// Everything here stays on this device. The PIN is not security: anyone who clears the
// browser's data can remove it. It only stops a patient changing things by accident.
const PIN_KEY = 'mitgen.pin.v0', VIEW_KEY = 'mitgen.patient.v0', WORDS_KEY = 'remi.showWords.v1';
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

function showPatient() { applyWords(); showWordsToggle(); go('phrases'); document.body.classList.add('patient'); showToday(); }
// Which phrase of the home practice list is on screen? null if nothing is ticked: then the patient
// view shows the one phrase the therapist had open.
let homeAt = null;
function openPatient() {
  stop(); editing = changing = null;
  if (homeList().length) openHome(0); else { homeAt = null; rememberView(); }
  showPatient();
}
// Remember the phrase, flipped notes, settings and place in the list, so a reload stays in the patient view.
function rememberView() {
  write(VIEW_KEY, { ...phraseOnScreen(), settings: settings(), mode: $('mode').value, at: homeAt });
  showArrows();
}
function openHome(at) {
  const p = homeList()[at];
  homeAt = at; $('phrase').value = p.text; build(p); rememberView();
}
// One phrase needs no arrows, so the screen stays as simple as it can be.
function showArrows() {
  const several = homeAt !== null && homeList().length > 1;
  $('homeBack').hidden = $('homeNext').hidden = !several;
  document.body.classList.toggle('several', several);
}
// Back and Next: bring up another ticked phrase and play its tune once.
function moveHome(by) { openHome(movePlace(homeAt, by, homeList().length)); playTune(); }
$('homeBack').onclick = () => moveHome(-1);
$('homeNext').onclick = () => moveHome(1);

$('toPatient').onclick = () => {
  const ready = current || homeList().length;
  $('homeMsg').textContent = !homeOn() ? txt('home_first') : ready ? '' : txt('need_phrase');
  if (!homeOn() || !ready) return;
  // With nothing ticked, the phrase on screen would open. Not if it is still waiting for approval.
  if (!homeList().length && (changing !== null || isAsked(current.text))) { $('homeMsg').textContent = txt('ask_first'); return; }
  if (pin) openPatient(); else setPin(openPatient);
};
$('showWords').checked = read(WORDS_KEY) === true; // off: the chapter says not to add written words
function applyWords() { document.body.classList.toggle('noWords', !$('showWords').checked); }
$('showWords').onchange = () => { write(WORDS_KEY, $('showWords').checked); applyWords(); };
applyWords();
// Words for family: shows the syllables for whoever is helping. It goes back to the therapist's
// choice each time home practice opens, because the chapter says written words distract the patient.
function showWordsToggle() { $('wordsToggle').setAttribute('aria-pressed', !document.body.classList.contains('noWords')); }
$('wordsToggle').onclick = () => { document.body.classList.toggle('noWords'); showWordsToggle(); };
$('changePin').onclick = () => setPin(() => { $('viewMsg').textContent = txt('pin_saved'); });
$('toTherapist').onclick = () => askPin(txt('pin_title'), (typed) => {
  if (typed !== pin) return txt('pin_wrong');
  stop(); write(VIEW_KEY, null); document.body.classList.remove('patient', 'several'); applyWords();
  renderSaved(); renderSteps(); return ''; // new requests may be waiting
});

// ---- phrases the patient asks for: the patient's side ------------------------------------
// A full screen over home practice. Phrases here are spoken, never sung, because their tune is not
// approved yet. Nothing is sent anywhere: the request waits on this device for the therapist.
let askPack = null, askAt = 0; // the starter pack and the phrase being listened to
function showAsk(part) { // part is askStart, askType, askTopics, askHear or askDone
  stop(); document.body.classList.add('asking');
  document.querySelectorAll('#ask .part').forEach((el) => { el.hidden = el.id !== part; });
  $('ask').scrollTop = 0;
}
function closeAskScreen() { stop(); document.body.classList.remove('asking'); scrollTo(0, 0); }
$('askOpen').onclick = () => { $('askError').textContent = ''; showAsk('askStart'); };
$('askBack').onclick = $('askFinish').onclick = closeAskScreen;
$('askTypeOpen').onclick = () => { showAsk('askType'); $('askText').focus(); };
$('askTopicsOpen').onclick = $('askTopicChange').onclick = () => {
  // Leave out a topic if the therapist has deleted all its phrases.
  document.querySelectorAll('#askTopics button').forEach((b) => { b.hidden = !loadPack(b.dataset.pack).length; });
  showAsk('askTopics');
};

// Save a request and show one calm screen, whatever happened.
function sendAsk(text) {
  const approved = [...loadPack('mine'), ...homeList(), current, progress.phrase].filter(Boolean).map((p) => p.text);
  const r = addAsk(asks(), text, dayKey(new Date()), approved);
  const result = r.result === 'added' && !storeAsks(r.list) ? 'failed' : r.result;
  document.querySelectorAll('#askDone p').forEach((el) => { el.hidden = el.dataset.result !== result; });
  if (result === 'added' || result === 'known') $('askText').value = '';
  showAsk('askDone');
}
$('askSend').onclick = () => {
  const r = phraseToMelody($('askText').value);
  if (!r.ok) { $('askError').textContent = `${ERROR_MESSAGES[r.error].hi} · ${ERROR_MESSAGES[r.error].en}`; return; }
  $('askError').textContent = ''; sendAsk($('askText').value);
};
$('askText').oninput = () => { $('askError').textContent = ''; };

function hearAsk() {
  const text = loadPack(askPack)[askAt].text;
  // Without a Hindi voice, show the words so someone in the family can read them out.
  $('askWords').textContent = hindiVoice ? '' : text; $('askHearAgain').hidden = !hindiVoice;
  stop(); if (hindiVoice) { startSound(); saySentence(text, stop); }
}
function moveAsk(by) { askAt = movePlace(askAt, by, loadPack(askPack).length); hearAsk(); }
document.querySelectorAll('#askTopics button').forEach((b) => { b.onclick = () => {
  askPack = b.dataset.pack; askAt = 0; showAsk('askHear'); hearAsk();
}; });
$('askHearAgain').onclick = hearAsk;
$('askPrev').onclick = () => moveAsk(-1);
$('askNext').onclick = () => moveAsk(1);
$('askThis').onclick = () => sendAsk(loadPack(askPack)[askAt].text);

// After a reload, go back to the patient view if that is where we were.
function restoreView() {
  const v = read(VIEW_KEY);
  if (!v || !pin) return;
  $('speed').value = v.settings.syllablesPerSecond; $('low').value = v.settings.lowHz;
  $('interval').value = v.settings.intervalSemitones; $('tie').value = v.settings.tieRule;
  $('fw').checked = v.settings.functionWordsLow; $('mode').value = v.mode;
  if (!$('mode').value) $('mode').value = 'both'; // a sound option that no longer exists
  updateLabels();
  // Views saved before v1.4 have no place in a list, only a phrase.
  const at = Number.isInteger(v.at) ? homeList().findIndex((p) => p.text === v.text) : -1;
  if (at >= 0) openHome(at); else { homeAt = null; $('phrase').value = v.text; build(v); showArrows(); }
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
  const log = read(own(LOG_KEY)) || {}, n = attemptsOn(log, dayKey(new Date()));
  $('today').replaceChildren(
    make('span', `आज: ${n} (लक्ष्य: ${TARGET.min} से ${TARGET.max})`),
    make('span', `Today: ${n} (target: ${TARGET.min} to ${TARGET.max})`),
  );
  $('logToday').textContent = txt('log_today', { n, ...TARGET });
  $('logTarget').textContent = txt('log_target', TARGET);
  drawLog(log); showReminder();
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
  saveFile(`${name}-${dayKey(new Date())}.csv`, '\uFEFF' + [header, ...rows].join('\r\n') + '\r\n', 'text/csv');
}
function saveFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = make('a'); a.href = url; a.download = name;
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
  const log = read(own(LOG_KEY)) || {}, cell = (v) => '"' + String(v).replace(/"/g, '""') + '"';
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
  const log = read(own(LOG_KEY)) || {}, key = dayKey(new Date()), day = log[key] || (log[key] = {});
  const step = progress.place ? progress.place.stepId : 'none'; // the step reached so far; home practice never counts towards a session
  day[step] = (day[step] || 0) + 1;
  if (write(own(LOG_KEY), log)) showToday(); else $('today').textContent = txt('save_failed');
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
document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => { stop(); $('askMsg').textContent = ''; renderAsks(); go(b.dataset.go); }; });

['मुझे पानी चाहिए', 'नमस्ते', 'मुझे बैठना है'].forEach((text) => {
  const b = make('button', text);
  b.onclick = () => { editing = changing = null; $('phrase').value = text; convert(); showResult(); reveal(); };
  $('examples').append(b);
});

// ---- demo screen, for filming --------------------------------------------------------
// Shows only the syllables, the notes and Play, for the phrase on screen. Close it with the x or the Esc key.
function inDemo() { return document.body.classList.contains('demo'); }
function openDemo() {
  if (!current) { editing = null; $('phrase').value = 'मुझे पानी चाहिए'; build({ text: 'मुझे पानी चाहिए' }); }
  go('phrases');
  document.body.classList.add('demo'); reveal();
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
  $('msg').textContent = $('saveMsg').textContent = $('viewMsg').textContent = $('logMsg').textContent = $('sessionMsg').textContent = $('homeMsg').textContent = $('askMsg').textContent = $('stepMsg').textContent = $('splitMsg').textContent = '';
  if ($('noteBox').open) $('noteBox').close();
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

$('convert').onclick = () => { convert(); showResult(); reveal(); };
$('demo').onclick = openDemo;
$('practiseNow').onclick = () => {
  if (!current || $('phrase').value !== current.text) convert(); // the text changed since the last Convert
  if (!current || !levelNow()) return;
  if (isAsked(current.text.trim())) { $('saveMsg').textContent = txt('approve_first'); return; } // nothing is practised before approval
  const phrase = phraseOnScreen(); go('practice'); startSession(phrase);
};
$('play').onclick = () => { if (playing) stop(); else play(); };
$('firstSound').onclick = playFirstSound;
$('fade').onchange = () => { if (!current) return; stop(); current.fade = $('fade').value; $('saveMsg').textContent = ''; render(); };
$('melody').onchange = () => { if (current) build({ ...phraseOnScreen(), melody: $('melody').value }); };
$('save').onclick = savePhrase;
$('splitWord').onchange = showSplit;
$('splitUse').onclick = useSplit;
['speed', 'low', 'interval', 'tie', 'fw'].forEach((id) => $(id).addEventListener('input', () => {
  updateLabels(); if (current) build(phraseOnScreen()); // keep what the therapist set for this phrase
}));
updateLabels(); showLanguage(); showExample(); go('practice'); restoreView(); loadSteps();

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
