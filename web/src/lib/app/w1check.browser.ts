/** Browser side of the pre-sign W1 check (w1check.ts): opens W1 of an index from two days back and reads it. */
import { getKeystore, openWallet } from "@/engine/client";
import { moneroHeight, moneroNode, type RuntimeConfig } from "../runtime";
import { routesDb } from "./store";
import { makeChecker, W1_WINDOW_BLOCKS, w1Used } from "./w1check";

let checker: ((index: number) => Promise<boolean>) | null = null;
let checkerCfg: RuntimeConfig | null = null;

/** True when W1 of `index` received or sent in the last two days. Joins a check already running for it. */
export function w1Recent(cfg: RuntimeConfig, index: number): Promise<boolean> {
  if (!checker || checkerCfg !== cfg) {
    checkerCfg = cfg;
    checker = makeChecker(async (i) => {
      const ks = await getKeystore();
      const network = cfg.monero.network;
      const pub = await ks.publicRoute({ index: i, network, labels: ["W1"] });
      const tip = await moneroHeight(cfg);
      const w = await openWallet({ index: i, label: "W1", address: pub.monero.W1!.address, restoreHeight: Math.max(1, tip - W1_WINDOW_BLOCKS), node: moneroNode(cfg), network });
      try {
        await w.sync();
        return w1Used(await w.status());
      } finally {
        await w.close().catch(() => {});
        w.terminate();
      }
    });
  }
  return checker(index);
}

/** Starts the check of the index the next route would take, while the user fills the builder. */
export async function warmW1Check(cfg: RuntimeConfig): Promise<void> {
  const index = await routesDb.peekIndex();
  if (await routesDb.has(`r${index}`)) return;
  await w1Recent(cfg, index).catch(() => {});
}
