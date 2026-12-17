// Minimal browser stand-in for node:assert, covering what monero-ts 0.11.23 calls:
// assert(value, msg), assert.equal(a, b, msg), assert.deepEqual(a, b, msg).
class AssertionError extends Error { constructor(m) { super(m || "Assertion failed"); this.name = "AssertionError"; } }
function assert(value, message) { if (!value) throw message instanceof Error ? message : new AssertionError(message); }
function deepEq(a, b) {
  if (a == b) return true; // node's legacy deepEqual uses == for primitives
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEq(a[k], b[k]));
}
assert.ok = assert;
assert.equal = (a, b, m) => { if (a != b) throw m instanceof Error ? m : new AssertionError(m || `${a} == ${b}`); };
assert.notEqual = (a, b, m) => { if (a == b) throw m instanceof Error ? m : new AssertionError(m || `${a} != ${b}`); };
assert.strictEqual = (a, b, m) => { if (a !== b) throw m instanceof Error ? m : new AssertionError(m || `${a} === ${b}`); };
assert.deepEqual = (a, b, m) => { if (!deepEq(a, b)) throw m instanceof Error ? m : new AssertionError(m || "deepEqual failed"); };
assert.fail = (m) => { throw new AssertionError(m); };
assert.AssertionError = AssertionError;
export default assert;
