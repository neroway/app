/**
 * Password strength hint for the seed vault. A rough guess from length and character classes, lowered for
 * repeats, runs and common words; the keystore enforces only the minimum length.
 */
import { MIN_PASSWORD } from "../engine/protocol.ts";

export { MIN_PASSWORD };

export interface Strength {
  level: 0 | 1 | 2 | 3;
  label: "Too short" | "Weak" | "Fair" | "Strong";
  hint: string;
  bits: number;
}

const COMMON = ["password", "passw0rd", "qwerty", "123456", "letmein", "welcome", "admin", "monero", "neroway", "iloveyou", "abc123", "dragon", "sunshine"];

/** Estimated bits of a password: pool size per character, less what repeats, runs and common words give away. */
export function estimateBits(pw: string): number {
  if (!pw) return 0;
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) pool += 33;
  let effective = 0;
  const lower = pw.toLowerCase();
  for (let i = 0; i < pw.length; i++) {
    const c = lower.charCodeAt(i);
    const p = lower.charCodeAt(i - 1);
    const pp = lower.charCodeAt(i - 2);
    const repeat = i > 0 && c === p;
    const run = i > 1 && c - p === p - pp && Math.abs(c - p) === 1;
    effective += repeat || run ? 0.25 : 1;
  }
  for (const w of COMMON) if (lower.includes(w)) effective -= w.length - 1;
  return Math.max(0, Math.round(Math.max(1, effective) * Math.log2(Math.max(pool, 2))));
}

export function passwordStrength(pw: string): Strength {
  const bits = estimateBits(pw);
  if (pw.length < MIN_PASSWORD) return { level: 0, label: "Too short", hint: `Use at least ${MIN_PASSWORD} characters.`, bits };
  if (bits < 60) return { level: 1, label: "Weak", hint: "Add more words, or mix in digits and symbols.", bits };
  if (bits < 80) return { level: 2, label: "Fair", hint: "A few more characters make it strong.", bits };
  return { level: 3, label: "Strong", hint: "Good. Keep it somewhere safe beside your 24 words.", bits };
}
