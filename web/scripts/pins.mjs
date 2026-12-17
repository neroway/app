// Escrow pins: per chain id, the RouteEscrow and its Receiver implementation, read at build time
// from the deployment files in NEROWAY_PINS_DIR (`../deployments` for the public networks, `../deployments/local` for
// local forks). The keystore refuses to sign for any other escrow, and the page computes each Receiver from them by
// CREATE2 instead of trusting the runtime file. Without NEROWAY_PINS_DIR the build pins nothing.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** { "<chainId>": { escrow, receiverImplementation } } from every `<chainId>.json` in `dir` that names both. */
export function readPins(dir = process.env.NEROWAY_PINS_DIR) {
  if (!dir) return {};
  const at = resolve(dir);
  if (!existsSync(at)) throw new Error(`NEROWAY_PINS_DIR ${at} does not exist`);
  const pins = {};
  for (const f of readdirSync(at).filter((x) => /^\d+\.json$/.test(x))) {
    const d = JSON.parse(readFileSync(join(at, f), "utf8"));
    if (!ADDRESS.test(d.escrow ?? "") || !ADDRESS.test(d.receiverImplementation ?? "")) continue;
    if (String(d.chainId) !== f.replace(".json", "")) throw new Error(`${f}: chainId ${d.chainId} does not match the file name`);
    pins[String(d.chainId)] = { escrow: d.escrow, receiverImplementation: d.receiverImplementation };
  }
  return pins;
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(readPins(), null, 1));
