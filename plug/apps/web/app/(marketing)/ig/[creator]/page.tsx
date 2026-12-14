import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Landing } from "@/components/landing";
import { cleanCode } from "@/lib/attribution";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Here's your plug" };

function displayName(slug: string) {
  return slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Creator landing page. Middleware stores the creator code and UTMs in a first-touch cookie. */
export default async function CreatorPage({ params }: { params: Promise<{ creator: string }> }) {
  const { creator } = await params;
  const code = cleanCode(creator);
  if (!code) notFound();
  return <Landing creatorName={displayName(code)} />;
}
