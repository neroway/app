// the runner's polling never re-arms the keystore's auto-lock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KEYSTORE_ACTIVITY } from "./protocol.ts";

test("M2 status polls, public values and key hand-overs do not count as activity", () => {
  for (const cmd of ["status", "publicRoute", "openWallet", "closeWallet", "openRecords", "sealRecords", "checkSeed", "lock", "forget"]) assert.ok(!KEYSTORE_ACTIVITY.includes(cmd as never), cmd);
  for (const cmd of ["unlock", "signOrders", "signHopTx", "keepOpen"]) assert.ok(KEYSTORE_ACTIVITY.includes(cmd as never), cmd);
});
