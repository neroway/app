/**
 * Two proxy processes (host A and host B, `src/node.ts`) against the provider mock, driven by the browser's own APP-5
 * client (`web/src/lib/app/exchange.ts`):
 * - APP-5: an order opened on A and read on B passes; a create answer with another deposit address stops the route.
 * - APP-3: after quotes, creates, status reads and an upstream failure, the processes' whole output holds no payout,
 *   refund, amount, order id, deposit address or client address, and they wrote no file.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evm, mockEnv, startMock, xmrAddress, type MockState } from "./mock-upstream.ts";

const SRC = new URL("../src/", import.meta.url).pathname;
const EXCHANGE = new URL("../../web/src/lib/app/exchange.ts", import.meta.url).pathname;
const CLIENT_IP = "203.0.113.77";

let mock: { url: string; state: MockState; close: () => Promise<void> };
let cwd = "";
const procs: ChildProcess[] = [];
let output = "";
let ports = { a: 0, b: 0 };
let ex: any;

async function startHost(role: "a" | "b", port: number) {
  const p = spawn(process.execPath, [join(SRC, "node.ts")], {
    cwd,
    env: { PATH: process.env.PATH, ...mockEnv(mock.url, { PROXY_ROLE: role, PORT: String(port), PROXY_CLIENT_IP_HEADER: "x-forwarded-for" }) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  procs.push(p);
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`host ${role} did not start: ${output}`)), 15_000);
    const on = (d: Buffer) => {
      output += d.toString();
      if (output.includes(`"service":"neroway-proxy-${role}","msg":"listening"`)) {
        clearTimeout(t);
        resolve();
      }
    };
    p.stdout!.on("data", on);
    p.stderr!.on("data", on);
  });
}

before(async () => {
  mock = await startMock();
  cwd = mkdtempSync(join(tmpdir(), "neroway-proxy-app3-"));
  const base = 39_000 + Math.floor(Math.random() * 2000);
  ports = { a: base, b: base + 1 };
  await startHost("a", ports.a);
  await startHost("b", ports.b);
  ex = await import(EXCHANGE);
});

after(async () => {
  for (const p of procs) p.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 300));
  rmSync(cwd, { recursive: true, force: true });
  await mock.close();
});

const cfg = () => ({ exchange: { a: `http://127.0.0.1:${ports.a}`, b: `http://127.0.0.1:${ports.b}` } });
const seen: string[] = [];
const remember = (...v: string[]) => seen.push(...v);

test("APP-5: leg A on ChangeNOW, opened on host A, read on host B with the browser's checks", async () => {
  const req = { provider: "changenow", from: "eth@4663", to: "xmr", amount: "1234567890000000", payout: xmrAddress(), refund: evm(), markupBps: 50 };
  const a = await ex.createOnA(cfg(), req);
  const v = await ex.verifyOnB(cfg(), req, a);
  assert.equal(v.depositAddress, a.depositAddress);
  const s = await ex.status(cfg(), v);
  assert.equal(s.status, "waiting");
  remember(req.payout, req.refund, req.amount, a.orderId, a.depositAddress, a.orderId.slice(3));
});

test("APP-5: a create answer naming another deposit address stops the route at host B", async () => {
  const req = { provider: "changenow", from: "eth@4663", to: "xmr", amount: "2000000000000000", payout: xmrAddress(), refund: evm(), markupBps: 50 };
  mock.state.lieNextCreate = true;
  const a = await ex.createOnA(cfg(), req);
  await assert.rejects(ex.verifyOnB(cfg(), req, a), (e: any) => e.name === "ExchangeMismatch" && e.fields.includes("hosts depositAddress"));
  remember(req.payout, req.refund, a.orderId, a.depositAddress);
});

test("APP-5: the 1Click hop and an Exolix leg B pass both hosts the same way", async () => {
  const hop = { provider: "oneclick", from: "eth@4663", to: "eth@42161", amount: "123456789123456789", payout: evm(), refund: evm(), markupBps: 0 };
  const h = await ex.verifyOnB(cfg(), hop, await ex.createOnA(cfg(), hop));
  const out = { provider: "exolix", from: "xmr", to: "eth@42161", amount: "700000000000", payout: evm(), refund: xmrAddress(), markupBps: 0 };
  const o = await ex.verifyOnB(cfg(), out, await ex.createOnA(cfg(), out));
  remember(hop.payout, hop.refund, hop.amount, h.orderId, h.depositAddress, out.payout, out.refund, o.orderId, o.depositAddress);
});

test("APP-3: requests with a client address, and an upstream failure, leave no request data in the output or on disk", async () => {
  const q = await fetch(`http://127.0.0.1:${ports.a}/quote?provider=changenow&from=eth@42161&to=xmr&amount=3141590000000000`, { headers: { "x-forwarded-for": CLIENT_IP } });
  assert.equal(q.status, 200);
  mock.state.failNext.add("/v2/exchange");
  const payout = xmrAddress();
  const refund = evm();
  const f = await fetch(`http://127.0.0.1:${ports.a}/orders`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": CLIENT_IP },
    body: JSON.stringify({ provider: "changenow", from: "eth@42161", to: "xmr", amount: "2718280000000000", payout, refund, markupBps: 50 }),
  });
  assert.equal(f.status, 502);
  assert.equal((await fetch(`http://127.0.0.1:${ports.b}/orders/cn-deadbeefcafe00`, { headers: { "x-forwarded-for": CLIENT_IP } })).status, 404);
  remember(payout, refund, "3141590000000000", "2718280000000000", "0.00314159", "0.00271828", "deadbeefcafe00", CLIENT_IP);
  await new Promise((r) => setTimeout(r, 200));

  assert.match(output, /"msg":"upstream error","code":"provider_unavailable","op":"create","provider":null/);
  const leaks = seen.filter((v) => v && output.toLowerCase().includes(v.toLowerCase()));
  assert.deepEqual(leaks, [], "no request data in the processes' output");
  assert.ok(seen.length >= 25);
  assert.deepEqual(readdirSync(cwd), [], "no file written in the working folder");
  for (const f of readdirSync(SRC, { recursive: true }) as string[]) {
    if (!f.endsWith(".ts")) continue;
    const s = readFileSync(join(SRC, f), "utf8");
    assert.doesNotMatch(s, /from "node:fs"|console\.(log|info|warn|error|debug)/, `${f} neither writes files nor prints`);
  }
});
