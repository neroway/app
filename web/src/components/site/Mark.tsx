/** Neroway mark: the W1 chamber and the three tubes that leave it. */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="26" cy="32" r="13" fill="none" stroke="#ff5f1f" strokeWidth="3.5" />
      <circle cx="26" cy="32" r="5" fill="#ff5f1f" />
      <path
        d="M39 28c6 0 6-8 13-8M39 32h13M39 36c6 0 6 8 13 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
