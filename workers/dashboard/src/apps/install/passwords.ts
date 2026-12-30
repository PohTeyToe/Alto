// The password of a release key's file (release-key.ts). The file is all somebody needs to go on guessing, for years,
// and the key in it can't be replaced: so Alto suggests one nobody guesses, and refuses of the person's own what guessing
// starts with. That is a rough look, not a promise: what it takes may still be weak.
import { COMMON, LEAKED, WORDS } from "./password-words";

const MIN_LENGTH = 12;
/** Six of 1,296 words: 62 bits, at a million rounds of PBKDF2 a guess. */
const SUGGESTED = 6;

/** Six random words. Each is as likely as any: a number past the last whole round of the list is drawn again. */
export function suggestPassword(): string {
  const limit = 2 ** 32 - (2 ** 32 % WORDS.length);
  const words: string[] = [];
  while (words.length < SUGGESTED) {
    const [n] = crypto.getRandomValues(new Uint32Array(1)) as unknown as [number];
    if (n < limit) words.push(WORDS[n % WORDS.length]!);
  }
  return words.join("-");
}

const KNOWN = new Set([...COMMON, ...WORDS]);
const LONGEST = Math.max(...[...KNOWN].map((w) => w.length));
/** What fingers run along. */
const RUNS = ["abcdefghijklmnopqrstuvwxyz", "01234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm", "qwertzuiop", "azertyuiop", "1qaz2wsx3edc4rfv5tgb6yhn7ujm", "1q2w3e4r5t6y7u8i9o0p", "q1w2e3r4t5y6u7i8o9p0"].flatMap((r) => [r, [...r].reverse().join("")]);
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };

/** Roughly how many guesses, as bits: a known word, a run or a repeat is one thing to guess, however long it is. */
function bits(password: string): number {
  const text = password.normalize("NFKC").toLowerCase();
  const plain = [...text].map((c) => LEET[c] ?? c).join("");
  let sum = 0;
  const units = new Map<string, number>();
  for (let i = 0; i < text.length; ) {
    let length = 0;
    let worth = 0;
    for (let n = Math.min(LONGEST, text.length - i); n >= 4 && !length; n--) if (KNOWN.has(text.slice(i, i + n)) || (plain.length === text.length && KNOWN.has(plain.slice(i, i + n)))) [length, worth] = [n, 10];
    if (!length) {
      let n = 1;
      while (i + n < text.length && RUNS.some((r) => r.includes(text.slice(i, i + n + 1)))) n++;
      if (n >= 3) [length, worth] = [n, 6];
    }
    if (!length) {
      const c = text[i]!;
      [length, worth] = [1, /[0-9]/.test(c) ? 3.3 : /[a-z]/.test(c) ? 4.7 : 6];
    }
    // Said before, it adds next to nothing; a single letter, said twice before.
    const unit = text.slice(i, i + length);
    const before = units.get(unit) ?? 0;
    sum += before >= (length > 1 ? 1 : 2) ? 1 : worth;
    units.set(unit, before + 1);
    i += length;
  }
  return sum;
}

/** Why a password isn't taken, or undefined. */
export function refusePassword(password: string): string | undefined {
  if ([...password].length < MIN_LENGTH) return `Use at least ${MIN_LENGTH} characters.`;
  // One word of any language with a number after it is guessed from a dictionary, which this isn't.
  return bits(password) < 40 || LEAKED.includes(password.normalize("NFKC").toLowerCase()) || /^\p{L}{1,15}[^\p{L}]{0,4}$/u.test(password) ? "That password is easy to guess. Use a longer one, or the one Alto suggests." : undefined;
}
