import type { NextConfig } from "next";
import { readPins } from "./scripts/pins.mjs";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
  reactStrictMode: true,
  // Escrow pins (scripts/pins.mjs), read by src/lib/app/pins.ts.
  env: { NEROWAY_PINS: JSON.stringify(readPins()) },
};

export default nextConfig;
