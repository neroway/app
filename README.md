# Neroway app

The browser app and the provider proxy of Neroway: private sends and stock buys from Robinhood Chain, Arbitrum and Base,
routed through two layers of Monero wallets that the browser makes and keeps.

| Folder | What it is |
| :--- | :--- |
| `web/` | The app: a Next.js static export. The keystore and the Monero wallets run in Web Workers (monero-ts), the route planner and the linkability score run in the page. |
| `proxy/` | A stateless API in front of ChangeNOW, Exolix and the 1Click hop, run on two separate hosts. |
| `deployments/` | RouteEscrow and Receiver addresses per chain. The build pins them, and the keystore refuses to sign for any other escrow. |
| `vectors/` | Route key test vectors that reproduce from the mnemonic alone. |

## How a route runs

1. The page makes a 24-word BIP-39 seed and keeps it encrypted in this browser. Each route takes its own key from the
   seed (HKDF-SHA256), and the Monero wallets W1 and W2 take theirs from the route key.
2. An exchange swaps the source asset into W1. Before the leg opens, the deposit address the exchange returned is read
   again on the second proxy host, and the route stops if the two differ.
3. After the delay the user chose, W1 splits into one to four W2 wallets.
4. Each W2 swaps out to its destination: a send now, on a date, every day or every week, or a stock token buy on
   Robinhood Chain. Payouts that wait sit in RouteEscrow, which runs only orders the route key signed in the page.

No transaction on chain runs from the source wallet to a destination, and the seed, spend keys, view keys and route keys
never leave the browser.

## App checks

| Id | Check |
| :--- | :--- |
| APP-1 | No request leaving the browser contains the seed, a spend key, a view key or a route signer key. |
| APP-2 | The page's content security policy blocks every third-party script. |
| APP-3 | The proxy writes no request body, client address or order id to disk or logs. |
| APP-4 | Leg B is never created before the W1 and W2 confirmation thresholds. |
| APP-5 | A deposit address is used only when the second proxy host returns the same one. |
| APP-6 | Restoring the seed reproduces every route key (`vectors/route-keys.json`). |
| APP-7 | With "split" chosen, the planner never emits a single output within 1% of input minus fees. |

## Fees

Up to 0.5% built into the rate of the first exchange and up to 0.4% into the second: 0.9% at most. Each week 90% of what
Neroway earns goes to the BuybackVault on Robinhood Chain, which buys the Neroway token and burns it.

## Build and test

Node 24 or newer and pnpm.

```bash
cd web
pnpm install
pnpm test
NEROWAY_PINS_DIR=../deployments pnpm build   # static site in web/out
```

```bash
cd proxy
pnpm install
pnpm test
cp .env.example .env                          # then fill in the partner keys
node --env-file=.env src/node.ts              # host A; PROXY_ROLE=b for host B
npm run build:worker                          # host B as a Cloudflare Worker, in dist/worker.js
```

The deployed contracts are in [neroway/contracts](https://github.com/neroway/contracts).

## License

MIT
