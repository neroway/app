import { ProxyError } from "./types.ts";

/**
 * Decimal text, plain or with an exponent as JSON numbers print ("6.058182e-7"), to integer smallest units, rounded
 * down. Throws on anything else.
 */
export function toUnits(v: string | number, decimals: number): bigint {
  const s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v.trim();
  const m = /^(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(s);
  if (!m) throw new ProxyError(502, "provider_format", "The exchange answered in an unexpected format.");
  const digits = m[1] + (m[2] ?? "");
  const shift = decimals - (m[2]?.length ?? 0) + Number(m[3] ?? 0);
  const n = BigInt(digits);
  return shift >= 0 ? n * 10n ** BigInt(shift) : n / 10n ** BigInt(-shift);
}

/** Integer smallest units to plain decimal text, trailing zeros trimmed ("0.001", "12"). */
export function fromUnits(v: bigint, decimals: number): string {
  if (v < 0n) throw new ProxyError(400, "bad_amount", "The amount must be above zero.");
  const s = v.toString().padStart(decimals + 1, "0");
  const int = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "");
  return frac ? `${int}.${frac}` : int;
}

/** Significant digits of an integer amount (trailing zeros do not count). */
export function significantDigits(v: bigint): number {
  return v === 0n ? 0 : v.toString().replace(/0+$/, "").length;
}

/**
 * ChangeNOW and Exolix carry amounts as JSON numbers (IEEE doubles), which keep 15 significant digits exactly. A longer
 * amount would read back different on host B than the browser asked for, and APP-5 would stop the route after the
 * order exists, so the proxy refuses it before the order is opened.
 */
export const FLOAT_DIGITS = 15;

export function checkFloatSafe(amount: bigint): void {
  if (significantDigits(amount) > FLOAT_DIGITS)
    throw new ProxyError(400, "too_precise", `The amount has more than ${FLOAT_DIGITS} significant digits; round it down and try again.`);
}
