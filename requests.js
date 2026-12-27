// The rules for the home practice list and for phrases a patient asks for. Pure functions: no screen, no sound, no saving.
// Test them with: node test-requests.mjs
//
// Both are our own design, not part of MIT. The therapist ticks the phrases, and the patient
// can move between them. A list holds whole phrases, in the same shape as a pack (see app.js).
// Two phrases with the same text count as the same phrase.

export const HOME_LIMIT = 5; // our own guess, to be checked with a speech therapist

export function isTicked(list, text) { return list.some((p) => p.text === text); }

// Add a phrase at the end. Gives back { ok, list }. ok is false, and the list unchanged, if it is full.
export function tickPhrase(list, phrase) {
  if (isTicked(list, phrase.text)) return { ok: true, list };
  if (list.length >= HOME_LIMIT) return { ok: false, list };
  return { ok: true, list: [...list, phrase] };
}
export function untickPhrase(list, text) { return list.filter((p) => p.text !== text); }

// A phrase was edited and saved: put the new version in the same place. oldText is what it said
// before. If the new wording was already on the list, keep only one of them.
export function updatePhrase(list, oldText, phrase) {
  const at = list.findIndex((p) => p.text === oldText);
  if (at < 0) return list;
  return list.map((p, i) => (i === at ? phrase : p)).filter((p, i) => i === at || p.text !== phrase.text);
}

// The next place in the list. by is 1 for Next and -1 for Back. The list wraps round.
export function movePlace(at, by, length) { return (at + by + length) % length; }

// Is it time to remind the therapist to change the home phrases? Dates look like '2026-12-28'.
// The chapter wants long, varied phrase lists but gives no number, so 7 days is OUR GUESS.
export const HOME_DAYS = 7;
export function isTimeToChange(changed, today) {
  return !!changed && (Date.parse(today) - Date.parse(changed)) / 86400000 >= HOME_DAYS;
}

// ---- phrases a patient asks for ----
// A request is { id, text, asked, status }. asked is a date. status is 'waiting', or 'later' after
// the therapist taps Not yet. Approved and deleted requests are removed from the list.
export const ASK_LIMIT = 10; // how many can wait at once: our own guess

// The same words typed a little differently (spaces, a full stop) are the same phrase.
export function tidyText(text) {
  return text.normalize('NFC').replace(/[\u0964\u0965.,;:!?\u200B-\u200D\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim();
}
export function hasText(texts, text) { return texts.some((t) => tidyText(t) === tidyText(text)); }

// Add a request. approved is the text of every phrase the therapist has already approved.
// Gives back { result, list }. result is 'added', 'known' (approved or asked for already) or 'full'.
export function addAsk(list, text, asked, approved) {
  if (hasText([...approved, ...list.map((a) => a.text)], text)) return { result: 'known', list };
  if (waitingAsks(list).length >= ASK_LIMIT) return { result: 'full', list };
  const id = Math.max(0, ...list.map((a) => a.id)) + 1;
  return { result: 'added', list: [...list, { id, text: tidyText(text), asked, status: 'waiting' }] };
}
export function waitingAsks(list) { return list.filter((a) => a.status === 'waiting'); }
export function notYet(list, id) { return list.map((a) => (a.id === id ? { ...a, status: 'later' } : a)); }
export function removeAsk(list, id) { return list.filter((a) => a.id !== id); }
