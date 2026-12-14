import * as React from "react";
import { render } from "@react-email/render";
import { inboundDomain } from "./brand";
import { AlertEmail } from "./templates/Alert";
import { DigestEmail } from "./templates/Digest";
import { MagicLinkEmail } from "./templates/MagicLink";
import { ReceiptEmail } from "./templates/Receipt";
import { WelcomeEmail } from "./templates/Welcome";
import type { AlertData, DigestData, ReceiptData, RenderedEmail } from "./types";

/** Product copy never uses em dashes (docs/05). Replace any that sneak in from data with a comma pause. */
export function noEmDash(s: string): string {
  return s.replace(/\s*—\s*/g, ", ").replace(/–/g, "-");
}

async function out(subject: string, el: React.ReactElement): Promise<RenderedEmail> {
  const html = await render(el);
  const text = await render(el, { plainText: true });
  return { subject: noEmDash(subject), html: noEmDash(html), text: noEmDash(text) };
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** "3 new programs, 2 sent, 1 needs you". Zero parts are dropped; all zero gets a calm line. */
export function digestSubject(d: DigestData): string {
  const needs = d.needsReview.count + d.needsYou.length;
  const parts = [
    d.newMatches.length ? plural(d.newMatches.length, "new program", "new programs") : null,
    d.submitted.length ? `${d.submitted.length} sent` : null,
    needs ? `${needs} need${needs === 1 ? "s" : ""} you` : null,
  ].filter(Boolean);
  if (parts.length) return parts.join(", ");
  if (d.closingSoon.length) return `${plural(d.closingSoon.length, "deadline", "deadlines")} this week`;
  if (d.opensSoon.length) return `${plural(d.opensSoon.length, "program opens", "programs open")} soon`;
  return "Nothing new today. Plug is still looking.";
}

export function renderMagicLink(args: { url: string; expiresMinutes?: number }) {
  return out("Your Plug sign-in link", <MagicLinkEmail {...args} />);
}

export function renderWelcome(args: { firstName: string; handle: string; digestTime?: string }) {
  const forwardingAddress = `${args.handle}@${inboundDomain()}`;
  return out("You're in. Here's what Plug does tonight", <WelcomeEmail firstName={args.firstName} forwardingAddress={forwardingAddress} digestTime={args.digestTime} />);
}

export function renderDigest(data: DigestData) {
  const subject = digestSubject(data);
  return out(subject, <DigestEmail data={data} headline={subject} />);
}

export function alertHeadline(d: AlertData) {
  if (d.kind === "program_opened") return `${d.firm}'s ${d.title} just opened`;
  if (d.kind === "interview") return `${d.firm} wants to interview you`;
  return `Update from ${d.firm}`;
}

export function renderAlert(data: AlertData) {
  const headline = alertHeadline(data);
  return out(headline, <AlertEmail data={data} headline={headline} />);
}

export function renderReceipt(data: ReceiptData) {
  return out(`Your Plug receipt: ${data.planName}`, <ReceiptEmail data={data} />);
}
