// a 12 character floor in the keystore and the page, and a strength hint.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MIN_PASSWORD, passwordStrength } from "./password.ts";
import { MIN_PASSWORD as KEYSTORE_MIN } from "../engine/protocol.ts";

test("M5 the page and the keystore share one 12 character floor", () => {
  assert.equal(MIN_PASSWORD, 12);
  assert.equal(KEYSTORE_MIN, 12);
  assert.equal(passwordStrength("elevenchars").level, 0);
});

test("M5 the hint ranks common and patterned passwords low, long mixed ones high", () => {
  assert.equal(passwordStrength("password1234").label, "Weak");
  assert.equal(passwordStrength("aaaaaaaaaaaaaaaa").label, "Weak");
  assert.equal(passwordStrength("abcdefghijklmnop").label, "Weak");
  assert.equal(passwordStrength("correct horse battery staple").label, "Strong");
  assert.equal(passwordStrength("T7#qL9!vX2@mR4$z").label, "Strong");
  assert.ok(["Fair", "Strong"].includes(passwordStrength("Blue-Kettle-1987").label));
});
