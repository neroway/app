import type { Metadata } from "next";
import { PageHead } from "@/components/site/PageHead";
import { RouteProgressList } from "@/components/route/RouteProgress";

export const metadata: Metadata = { title: "Route progress" };

export default function RoutesPage() {
  return (
    <>
      <PageHead
        kicker="Route progress"
        title="Your routes."
        lead="Each route moves through seven states. This page follows each route this browser holds, step by step."
      />
      <div className="mx-auto max-w-[1440px] px-5 py-12 md:px-8 md:py-16">
        <RouteProgressList />
      </div>
    </>
  );
}
