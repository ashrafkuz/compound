import * as React from "react";
import { Body, Container, Head, Hr, Html, Link, Preview, Section, Text } from "@react-email/components";
import { BRAND, appUrl, postalAddress, unsubscribeUrl } from "./brand";

export function Layout({ preview, children, reason }: { preview: string; children: React.ReactNode; reason?: string }) {
  return (
    <Html lang="en">
      <Head>
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: BRAND.paper, color: BRAND.ink, fontFamily: BRAND.font, margin: 0, padding: "24px 0" }}>
        <Container style={{ maxWidth: 560, margin: "0 auto", padding: "0 16px" }}>
          <Section style={{ padding: "8px 0 16px" }}>
            <table role="presentation" cellPadding={0} cellSpacing={0} style={{ borderCollapse: "collapse" }}>
              <tbody>
                <tr>
                  <td style={{ backgroundColor: BRAND.yellow, borderRadius: 8, width: 28, height: 22, textAlign: "center", fontSize: 12, fontWeight: 800, color: BRAND.ink, fontFamily: BRAND.display }}>{"\u00a0"}</td>
                  <td style={{ paddingLeft: 8, fontFamily: BRAND.display, fontWeight: 800, fontSize: 22, letterSpacing: "-0.02em", color: BRAND.ink }}>plug</td>
                </tr>
              </tbody>
            </table>
          </Section>
          <Section style={{ backgroundColor: BRAND.white, borderRadius: 20, border: `1px solid ${BRAND.gray300}`, padding: "24px 24px 8px" }}>{children}</Section>
          <Footer reason={reason} />
        </Container>
      </Body>
    </Html>
  );
}

export function Footer({ reason }: { reason?: string }) {
  return (
    <Section style={{ padding: "16px 4px", color: BRAND.gray600, fontSize: 12, lineHeight: "18px" }}>
      <Text style={{ margin: "0 0 6px", fontSize: 12, color: BRAND.gray600 }}>{reason ?? "You're getting this because you have a Plug account."}</Text>
      <Text style={{ margin: "0 0 6px", fontSize: 12, color: BRAND.gray600 }}>
        <Link href={unsubscribeUrl()} style={{ color: BRAND.blue }}>Unsubscribe or change your email settings</Link>
        {" · "}
        <Link href={`${appUrl()}/privacy`} style={{ color: BRAND.blue }}>Privacy</Link>
      </Text>
      <Text style={{ margin: 0, fontSize: 12, color: BRAND.gray600 }}>{postalAddress()}</Text>
    </Section>
  );
}

export function H1({ children }: { children: React.ReactNode }) {
  return <Text style={{ fontFamily: BRAND.display, fontWeight: 800, fontSize: 24, lineHeight: "30px", letterSpacing: "-0.02em", color: BRAND.ink, margin: "0 0 12px" }}>{children}</Text>;
}

export function P({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return <Text style={{ fontSize: 16, lineHeight: "24px", color: muted ? BRAND.gray600 : BRAND.ink, margin: "0 0 14px" }}>{children}</Text>;
}

/** Ink text on yellow: the only allowed yellow pairing on light backgrounds. */
export function CtaButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Section style={{ margin: "4px 0 20px" }}>
      <Link href={href} style={{ backgroundColor: BRAND.yellow, color: BRAND.ink, borderRadius: 12, padding: "12px 20px", fontWeight: 600, fontSize: 16, textDecoration: "none", display: "inline-block" }}>
        {children}
      </Link>
    </Section>
  );
}

export function Badge({ children }: { children: React.ReactNode }) {
  return <span style={{ backgroundColor: BRAND.yellow, color: BRAND.ink, borderRadius: 999, padding: "2px 8px", fontSize: 12, fontWeight: 600, marginLeft: 6 }}>{children}</span>;
}

export function SectionTitle({ children, count }: { children: React.ReactNode; count?: number }) {
  return (
    <>
      <Hr style={{ borderColor: BRAND.gray300, margin: "8px 0 16px" }} />
      <Text style={{ fontSize: 13, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", color: BRAND.gray600, margin: "0 0 8px" }}>
        {children}{count !== undefined ? ` (${count})` : ""}
      </Text>
    </>
  );
}
