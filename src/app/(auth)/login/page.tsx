import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const nextPath = typeof next === "string" ? next : "/";

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <section className="relative hidden overflow-hidden bg-cherry-700 text-cream-100 lg:flex lg:flex-col lg:justify-between lg:p-14">
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.14]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 20%, #fbf5ea 0, transparent 38%), repeating-linear-gradient(45deg, transparent 0 18px, rgb(251 245 234 / 0.35) 18px 19px)",
          }}
        />
        <Brand light className="relative" />
        <div className="relative max-w-md">
          <p className="font-serif text-4xl leading-[1.15] font-medium">
            Every table, every order, <em className="text-cherry-200">one calm screen.</em>
          </p>
          <p className="mt-5 text-[15px] leading-relaxed text-cream-200/90">
            QR ordering, a live kitchen display and effortless billing — built for cafés and restaurants across Karnataka.
          </p>
        </div>
        <p className="relative text-sm text-cream-300/80">Made in Davangere ☕</p>
      </section>

      {/* Form */}
      <section className="flex flex-col justify-center px-6 py-12 sm:px-14">
        <div className="mx-auto w-full max-w-sm">
          <Brand className="mb-10 lg:hidden" />
          <h1 className="font-serif text-3xl font-semibold text-ink-900">Welcome back</h1>
          <p className="mt-2 mb-8 text-[15px] text-muted-foreground">Sign in to manage your café.</p>
          <LoginForm next={nextPath} />
          <p className="mt-8 text-center text-sm text-muted-foreground">
            New to CafeOS?{" "}
            <Link href="/register" className="font-semibold text-primary underline-offset-4 hover:underline">
              Register your café
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
