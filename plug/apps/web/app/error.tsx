"use client";
import { Button } from "@plug/ui";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-start justify-center gap-4 px-5">
      <h1 className="display text-4xl">Something broke on our end</h1>
      <p className="text-muted">Nothing you did. Try again, and if it keeps happening, it&apos;s on our list.</p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
