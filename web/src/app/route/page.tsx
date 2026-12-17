import type { Metadata } from "next";
import { PageHead } from "@/components/site/PageHead";
import { RouteBuilder } from "@/components/route/RouteBuilder";
import { SeedPanel } from "@/components/app/SeedPanel";

export const metadata: Metadata = { title: "Build a route" };

export default function RoutePage() {
  return (
    <>
      <PageHead
        kicker="Route builder"
        title={
          <>
            Build a route.
          </>
        }
        lead="Choose where the value comes from and where it lands. The score updates as you type, and the planner checks each address on its chain."
      />
      <div className="mx-auto grid max-w-[1440px] gap-6 px-5 py-12 md:px-8 md:py-16">
        <SeedPanel />
        <RouteBuilder />
      </div>
    </>
  );
}
