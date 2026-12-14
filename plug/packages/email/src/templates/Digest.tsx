import * as React from "react";
import { Link, Text } from "@react-email/components";
import { BRAND, appUrl } from "../brand";
import { Badge, CtaButton, H1, Layout, P, SectionTitle } from "../components";
import type { DigestData, DigestItem } from "../types";

function Item({ item }: { item: DigestItem }) {
  return (
    <Text style={{ fontSize: 15, lineHeight: "22px", margin: "0 0 12px", color: BRAND.ink }}>
      <strong>{item.firm}</strong>: {item.cardUrl ? <Link href={item.cardUrl} style={{ color: BRAND.blue }}>{item.title}</Link> : item.title}
      {item.foundFirst ? <Badge>Found first</Badge> : null}
      {item.detail ? <><br /><span style={{ color: BRAND.gray600 }}>{item.detail}</span></> : null}
      {item.officialUrl ? <><br /><Link href={item.officialUrl} style={{ color: BRAND.blue, fontSize: 13 }}>Official page</Link></> : null}
    </Text>
  );
}

function Block({ title, items, count }: { title: string; items: DigestItem[]; count?: number }) {
  if (!items.length && !count) return null;
  return (
    <>
      <SectionTitle count={count ?? items.length}>{title}</SectionTitle>
      {items.map((it, i) => <Item key={i} item={it} />)}
    </>
  );
}

export function DigestEmail({ data, headline }: { data: DigestData; headline: string }) {
  const empty = !data.needsReview.count && !data.needsYou.length && !data.submitted.length && !data.newMatches.length && !data.opensSoon.length && !data.closingSoon.length && !data.statusChanges.length;
  return (
    <Layout preview={headline}>
      <H1>{headline}</H1>
      {empty ? <P>Nothing new since your last update. Plug is still looking.</P> : <P>Morning, {data.firstName}. Here's where things stand. Every program links to its official page, so you can check the details yourself.</P>}
      {data.needsReview.count ? (
        <>
          <Block title="Ready for your tap" items={data.needsReview.top} count={data.needsReview.count} />
          <CtaButton href={`${appUrl()}/queue`}>Review {data.needsReview.count === 1 ? "it" : `all ${data.needsReview.count}`}</CtaButton>
        </>
      ) : null}
      <Block title="Needs you" items={data.needsYou} />
      <Block title={data.frequency === "weekly" ? "Sent this week" : "Sent since yesterday"} items={data.submitted} />
      <Block title="New matches" items={data.newMatches} />
      <Block title="Opens soon" items={data.opensSoon} />
      <Block title="Closing in 7 days" items={data.closingSoon} />
      <Block title="Status changes" items={data.statusChanges} />
      <P muted>Dates come from each firm's own pages and past cycles. If something looks off, tell us and we'll fix it the same day.</P>
    </Layout>
  );
}
