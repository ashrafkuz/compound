import * as React from "react";
import { Text } from "@react-email/components";
import { BRAND, appUrl } from "../brand";
import { CtaButton, H1, Layout, P, SectionTitle } from "../components";

export function WelcomeEmail({ firstName, forwardingAddress, digestTime = "7:30am" }: { firstName: string; forwardingAddress: string; digestTime?: string }) {
  return (
    <Layout preview={`You're in, ${firstName}. Here's what Plug does tonight.`}>
      <H1>You're in, {firstName}.</H1>
      <P>Here's what happens next.</P>
      <SectionTitle>Tonight</SectionTitle>
      <P>Plug checks every program in the catalog against your profile, drops anything you aren't eligible for, and drafts what it can. Nothing gets sent unless your autopilot level allows it.</P>
      <P>Your first digest lands at {digestTime} with what it found, what's ready for your tap, and what closes this week.</P>
      <SectionTitle>Set up status tracking (2 minutes)</SectionTitle>
      <P>Forward recruiting emails to your private Plug address and your tracker moves on its own when a firm confirms, invites you to an assessment or an interview, or decides.</P>
      <Text style={{ fontFamily: "Menlo, Consolas, monospace", fontSize: 15, backgroundColor: BRAND.paper, border: `1px solid ${BRAND.gray300}`, borderRadius: 12, padding: "10px 12px", margin: "0 0 14px", color: BRAND.ink }}>{forwardingAddress}</Text>
      <P>In Gmail:</P>
      <ol style={{ margin: "0 0 14px", paddingLeft: 20, fontSize: 15, lineHeight: "22px", color: BRAND.ink }}>
        <li>Settings, then Forwarding and POP/IMAP. Add {forwardingAddress} as a forwarding address and confirm it.</li>
        <li>Create a filter with words like "application", "interview", "assessment" or "your candidacy".</li>
        <li>Choose "Forward it to" {forwardingAddress}. Leave "Skip the Inbox" off so you still see everything.</li>
      </ol>
      <P muted>Plug only reads what you forward, and raw emails are deleted after 90 days.</P>
      <CtaButton href={`${appUrl()}/queue`}>Open Plug</CtaButton>
    </Layout>
  );
}
