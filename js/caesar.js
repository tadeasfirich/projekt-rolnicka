// Caesarova šifra. Jen písmena A–Z bez diakritiky; šifruje se posunem dopředu, luští posunem zpět.

export const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// „Třešni“ → „TRESNI“
export function clean(text) {
  return String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}

export function shiftLetter(ch, k) {
  const i = ALPHA.indexOf(ch);
  if (i < 0) return ch;
  return ALPHA[(((i + k) % 26) + 26) % 26];
}

export function encrypt(text, shift) {
  return [...clean(text)].map((c) => shiftLetter(c, Number(shift))).join('');
}

export function decrypt(text, shift) {
  return encrypt(text, -Number(shift));
}

// Porovnání vět: bez diakritiky, velikosti písmen, interpunkce a mezer navíc.
export function normSentence(text) {
  return clean(text).replace(/[^A-Z0-9]+/g, ' ').trim();
}
export function sameSentence(a, b) {
  return normSentence(a) === normSentence(b);
}
