import type { Metadata } from "next";
import { Landing } from "@/components/landing";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Here's your plug" };

/** Default Instagram landing page. Middleware stores the code "plug-ig" and any UTMs. */
export default function IgPage() {
  return <Landing />;
}
