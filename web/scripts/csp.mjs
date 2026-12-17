// Post-build: a strict content security policy for the static export (APP-2: no third-party script runs).
// Hashes every inline script of each page into that page's own <meta> policy and writes out/_headers for the
// directives a meta policy cannot carry. Fails the build if any page loads a script from another origin.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KEYSTORE_POLICY, walletPolicy } from "./engine-csp.mjs";

const OUT = new URL("../out/", import.meta.url).pathname;
// The RPCs the page may read: the absolute ones the host's runtime config lists (a development host's own file lists
// same-origin paths, which 'self' covers).
const RUNTIME = JSON.parse(readFileSync(join(OUT, "runtime", "neroway.json"), "utf8"));
const RPC = [...new Set((RUNTIME.chains ?? []).map((c) => c.rpc).filter((u) => /^https:\/\//.test(u)).map((u) => new URL(u).origin))];
// The exchange proxy hosts A and B when the runtime file names them by absolute URL; a development host
// serves them under its own origin, which 'self' covers.
const EXCHANGE = [RUNTIME.exchange?.a, RUNTIME.exchange?.b].filter((u) => typeof u === "string" && /^https:\/\//.test(u)).map((u) => new URL(u).origin);
const CONNECT = [...new Set([...RPC, ...EXCHANGE])];

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const pages = walk(OUT).filter((f) => f.endsWith(".html"));

let bad = 0;
const perPage = []; // [url path, policy]: the same policy as an HTTP header too (APP-2: a header binds, a meta tag alone does not bind a worker)
for (const file of pages) {
  let html = readFileSync(file, "utf8");
  const hashes = new Set();
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    hashes.add(`'sha256-${createHash("sha256").update(m[1], "utf8").digest("base64")}'`);
  }
  for (const m of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
    if (/^(https?:)?\/\//.test(m[1])) {
      console.error(`third-party script in ${file}: ${m[1]}`);
      bad++;
    }
  }
  const policy = [
    "default-src 'self'",
    `script-src 'self' ${[...hashes].join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${CONNECT.join(" ")}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-src 'none'",
    "worker-src 'self'",
    "manifest-src 'self'",
  ].join("; ");
  html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "");
  html = html.replace(/<head>/, `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`);
  writeFileSync(file, html);
  const rel = "/" + file.slice(OUT.length).replace(/index\.html$/, "").replace(/\.html$/, "");
  perPage.push([rel, policy]);
  if (rel !== "/" && rel.endsWith("/")) perPage.push([rel + "index.html", policy]);
}

// The engine workers hold every key (scripts/engine-csp.mjs): the keystore reaches no network, the wallet only the
// Monero node's daemon paths, WebAssembly allowed, nothing else. __ORIGIN__ is filled in where the file is served.
const NODE = RUNTIME.monero?.node ?? "self";

writeFileSync(
  join(OUT, "_headers"),
  [
    "/*",
    "  X-Frame-Options: DENY",
    "  Content-Security-Policy: frame-ancestors 'none'",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: no-referrer",
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()",
    "  Cross-Origin-Opener-Policy: same-origin",
    "",
    ...perPage.flatMap(([p, policy]) => [p, `  Content-Security-Policy: ${policy}`, ""]),
    "/engine/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    "/engine/keystore-*",
    `  Content-Security-Policy: ${KEYSTORE_POLICY}`,
    "",
    "/engine/wallet-*",
    `  Content-Security-Policy: ${walletPolicy(NODE)}`,
    "",
    "/engine/manifest.json",
    "  Cache-Control: no-store",
    "",
    "/runtime/*",
    "  Cache-Control: no-store",
    "",
  ].join("\n"),
);

console.log(`csp: ${pages.length} pages hashed${bad ? `, ${bad} third-party scripts` : ""}`);
if (bad) process.exit(1);
