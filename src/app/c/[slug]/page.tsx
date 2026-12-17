import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicCafePage } from "@/server/platform/public-cafe";
import { PublicCafe } from "./public-cafe";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/c/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const page = await publicCafePage(slug);
  if (!page) return { title: "Café not found" };
  return {
    title: `${page.cafe.name} · ${page.cafe.locality}, ${page.cafe.city}`,
    description: page.cafe.tagline ?? `Menu, photos and table reservations at ${page.cafe.name}.`,
    openGraph: { title: page.cafe.name, description: page.cafe.tagline ?? undefined, images: page.cafe.cover ? [page.cafe.cover] : undefined },
  };
}

export default async function CafePage({ params }: PageProps<"/c/[slug]">) {
  const { slug } = await params;
  const page = await publicCafePage(slug);
  if (!page) notFound();
  return <PublicCafe data={JSON.parse(JSON.stringify(page))} />;
}
