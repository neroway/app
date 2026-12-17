// Builds the engine workers (keystore and one Monero wallet per worker) into public/engine/, apart from Next's
// bundler: monero-ts needs the shims and the glue rewrite below, as found in the early browser spike. The page reads
// public/engine/manifest.json to find the hashed file names.
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { readPins } from "./scripts/pins.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
// Escrows the keystore will sign for: from NEROWAY_PINS_DIR at build time, listed in the manifest.
const PINS = readPins();

// monero-ts's Emscripten glue reads `this.HttpClient` (and LibraryUtils, GenUtils) in its request imports; in a module
// worker `this` is undefined there, so those reads point at globalThis, where wallet.worker.ts puts the same objects.
function moneroGlueGlobals() {
  return {
    name: "monero-glue-globals",
    enforce: "pre",
    transform(code, id) {
      if (!/monero-ts\/dist\/monero\.js$/.test(id)) return null;
      const out = code.replace(/\bthis\.(HttpClient|LibraryUtils|GenUtils)\b/g, "globalThis.$1");
      if (out === code) throw new Error("monero-glue-globals: pattern not found, check the monero-ts version");
      return { code: out, map: null };
    },
  };
}

function engineManifest() {
  return {
    name: "engine-manifest",
    closeBundle() {
      const m = JSON.parse(readFileSync(here("./public/engine/.vite/manifest.json"), "utf8"));
      const pick = (src) => Object.values(m).find((e) => e.isEntry && e.src === src).file;
      writeFileSync(
        here("./public/engine/manifest.json"),
        JSON.stringify({ keystore: pick("src/engine/keystore.worker.ts"), wallet: pick("src/engine/wallet.worker.ts"), pins: Object.keys(PINS) }, null, 2) + "\n",
      );
      rmSync(here("./public/engine/.vite"), { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  root: here("."),
  publicDir: false,
  plugins: [moneroGlueGlobals(), engineManifest()],
  define: { global: "globalThis", __ESCROW_PINS__: JSON.stringify(PINS) },
  resolve: {
    alias: {
      assert: here("./src/engine/shims/assert.js"),
      http: here("./src/engine/shims/http.js"),
      https: here("./src/engine/shims/http.js"),
    },
  },
  build: {
    outDir: here("./public/engine"),
    emptyOutDir: true,
    target: "es2022",
    manifest: true,
    modulePreload: false,
    chunkSizeWarningLimit: 8000,
    rollupOptions: {
      input: { keystore: here("./src/engine/keystore.worker.ts"), wallet: here("./src/engine/wallet.worker.ts") },
      output: { format: "es", entryFileNames: "[name]-[hash].js", chunkFileNames: "[name]-[hash].js" },
      preserveEntrySignatures: "strict",
    },
  },
});
