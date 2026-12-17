import { SITE, xUrl } from "@/lib/site";

/** X button, driven by SITE.X_HANDLE. Renders nothing while the handle is empty. */
export function XButton() {
  if (!SITE.X_HANDLE) return null;
  return (
    <a
      href={xUrl}
      target="_blank"
      rel="noreferrer"
      aria-label="Neroway on X"
      className="grid h-[38px] w-[38px] place-items-center rounded-[6px] border border-line text-ink transition-colors hover:border-white/30"
    >
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="currentColor">
        <path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3L12 14.5 5.4 22H2.2l7.3-8.4L1.8 2h6.5l4.4 6.8L18.9 2Zm-1.1 18h1.7L7.3 3.9H5.5Z" />
      </svg>
    </a>
  );
}
