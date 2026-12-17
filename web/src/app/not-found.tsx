import Link from "next/link";

export const metadata = { title: "Page moved · Neroway" };

export default function NotFound() {
  return (
    <section className="mx-auto flex min-h-[78vh] max-w-[1440px] lg:min-h-svh flex-col justify-center px-5 pt-[120px] md:px-8">
      <span className="kicker text-[11px]">404</span>
      <h1 className="display mt-4 text-[56px] md:text-[96px]">Nothing at this address.</h1>
      <p className="mt-5 max-w-[520px] text-[17px] text-muted">The page you followed has moved. Every part of Neroway starts from the links below.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/" className="btn btn-light">
          Back to Neroway
        </Link>
        <Link href="/route/" className="btn btn-ghost">
          Start a route
        </Link>
      </div>
    </section>
  );
}
