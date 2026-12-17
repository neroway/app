import { Hero } from "@/components/landing/Hero";
import { Marquee } from "@/components/landing/Marquee";
import { HowItMoves } from "@/components/landing/HowItMoves";
import { Intro } from "@/components/landing/Intro";
import { Faq } from "@/components/landing/Faq";
import { BootLog } from "@/components/landing/BootLog";
import { RouteRail } from "@/components/landing/RouteRail";
import {
  AppSection,
  BurnSection,
  Closing,
  ExchangesSection,
  KeysSection,
  ProofSection,
  QuantumSection,
  ScoreSection,
  StocksSection,
} from "@/components/landing/Sections";

export default function Home() {
  return (
    <>
      <BootLog />
      <RouteRail />
      <Hero />
      <Marquee />
      <Intro />
      <HowItMoves />
      <ScoreSection />
      <AppSection />
      <KeysSection />
      <QuantumSection />
      <StocksSection />
      <ExchangesSection />
      <BurnSection />
      <ProofSection />
      <Faq />
      <Closing />
    </>
  );
}
