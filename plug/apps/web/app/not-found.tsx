import Link from "next/link";
import { PlugMark, buttonClasses } from "@plug/ui";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 px-5">
      <PlugMark size={48} />
      <h1 className="display text-4xl">Nothing here</h1>
      <p className="text-muted">That page doesn&apos;t exist, or it isn&apos;t yours to see.</p>
      <Link href="/" className={buttonClasses("primary", "md")}>Go home</Link>
    </main>
  );
}
