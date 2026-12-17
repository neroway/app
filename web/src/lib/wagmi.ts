import { createConfig, custom } from "wagmi";
import { injected } from "wagmi/connectors";
import { ALL_CHAINS } from "./chains";
import { rpcCall } from "./runtime";

/**
 * Brand-neutral wallet connect. wagmi discovers every EIP-6963 wallet as its own
 * connector with the name and icon the wallet announces; the single connector here is the untargeted fallback for a
 * wallet that only writes window.ethereum. No vendor target, no WalletConnect.
 */
export const wagmiConfig = createConfig({
  chains: ALL_CHAINS,
  connectors: [injected({ shimDisconnect: true })],
  multiInjectedProviderDiscovery: true,
  ssr: true,
  // Each read goes to the RPC the host serves for that chain (runtime config), else the public RPC.
  transports: Object.fromEntries(ALL_CHAINS.map((c) => [c.id, custom({ request: (r) => rpcRequest(c.id, r) })])) as Record<
    (typeof ALL_CHAINS)[number]["id"],
    ReturnType<typeof custom>
  >,
});

function rpcRequest(chainId: number, { method, params }: { method: string; params?: unknown }) {
  return rpcCall(chainId, method, params);
}

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
