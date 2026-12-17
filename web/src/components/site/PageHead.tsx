import type { ReactNode } from "react";

export function PageHead({ kicker, title, lead, children }: { kicker: string; title: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  return (
    <div className="relative overflow-hidden border-b border-line">
      <div className="drift opacity-60" />
      <div className="relative mx-auto max-w-[1440px] px-5 pb-12 pt-[120px] md:px-8 md:pb-16 md:pt-[150px]">
        <p className="kicker">{kicker}</p>
        <div className="mt-4 grid gap-6 lg:grid-cols-[1.2fr_1fr] lg:items-end">
          <h1 className="display text-[clamp(44px,6vw,84px)]">{title}</h1>
          {lead && <p className="max-w-[52ch] text-[17px] text-muted lg:justify-self-end">{lead}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}
