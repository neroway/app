import { Section } from "@/components/landing/Section";
import { Reveal } from "@/components/motion/Parallax";

const QA = [
  {
    q: "What does Neroway do?",
    a: "It sends your money to the addresses you choose by way of Monero. An exchange swaps your asset into a Monero wallet your browser made, that wallet splits into one to four more, and each one swaps out to its destination. No transaction on chain runs from your wallet to theirs.",
  },
  {
    q: "Who holds my money on the way?",
    a: "Exchanges hold it during each swap, your own Monero wallets hold it in between, and scheduled payouts wait in the route's escrow contract, which moves them only on orders your browser signed. Neroway holds none of it.",
  },
  {
    q: "Do I need an account?",
    a: "No. Connect a wallet to fund the route. Your browser makes a 24-word seed for the Monero side and keeps it encrypted; save it once and every route key can be made again on any device.",
  },
  {
    q: "What can I send, and where?",
    a: "ETH, dollar tokens or stock tokens from Robinhood Chain, Arbitrum or Base. One route can pay several addresses on any of the three chains, now, on a date, every day or every week, and can buy stock tokens such as NVDA, AAPL and SPY on Robinhood Chain.",
  },
  {
    q: "What does it cost?",
    a: "Up to 0.5% built into the rate of the first exchange, and up to 0.4% into the second when ChangeNOW carries it: 0.9% at most. Each week 90% of what Neroway earns buys back the Neroway token and burns it, and the week closes with a numbered report.",
  },
  {
    q: "How long does a route take?",
    a: "You set the pace. A route can pay out as soon as the exchanges finish and Monero confirms, or follow the delays and schedules you choose, over hours, days or weeks.",
  },
  {
    q: "What is the linkability score?",
    a: "A number from 0 to 100 for how easy your route would be to link, worked out in your browser from five methods chain analysts use. Lower is better, and the planner names the one change that lowers it most.",
  },
  {
    q: "What if I close the tab?",
    a: "The route keeps its place. Open Neroway again, unlock your seed and the route picks up from the state it reached.",
  },
  {
    q: "Will orders carry post-quantum signatures?",
    a: "Yes, coming soon. Each order your browser signs will carry an ML-DSA-44 signature (FIPS 204) next to the route's ECDSA signature. The escrow will run it only when both verify, through a verifier contract Neroway deploys on each chain it serves.",
  },
];

/** FIG 11: the questions a first visit raises, answered in the product's own terms. */
export function Faq() {
  return (
    <Section id="faq" light fig={11} name="QUESTIONS" title={["What people", "ask first."]} glow={{ x: "20%", y: "30%", size: 60 }}>
      <Reveal className="mt-14">
        <div className="border-b border-cream-line">
          {QA.map((x, i) => (
            <details key={x.q} className="faq group border-t border-cream-line" open={i === 0}>
              <summary className="grid cursor-pointer list-none grid-cols-[44px_1fr_28px] items-baseline gap-4 py-6 md:grid-cols-[64px_1fr_32px]">
                <span className="mono text-[12.5px] text-cream-muted">{String(i + 1).padStart(2, "0")}</span>
                <span className="text-[clamp(20px,1.9vw,26px)] font-medium tracking-[-0.02em]">{x.q}</span>
                <span className="relative h-4 w-4 justify-self-end self-center" aria-hidden="true">
                  <span className="absolute left-0 top-1/2 h-[1.5px] w-4 -translate-y-1/2 bg-cream-ink" />
                  <span className="absolute left-1/2 top-0 h-4 w-[1.5px] -translate-x-1/2 bg-cream-ink transition-transform duration-300 group-open:scale-y-0" />
                </span>
              </summary>
              <p className="max-w-[68ch] pb-7 pl-[60px] text-[17px] text-cream-muted md:pl-[80px]">{x.a}</p>
            </details>
          ))}
        </div>
      </Reveal>
    </Section>
  );
}
