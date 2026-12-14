import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { loadQueue } from "@/lib/queue-data";
import { QueueStack } from "@/components/queue/queue-stack";
import { TrackOnMount } from "@/components/analytics";

export const metadata: Metadata = { title: "Review queue" };

export default async function QueuePage({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const user = await requireUser("/queue");
  const sp = await searchParams;
  const cards = await loadQueue(user.userId);
  return (
    <div className="space-y-5">
      {sp.welcome ? <TrackOnMount identify={user.userId} /> : null}
      <div>
        <h1 className="display text-4xl">Review queue</h1>
        <p className="text-muted">{cards.length ? `${cards.length} waiting on you.` : "Everything Plug drafts for you lands here."}</p>
      </div>
      <QueueStack cards={cards} />
    </div>
  );
}
