import type { Metadata, Viewport } from "next";
import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { Providers } from "@/components/wallet/Providers";
import { Header } from "@/components/site/Header";
import { Footer } from "@/components/site/Footer";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: { default: "Neroway · Private routes through Monero", template: "%s · Neroway" },
  description: SITE.description,
  openGraph: { title: "Neroway", description: SITE.description, type: "website" },
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { themeColor: "#08080a", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main" className="skip">
          Skip to content
        </a>
        <Providers>
          <Header />
          <main id="main" className="relative z-10 bg-obsidian lg:shadow-[0_50px_90px_-30px_rgba(0,0,0,0.9)]">{children}</main>
          <Footer />
        </Providers>
        <div className="grain" aria-hidden="true" />
      </body>
    </html>
  );
}
