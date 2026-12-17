import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFloatSafe, fromUnits, significantDigits, toUnits } from "../src/units.ts";

test("toUnits reads plain decimals, JSON numbers and exponents, rounding down", () => {
  assert.equal(toUnits("0.001", 18), 10n ** 15n);
  assert.equal(toUnits(0.001, 18), 10n ** 15n);
  assert.equal(toUnits(6.058182e-7, 12), 605_818n);
  assert.equal(toUnits("1e-7", 18), 10n ** 11n);
  assert.equal(toUnits("0.4145245", 12), 414_524_500_000n);
  assert.equal(toUnits("12", 12), 12n * 10n ** 12n);
  assert.equal(toUnits("0.1234567890123456789", 18), 123_456_789_012_345_678n, "below one wei is dropped");
  assert.throws(() => toUnits("-1", 18));
  assert.throws(() => toUnits("abc", 18));
  assert.throws(() => toUnits(Number.NaN, 18));
});

test("fromUnits prints plain decimals without trailing zeros", () => {
  assert.equal(fromUnits(10n ** 15n, 18), "0.001");
  assert.equal(fromUnits(10n ** 18n, 18), "1");
  assert.equal(fromUnits(1n, 18), "0.000000000000000001");
  assert.equal(fromUnits(414_524_500_000n, 12), "0.4145245");
});

test("an amount with 15 significant digits survives a JSON number round trip, 16 may not", () => {
  const ok = 123_456_789_012_345n * 10n ** 4n; // 15 digits, 0.0123456789012345 ETH... as wei
  checkFloatSafe(ok);
  assert.equal(toUnits(JSON.parse(JSON.stringify(Number(fromUnits(ok, 18)))), 18), ok);
  assert.equal(significantDigits(12_345_678_912_345_678n), 17);
  assert.throws(() => checkFloatSafe(12_345_678_912_345_678n), /significant digits/);
  // the live ChangeNOW echo of 0.012345678912345678 was 0.012345678912345679 (2026-12-14)
  assert.notEqual(toUnits(0.012345678912345678, 18), 12_345_678_912_345_678n);
});
