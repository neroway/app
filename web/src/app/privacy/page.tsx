import type { Metadata } from "next";
import { PageHead } from "@/components/site/PageHead";

export const metadata: Metadata = { title: "Privacy" };

const STAYS = [
  { k: "Your seed", v: "24 words, made here and stored encrypted in this browser's storage, unlocked by your password or passkey." },
  { k: "Every key", v: "The route keys, the Monero spend and view keys of W1 and W2, and the key that signs your orders." },
  { k: "Your routes", v: "Amounts, destinations, schedules and progress, kept with the seed so a route resumes after you close the tab." },
  { k: "The score", v: "Computed in this browser from your route and three public reads per destination." },
];

const REQUESTS = [
  { to: "Chain public RPC", what: "Nonce, balance and code of each destination you enter; latest height for the live snapshot." },
  { to: "Exchange proxy", what: "Quote, create and status of each exchange leg: assets, amounts, the deposit and payout addresses. Two hosts check each other's answer. No keys." },
  { to: "Monero node", what: "Wallet sync and transaction broadcast for W1 and W2." },
  { to: "Relayer", what: "Your signed orders for scheduled payouts and stock buys. Orders become public when they run." },
];

export default function PrivacyPage() {
  return (
    <>
      <PageHead
        kicker="Privacy"
        title={
          <>
            What stays here.
            <br />
            What leaves.
          </>
        }
        lead="Neroway runs in your browser. This page lists everything it keeps and every request it makes, so you can check each one."
      />
      <div className="mx-auto grid max-w-[1440px] gap-6 px-5 py-12 md:px-8 md:py-16 lg:grid-cols-2">
        <section className="glass p-6 md:p-8" aria-labelledby="stays">
          <span className="kicker text-[11px]">Stays in this browser</span>
          <h2 id="stays" className="mt-2 text-[30px] font-medium tracking-[-0.03em]">
            Your keys and your routes
          </h2>
          <ul className="rows mt-5">
            {STAYS.map((s) => (
              <li key={s.k} className="py-4">
                <h3 className="text-[17px] font-medium">{s.k}</h3>
                <p className="mt-1 text-[14.5px] text-muted">{s.v}</p>
              </li>
            ))}
          </ul>
        </section>
        <section id="requests" className="glass scroll-mt-24 p-6 md:p-8" aria-labelledby="leaves">
          <span className="kicker text-[11px]">Leaves this browser</span>
          <h2 id="leaves" className="mt-2 text-[30px] font-medium tracking-[-0.03em]">
            Four kinds of request
          </h2>
          <ul className="rows mt-5">
            {REQUESTS.map((r) => (
              <li key={r.to} className="grid gap-1 py-4 md:grid-cols-[170px_1fr]">
                <h3 className="mono text-[13.5px]">{r.to}</h3>
                <p className="text-[14.5px] text-muted">{r.what}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div className="mx-auto max-w-[1440px] px-5 pb-20 md:px-8">
        <div className="glass grid gap-6 p-6 md:grid-cols-3 md:p-8">
          {[
            { k: "Scripts", v: "Every script on this site is served from this site, and the page policy admits scripts from this site alone." },
            { k: "Fonts and images", v: "Served from this site, with nothing fetched from font or image services." },
            { k: "Storage", v: "Your encrypted seed and route state in this browser, plus one session flag for the opening animation." },
          ].map((x) => (
            <div key={x.k}>
              <h3 className="text-[17px] font-medium">{x.k}</h3>
              <p className="mt-1 text-[14.5px] text-muted">{x.v}</p>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
