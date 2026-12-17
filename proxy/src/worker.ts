/**
 * Host B as a Cloudflare Worker, on an account apart from host A, with
 * observability and Logpush off. `PROXY_ROLE` is "b" there, so it answers `GET /orders/:id` and `/health` only.
 * Secrets (`CHANGENOW_API_KEY`, optional `CHANGENOW_API_KEY_NOFEE`, `EXOLIX_API_KEY`, `ONECLICK_API_KEY`) and vars (`PROXY_ORIGINS`) come from the
 * Worker's settings. APP-3: no console output at all.
 *
 * Bundled by `scripts/build-worker.mjs` into `dist/worker.js`.
 */
import { loadConfig, type Env } from "./config.ts";
import { createHandler, type Handler } from "./handler.ts";

let cached: { env: Env; handle: Handler } | null = null;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!cached || cached.env !== env) {
      const { cfg, prices } = loadConfig({ PROXY_CLIENT_IP_HEADER: "cf-connecting-ip", ...env, PROXY_ROLE: "b" }, (i, init) => fetch(i, init));
      cached = { env, handle: createHandler(cfg, prices) };
    }
    return cached.handle(request, request.headers.get("cf-connecting-ip") ?? "unknown");
  },
};
