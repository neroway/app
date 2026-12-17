import type { Metadata } from "next";
import { PageHead } from "@/components/site/PageHead";
import { BurnCard } from "@/components/route/BurnCard";
import { BurnReports } from "@/components/route/BurnReports";

export const metadata: Metadata = { title: "Weekly burn" };

const FLOW = [
  { n: "01", k: "Fees arrive", v: "The fee inside each exchange rate lands at public treasury addresses, one per payout coin." },
  { n: "02", k: "Weekly move", v: "Once a week the receipts turn into ETH on Robinhood Chain: 90% to the BuybackVault, 10% to operations." },
  { n: "03", k: "Hourly buyback", v: "The vault spends 1/168 of the week's budget each hour on the Neroway token through its pool." },
  { n: "04", k: "Burn", v: "Every token bought goes to 0x…dEaD in the same transaction. The week closes as Burn #n." },
];

export default function BurnPage() {
  return (
    <>
      <PageHead
        kicker="Weekly burn"
        title={
          <>
            Burn #n,
            <br />
            every week.
          </>
        }
        lead="A numbered report each week: fees received, ETH spent, tokens bought and burned, and the burn transaction. Every figure is a chain read."
      />
      <div className="mx-auto grid max-w-[1440px] gap-6 px-5 py-12 md:px-8 md:py-16 lg:grid-cols-[1fr_1.1fr]">
        <BurnCard />
        <div className="glass p-6 md:p-8">
          <span className="kicker text-[11px]">From fee to burn</span>
          <ol className="mt-5">
            {FLOW.map((f, i) => (
              <li key={f.n} className="relative grid grid-cols-[44px_1fr] gap-4 pb-6 last:pb-0">
                {i < FLOW.length - 1 && <span className="absolute left-[15px] top-[34px] h-[calc(100%-30px)] w-px bg-gradient-to-b from-ember/60 to-white/5" />}
                <span className="mono grid h-[32px] w-[32px] place-items-center rounded-[8px] border border-ember/50 text-[12px] text-ember-soft">{f.n}</span>
                <div>
                  <h3 className="text-[18px] font-medium">{f.k}</h3>
                  <p className="mt-1 text-[14.5px] text-muted">{f.v}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="mx-auto max-w-[1440px] px-5 pb-20 md:px-8">
        <div className="glass p-6 md:p-8">
          <span className="kicker text-[11px]">Reports</span>
          <p className="mt-3 text-[15px] text-muted">Each week&apos;s report joins this list, newest first, with a link to its burn transaction.</p>
          <BurnReports />
        </div>
      </div>
    </>
  );
}
