/**
 * Host A on Node 24.
 * Also runs host B locally for the two-host tests (`PROXY_ROLE=b`).
 *
 *   PROXY_ROLE=a PORT=3270 node src/node.ts            (settings from the environment, `.env.example`)
 *
 * APP-3: it prints one line at start (role, port, adapters) and, for upstream or internal failures, one line with the
 * error code, the operation and the provider. Never a body, an address, an amount, an order id or a client address. It
 * writes no file.
 */
import { createServer, type IncomingMessage } from "node:http";
import { loadConfig } from "./config.ts";
import { createHandler } from "./handler.ts";

process.umask(0o077);
const { cfg, prices } = loadConfig(process.env, fetch);
const out = (o: Record<string, unknown>) => process.stderr.write(`${JSON.stringify({ t: new Date().toISOString(), service: `neroway-proxy-${cfg.role}`, ...o })}\n`);
const handle = createHandler(cfg, prices, (e) => out({ msg: "upstream error", ...e }));

const MAX_BODY = 16 * 1024;

async function toRequest(req: IncomingMessage, port: number): Promise<Request> {
  const chunks: Buffer[] = [];
  let n = 0;
  if (req.method === "POST") {
    for await (const c of req) {
      n += (c as Buffer).length;
      if (n > MAX_BODY) break;
      chunks.push(c as Buffer);
    }
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  return new Request(`http://127.0.0.1:${port}${req.url ?? "/"}`, { method: req.method, headers, body: req.method === "POST" ? Buffer.concat(chunks) : undefined });
}

function clientOf(req: IncomingMessage): string {
  if (cfg.clientIpHeader) {
    const v = req.headers[cfg.clientIpHeader];
    const first = (Array.isArray(v) ? v[0] : v)?.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.socket.remoteAddress ?? "unknown";
}

const port = Number(process.env.PORT ?? (cfg.role === "a" ? 3270 : 3271));
const host = process.env.HOST ?? "127.0.0.1";
const server = createServer(async (req, res) => {
  try {
    const r = await handle(await toRequest(req, port), clientOf(req));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(r.status === 204 ? undefined : Buffer.from(await r.arrayBuffer()));
  } catch {
    out({ msg: "request failed", code: "internal" });
    if (!res.headersSent) res.writeHead(500, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ error: "The exchange service had a problem. Try again in a minute.", code: "internal" }));
  }
});
server.headersTimeout = 20_000;
server.requestTimeout = 30_000;
server.listen(port, host, () => out({ msg: "listening", host, port, providers: cfg.adapters.map((a) => a.id), origins: cfg.origins.length }));

for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => server.close(() => process.exit(0)));
