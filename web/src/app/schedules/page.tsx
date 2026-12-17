import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/site/PageHead";
import { ScheduleList } from "@/components/route/ScheduleList";
import { ASSETS } from "@/lib/data";
import { AssetMark } from "@/components/AssetMark";

export const metadata: Metadata = { title: "Schedules and stocks" };

const KINDS = [
  { k: "Pay now", v: "The exchange pays the destination directly as soon as the leg out completes." },
  { k: "Pay on a date", v: "The payout lands in the route escrow and the relayer releases it on the date you signed." },
  { k: "Every day or week", v: "One signed order per release, each to the address you chose." },
  { k: "Buy a stock", v: "ETH or USDG buys a stock token straight to a fresh address, with a signed minimum the price feed checks." },
];

export default function SchedulesPage() {
  const stocks = ASSETS.filter((a) => a.kind === "stock");
  return (
    <>
      <PageHead
        kicker="Schedules and stocks"
        title={
          <>
            Payouts on your calendar.
          </>
        }
        lead="Sign the whole schedule once. The relayer runs each order on time, anyone can submit one, and your browser keeps every signature so you can submit them yourself."
      />
      <div className="mx-auto grid max-w-[1440px] gap-6 px-5 py-12 md:px-8 md:py-16 lg:grid-cols-[1.2fr_1fr]">
        <ScheduleList />
        <div className="glass p-6 md:p-8">
          <span className="kicker text-[11px]">Four ways to pay out</span>
          <ul className="rows mt-4">
            {KINDS.map((x) => (
              <li key={x.k} className="py-4">
                <h3 className="text-[17px] font-medium">{x.k}</h3>
                <p className="mt-1 text-[14.5px] text-muted">{x.v}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div id="stocks" className="mx-auto max-w-[1440px] scroll-mt-24 px-5 pb-20 md:px-8">
        <div className="glass p-6 md:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="kicker text-[11px]">Stock tokens on Robinhood Chain</span>
              <h2 className="mt-2 text-[30px] font-medium tracking-[-0.03em]">Private stock buys</h2>
            </div>
            <Link href="/route/" className="btn btn-light btn-sm">
              Add a stock buy
            </Link>
          </div>
          <ul className="mt-6 grid gap-3 sm:grid-cols-3">
            {stocks.map((a) => (
              <li key={a.symbol} className="rounded-[10px] border border-line px-4 py-4">
                <span className="mono flex items-center gap-2.5 text-[18px]">
                  <AssetMark symbol={a.symbol} size={24} />
                  {a.symbol}
                </span>
                <span className="mt-1 block text-[14px] text-muted">{a.name}</span>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-[14px] text-muted">
            Buys take the price from the token&apos;s registered feed. A weekday-only feed waits for the next trading
            session, so the planner gives each scheduled buy four days to run.
          </p>
        </div>
      </div>
    </>
  );
}
