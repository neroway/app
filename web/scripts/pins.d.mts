export type Pins = Record<string, { escrow: `0x${string}`; receiverImplementation: `0x${string}` }>;
export function readPins(dir?: string): Pins;
