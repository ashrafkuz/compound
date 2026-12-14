import * as React from "react";
import { Text } from "@react-email/components";
import { BRAND } from "../brand";
import { H1, Layout, P } from "../components";
import type { ReceiptData } from "../types";

function money(cents: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

function day(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function ReceiptEmail({ data }: { data: ReceiptData }) {
  const row = (k: string, v: string) => (
    <tr>
      <td style={{ padding: "6px 0", color: BRAND.gray600, fontSize: 15 }}>{k}</td>
      <td style={{ padding: "6px 0", textAlign: "right", fontSize: 15, color: BRAND.ink }}>{v}</td>
    </tr>
  );
  return (
    <Layout preview={`Receipt for your ${data.planName}`} reason="You're getting this receipt because you bought a Plug pass.">
      <H1>Thanks, {data.firstName}. You're set.</H1>
      <P>Your {data.planName} is active until {day(data.passEndsAt)}. It doesn't renew on its own.</P>
      <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} style={{ borderCollapse: "collapse", margin: "0 0 16px" }}>
        <tbody>
          {row("Plan", data.planName)}
          {row("Amount", money(data.amountCents, data.currency))}
          {row("Paid", day(data.paidAt))}
          {row("Pass ends", day(data.passEndsAt))}
          {row("Payment ID", data.paymentId)}
        </tbody>
      </table>
      <Text style={{ fontSize: 14, color: BRAND.gray600, margin: "0 0 14px" }}>Find-it-first guarantee: if your pass doesn't surface at least 3 eligible programs you hadn't seen, reply to this email for a full refund.</Text>
    </Layout>
  );
}
