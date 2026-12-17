/** Width over height of the mark image: one inlet, the glass chamber W1 and the three tubes that leave it. */
const RATIO = 234 / 96;

/** Neroway mark, the glass vessel, `size` pixels tall. */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    // a static export serves the file as is; next/image would add nothing here
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/mark.webp"
      width={Math.round(size * RATIO)}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className="select-none"
    />
  );
}
