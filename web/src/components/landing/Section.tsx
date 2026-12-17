import type { ReactNode } from "react";
import { Reveal, RevealLines, SectionGlow } from "@/components/motion/Parallax";

export function Section({
  id,
  fig,
  name,
  title,
  lead,
  light,
  glow,
  children,
  className = "",
}: {
  id?: string;
  fig: number;
  name: string;
  /** Headline, one entry per line. */
  title: string[];
  lead?: ReactNode;
  light?: boolean;
  /** Where the section's focal object sits, for the ember glow behind it. */
  glow?: { x: string; y: string; size?: number };
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={`relative overflow-hidden ${light ? "light" : "bg-obsidian"} ${className}`} aria-labelledby={id ? `${id}-title` : undefined}>
      {glow && <SectionGlow x={glow.x} y={glow.y} size={glow.size} light={light} />}
      <div className="relative mx-auto max-w-[1440px] px-5 py-24 md:px-8 md:py-32">
        <p className="fig">
          FIG {String(fig).padStart(2, "0")} · {name}
        </p>
        <div className="mt-5 grid gap-6 lg:grid-cols-[1.1fr_1fr] lg:items-end">
          <h2 id={id ? `${id}-title` : undefined} className="h2">
            <RevealLines lines={title} />
          </h2>
          {lead && (
            <Reveal delay={0.15} className="lg:justify-self-end">
              <p className={`max-w-[52ch] text-[17px] ${light ? "text-cream-muted" : "text-muted"}`}>{lead}</p>
            </Reveal>
          )}
        </div>
        {children}
      </div>
    </section>
  );
}
