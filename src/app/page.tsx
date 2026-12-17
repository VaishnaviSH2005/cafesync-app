import { ArrowRight, ChefHat, QrCode, Receipt } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { buttonVariants } from "@/components/ui/button";
import { getPrincipal } from "@/server/auth/guard";
import { homeFor } from "@/server/auth/page-guard";
import { cn } from "@/lib/utils";

const features = [
  { icon: QrCode, title: "Scan, order, pay", body: "Guests scan the table QR and order from a beautiful menu in English or ಕನ್ನಡ — no app, no login." },
  { icon: ChefHat, title: "A kitchen that keeps up", body: "Orders land on a live display with timers and sound the instant they're placed." },
  { icon: Receipt, title: "Bills without the busywork", body: "GST-ready bills, split payments and thermal printing straight from the counter." },
];

export default async function Home() {
  const principal = await getPrincipal();
  if (principal) redirect(homeFor(principal));

  return (
    <div className="flex min-h-screen flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
        <Brand />
        <nav className="flex items-center gap-2">
          <Link href="/login" className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
            Sign in
          </Link>
          <Link href="/register" className={cn(buttonVariants({ size: "sm" }))}>
            Register your café
          </Link>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 pt-16 pb-24 sm:pt-24">
        <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-cherry-200 bg-cherry-50 px-3.5 py-1 text-[13px] font-semibold text-cherry-700">
          <span className="size-1.5 rounded-full bg-cherry-600" /> Built for cafés in Davangere & beyond
        </p>
        <h1 className="max-w-3xl font-serif text-5xl leading-[1.08] font-semibold text-ink-900 sm:text-6xl">
          Run your café like the <em className="text-primary not-italic">best one in town.</em>
        </h1>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
          CafeOS gives you QR table ordering, a live kitchen display, GST billing and reports — all in one warm, simple
          dashboard.
        </p>
        <div className="mt-9 flex flex-wrap gap-3">
          <Link href="/register" className={cn(buttonVariants({ size: "lg" }))}>
            Get started free <ArrowRight />
          </Link>
          <Link href="/login" className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
            Sign in
          </Link>
        </div>

        <ul className="mt-20 grid gap-5 sm:grid-cols-3">
          {features.map(({ icon: Icon, title, body }) => (
            <li key={title} className="rounded-xl border bg-card p-6 shadow-card">
              <span className="mb-4 flex size-10 items-center justify-center rounded-lg bg-cherry-50 text-primary">
                <Icon className="size-5" />
              </span>
              <h2 className="font-serif text-xl font-semibold">{title}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{body}</p>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
