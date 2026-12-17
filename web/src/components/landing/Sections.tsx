import Link from "next/link";
import { ASSETS, CONTRACTS, EXPLORER, PARAMETERS, sourcifyUrl } from "@/lib/data";
import { short } from "@/lib/format";
import { AssetMark } from "@/components/AssetMark";
import { CHAIN_NAME } from "@/lib/chains";
import { RouteBuilder } from "@/components/route/RouteBuilder";
import { BurnCard } from "@/components/route/BurnCard";
import { ScoreExplainer } from "@/components/route/ScoreExplainer";
import { ChainSnapshot } from "./ChainSnapshot";
import { Section } from "./Section";
import { AppFrame, BurnCube, Chamber, FeeBar, ScheduleRail } from "./Moving";
import { Depth, ParallaxPlate, Reveal, RevealLines, SectionGlow } from "@/components/motion/Parallax";
import { ChannelsLight } from "@/components/landing/ChannelsLight";
import { QuantumBody } from "@/components/landing/Quantum";

 

export function ScoreSection() {
  return (
    <Section
      id="score"
      fig={3}
      name="THE SCORE"
      glow={{ x: "78%", y: "62%" }}
      title={["Score the route", "before it moves."]}
      lead="Chain analysts link payments by their timing, reused addresses, unusual amounts, a payout that equals the deposit and payouts that add up to it. The planner checks your route for all five in this browser and names the change that lowers the score most. Lower is better."
    >
      <Reveal delay={0.1}>
        <ScoreExplainer />
      </Reveal>
    </Section>
  );
}

export function AppSection() {
  return (
    <Section
      id="app"
      fig={4}
      name="THE APP"
      glow={{ x: "50%", y: "70%", size: 80 }}
      title={["The builder,", "as you will use it."]}
      lead="Pick the source, add sends and stock buys, choose the split and the timing. Paste an address and the planner reads it on chain to tell you whether it is fresh."
    >
      <AppFrame>
      <div className="overflow-hidden rounded-[14px] border border-white/10 bg-[#0d0d10] shadow-[0_60px_120px_-60px_rgba(255,95,31,0.35)]">
        <div className="flex items-center gap-3 border-b border-white/8 px-4 py-3">
          <span className="flex gap-1.5" aria-hidden="true">
            <i className="h-2.5 w-2.5 rounded-full bg-white/12" />
            <i className="h-2.5 w-2.5 rounded-full bg-white/12" />
            <i className="h-2.5 w-2.5 rounded-full bg-white/12" />
          </span>
          <span className="mono mx-auto rounded-[6px] bg-white/5 px-4 py-1 text-[12px] text-muted">neroway · /route</span>
        </div>
        <div className="p-3 md:p-6">
          <RouteBuilder embedded />
        </div>
      </div>
      </AppFrame>
    </Section>
  );
}

const KEYS = [
  { k: "Seed", v: "24 words, encrypted in this browser" },
  { k: "Route key", v: "HKDF-SHA256(seed, route i)" },
  { k: "W1 key", v: "One-time Monero wallet" },
  { k: "W2 keys", v: "W2a to W2d, one per part" },
];

export function KeysSection() {
  return (
    <Section
      id="keys"
      light
      fig={5}
      name="KEYS IN YOUR BROWSER"
      title={["One seed.", "Every route key from it."]}
      lead="Your browser makes the 24-word seed and keeps it encrypted. Each route takes its own key from the seed, and the Monero wallets W1 and W2 take theirs from the route key. Restore the seed anywhere and every route key comes back."
    >
      <div className="relative mt-14">
        <ParallaxPlate
          src="/plates/prisms.webp"
          srcSet="/plates/prisms-768.webp 768w, /plates/prisms.webp 1536w"
          sizes="(max-width: 800px) 100vw, 1440px"
          className="aspect-[1536/640]"
          travel={10}
        />
        <div role="list" className="mt-6 grid grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-4">
          {KEYS.map((x, i) => (
            <Depth key={x.k} speed={18 + i * 22}>
              <div role="listitem" className="border-t border-cream-line pt-4">
                <span className="mono text-[12px] text-cream-muted">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="mt-2 text-[22px] font-medium tracking-[-0.02em]">{x.k}</h3>
                <p className="mono mt-1 text-[12.5px] text-cream-muted">{x.v}</p>
              </div>
            </Depth>
          ))}
        </div>
        <Reveal>
          <p className="mono mt-10 text-[12.5px] text-cream-muted">k_i = HKDF-SHA256(seed, info = &quot;neroway/v1/route/&quot; || i) · spend key = sc_reduce32(keccak256(label || k_i))</p>
        </Reveal>
      </div>
    </Section>
  );
}

export function QuantumSection() {
  return (
    <Section
      id="quantum"
      fig={6}
      name="POST-QUANTUM · COMING SOON"
      glow={{ x: "34%", y: "58%", size: 70 }}
      title={["Post-quantum signatures,", "next on every order."]}
      lead="Orders will carry two signatures: the route's ECDSA signature and ML-DSA-44, the lattice signature NIST published as FIPS 204. The escrow will run an order only when both verify."
    >
      <QuantumBody />
    </Section>
  );
}

export function StocksSection() {
  const stocks = ASSETS.filter((a) => a.kind === "stock");
  return (
    <Section
      id="stocks"
      fig={7}
      name="STOCKS AND SCHEDULES"
      glow={{ x: "30%", y: "70%" }}
      title={["Stocks on", "a schedule."]}
      lead="A route can pay out now, on a date, every day or every week. Stock buys land at fresh addresses, each with a signed minimum the price feed checks before the swap."
    >
      <div className="mt-14 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="glass p-5 md:p-7">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className="kicker text-[11px]">One route · 30 days</span>
            <span className="flex gap-4 whitespace-nowrap text-[12.5px] text-muted">
              <span className="flex items-center gap-2">
                <i className="h-2.5 w-2.5 rounded-full bg-ink" /> Payout
              </span>
              <span className="flex items-center gap-2">
                <i className="h-2.5 w-2.5 rotate-45 bg-ember" /> Stock buy
              </span>
            </span>
          </div>
          <ScheduleRail />
          <p className="mt-6 border-t border-line pt-4 text-[14px] text-muted">
            The relayer runs each signed order on time. Anyone can submit an order, and your browser keeps every signature
            so you can submit them yourself.
          </p>
        </div>
        <Depth speed={50} className="glass p-5 md:p-7">
          <span className="kicker text-[11px]">Stock tokens · Robinhood Chain</span>
          <ul className="rows mt-4">
            {stocks.map((a) => (
              <li key={a.symbol} className="flex items-center justify-between py-3">
                <span className="mono flex items-center gap-2.5 text-[15px]">
                  <AssetMark symbol={a.symbol} />
                  {a.symbol}
                </span>
                <span className="text-[14px] text-muted">{a.name}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13.5px] text-muted">More stock tokens join through scheduled buys wherever a pool on Robinhood Chain carries depth.</p>
          <Link href="/schedules/" className="btn btn-ghost btn-sm mt-5">
            See schedules
          </Link>
        </Depth>
      </div>
    </Section>
  );
}

export function ExchangesSection() {
  return (
    <section id="exchanges" className="relative overflow-hidden bg-obsidian" aria-labelledby="exchanges-title">
      <SectionGlow x="50%" y="62%" size={90} />
      <div className="relative mx-auto max-w-[1440px] px-5 pb-28 pt-8 md:px-8">
        <p className="fig">FIG 08 · TWO EXCHANGES ON EVERY LEG</p>
        <div className="mt-5 grid gap-6 lg:grid-cols-[1.1fr_1fr] lg:items-end">
          <h2 id="exchanges-title" className="h2">
            <RevealLines lines={["Two ways in.", "Two ways out."]} />
          </h2>
          <Reveal delay={0.15} className="lg:justify-self-end">
            <p className="max-w-[52ch] text-[17px] text-muted">
              The planner picks the exchange with the best record this week for each leg and keeps a second one ready. If a
              leg out comes back, the Monero returns to your own W2 and the route continues through the next exchange.
            </p>
          </Reveal>
        </div>
        <div className="relative mt-14">
          <ParallaxPlate
            src="/plates/channels.webp"
            srcSet="/plates/channels-768.webp 768w, /plates/channels.webp 1536w"
            sizes="(max-width: 800px) 100vw, 1440px"
            className="aspect-[1536/640]"
            travel={12}
            zoom={1.2}
            overlay={<ChannelsLight />}
          />
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {[
              { n: "Leg in", t: "Your asset to Monero, paid into W1. Our fee, at most 0.5%, sits inside this rate." },
              { n: "Leg out", t: "Each W2 to its payout asset, paid to the destination or the route escrow. Through ChangeNOW, up to 0.4% sits inside this rate." },
            ].map((l, i) => (
              <Depth key={l.n} speed={30 + i * 30} className="glass p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[20px] font-medium tracking-[-0.02em]">{l.n}</h3>
                  <span className="mono text-[12px] text-muted">first · second ready</span>
                </div>
                <p className="mt-2 text-[14.5px] text-muted">{l.t}</p>
              </Depth>
            ))}
          </div>
          <p className="mono mt-5 text-[12px] text-faint">Weekly exchange record: routes started, paid, median minutes. Published with the first week of routes.</p>
        </div>
      </div>
    </section>
  );
}

export function BurnSection() {
  return (
    <Section
      id="burn"
      fig={9}
      name="THE WEEKLY BURN"
      light
      glow={{ x: "24%", y: "64%", size: 56 }}
      title={["Fees buy back", "the token."]}
      lead="Each week 90% of the fees move to the BuybackVault on Robinhood Chain. The vault buys the Neroway token every hour through its pool and sends every token it buys to the burn address in the same transaction. The week closes as a numbered report."
    >
      <div className="mt-14 grid items-center gap-10 lg:grid-cols-[1fr_1fr]">
        <BurnCube />
        <Depth speed={40}>
          <BurnCard light />
          <FeeBar />
        </Depth>
      </div>
    </Section>
  );
}

type Contract = (typeof CONTRACTS)[number];
const linkCls = "underline-offset-4 hover:text-ink hover:underline";

/** Each chain the contract runs on, linked to its address page on that chain's explorer. */
function ChainLinks({ c }: { c: Contract }) {
  return (
    <>
      {c.chains.map((id, i) => {
        const a = c.address[id];
        return (
          <span key={id}>
            {i > 0 && ", "}
            {a ? <a href={`${EXPLORER[id]}/address/${a}`} target="_blank" rel="noreferrer" className={linkCls}>{CHAIN_NAME[id]}</a> : CHAIN_NAME[id]}
          </span>
        );
      })}
    </>
  );
}

/** The address (the same on every chain it runs on) and its verified source on Sourcify. */
function ContractAddress({ c }: { c: Contract }) {
  const id = c.chains[0]!;
  const a = c.address[id];
  if (!a) return <span className="mono text-[12px] text-faint">Coming soon</span>;
  return (
    <span className="mono text-[12.5px] text-faint">
      <a href={`${EXPLORER[id]}/address/${a}`} target="_blank" rel="noreferrer" title={a} className={linkCls}>{short(a)}</a>
      {" · "}
      <a href={sourcifyUrl(id, a)} target="_blank" rel="noreferrer" className={linkCls}>Source</a>
    </span>
  );
}

export function ProofSection() {
  return (
    <Section
      id="proof"
      fig={10}
      name="CONTRACTS AND PARAMETERS"
      glow={{ x: "70%", y: "55%" }}
      title={["Check every part", "on chain."]}
      lead="Every contract's source is an exact match on Sourcify, on each chain it runs on. The parameters below are the values the contracts and the planner carry."
    >
      <Reveal className="mt-14 grid grid-cols-1 gap-6 xl:grid-cols-[1.25fr_1fr]">
        <div className="glass min-w-0 p-5 md:overflow-x-auto md:p-6">
          <span className="kicker text-[11px]">Contract registry</span>
          <ul className="rows mt-4 md:hidden">
            {CONTRACTS.map((c) => (
              <li key={c.name} className="py-4">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="mono text-[14px]">{c.name}</span>
                  <ContractAddress c={c} />
                </div>
                <p className="mt-1 text-[13px] text-faint"><ChainLinks c={c} /></p>
                <p className="mt-2 text-[14px] text-muted">{c.role}</p>
              </li>
            ))}
          </ul>
          <table className="mt-4 hidden w-full min-w-[560px] text-left text-[14px] md:table">
            <thead>
              <tr className="text-[12px] text-faint">
                <th className="py-2 font-normal">Contract</th>
                <th className="py-2 font-normal">Chains</th>
                <th className="py-2 font-normal">Role</th>
                <th className="py-2 text-right font-normal">Address</th>
              </tr>
            </thead>
            <tbody>
              {CONTRACTS.map((c) => (
                <tr key={c.name} className="border-t border-line align-top">
                  <td className="mono py-3 pr-4 text-[13.5px]">{c.name}</td>
                  <td className="py-3 pr-4 text-muted"><ChainLinks c={c} /></td>
                  <td className="py-3 pr-4 text-muted">{c.role}</td>
                  <td className="whitespace-nowrap py-3 text-right"><ContractAddress c={c} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-6">
          <div className="glass p-5 md:p-6">
            <span className="kicker text-[11px]">Parameters</span>
            <ul className="rows mt-4 text-[14px]">
              {PARAMETERS.map((p) => (
                <li key={p.name} className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[auto_1fr] sm:gap-4">
                  <span className="text-muted">{p.name}</span>
                  <span className="mono min-w-0 text-[12.5px] [overflow-wrap:anywhere] sm:text-right">
                    {/^0x[0-9a-fA-F]{40}$/.test(p.value) ? (
                      <>
                        {p.value.slice(0, 22)}
                        <wbr />
                        {p.value.slice(22)}
                      </>
                    ) : (
                      p.value
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <ChainSnapshot />
        </div>
      </Reveal>
    </Section>
  );
}

export function Closing() {
  return (
    <section id="start" className="relative overflow-hidden bg-obsidian" aria-labelledby="closing-title">
      <SectionGlow x="74%" y="50%" size={70} />
      <div className="relative mx-auto grid max-w-[1440px] items-center gap-10 px-5 py-24 md:px-8 lg:grid-cols-[1fr_1fr]">
        <div>
          <p className="fig">FIG 12 · YOUR FIRST ROUTE</p>
          <h2 id="closing-title" className="display mt-5 text-[clamp(48px,6.4vw,96px)]">
            <RevealLines lines={["Plan your", "first route."]} />
          </h2>
          <p className="mt-5 max-w-[44ch] text-[17px] text-muted">
            Pick a source, add your destinations, read the score. Your browser makes the keys the moment you start.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/route/" className="btn btn-light">
              Start a route
            </Link>
            <Link href="/privacy/" className="btn btn-ghost">
              What stays in your browser
            </Link>
          </div>
        </div>
        <Chamber />
      </div>
    </section>
  );
}

