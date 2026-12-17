import { logoOf } from "@/lib/data/logos";

/** An asset's mark beside its symbol. Decorative: the symbol next to it carries the name. */
export function AssetMark({ symbol, size = 20, className = "" }: { symbol: string; size?: number; className?: string }) {
  const src = logoOf(symbol);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} decoding="async" draggable={false} className={`shrink-0 select-none rounded-[5px] ${className}`} />
  );
}
