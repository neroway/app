// Bundles host B (src/worker.ts) into dist/worker.js, one ES module with no Node imports, for the Workers runtime.
import { build } from "esbuild";
import { mkdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

mkdirSync(new URL("../dist", import.meta.url), { recursive: true });
const outfile = new URL("../dist/worker.js", import.meta.url).pathname;
await build({
  entryPoints: [new URL("../src/worker.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  outfile,
  legalComments: "none",
  logLevel: "warning",
});
const bytes = readFileSync(outfile);
console.log(`dist/worker.js ${statSync(outfile).size} bytes, sha256 ${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}`);
