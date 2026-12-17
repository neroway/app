/**
 * Escrow pins of this build (scripts/pins.mjs). A pinned chain's escrow must be the one the runtime file
 * names, and its Receivers are computed here by CREATE2 (OpenZeppelin Clones, EIP-1167) rather than read from an RPC
 * the runtime file also names. A build with pins refuses any chain it has no pin for.
 */
import { concat, getContractAddress, keccak256, type Hex } from "viem";

export type Pin = { escrow: Hex; receiverImplementation: Hex };
export type Pins = Record<string, Pin>;

export const PINS: Pins = JSON.parse(process.env.NEROWAY_PINS || "{}");

/** The pin for a chain, null in a build without pins; throws when the build has pins but none for this chain. */
export function pinFor(chainId: number, pins: Pins = PINS): Pin | null {
  if (!Object.keys(pins).length) return null;
  const p = pins[String(chainId)];
  if (!p) throw new Error("This network is not part of this site's build.");
  return p;
}

/** Throws when a pinned chain's runtime escrow is not the pinned one. */
export function checkEscrow(chainId: number, escrow: Hex, pins: Pins = PINS): Pin | null {
  const p = pinFor(chainId, pins);
  if (p && p.escrow.toLowerCase() !== escrow.toLowerCase()) throw new Error("This site names an escrow its build does not know; routes stay closed.");
  return p;
}

/** Clones.predictDeterministicAddress(implementation, routeId, escrow). */
export function receiverLocal(escrow: Hex, implementation: Hex, routeId: Hex): Hex {
  const init = concat(["0x3d602d80600a3d3981f3363d3d373d3d3d363d73", implementation, "0x5af43d82803e903d91602b57fd5bf3"]);
  return getContractAddress({ opcode: "CREATE2", from: escrow, salt: routeId, bytecodeHash: keccak256(init) });
}
