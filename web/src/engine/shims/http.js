// Browser stand-in for node:http and node:https. monero-ts builds an Agent for every request;
// the browser's own HTTP stack ignores it, so a no-op class is enough.
export class Agent { constructor(opts) { this.options = opts || {}; } }
export default { Agent };
