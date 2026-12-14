import * as React from "react";
import { CtaButton, H1, Layout, P } from "../components";

export function MagicLinkEmail({ url, expiresMinutes = 15 }: { url: string; expiresMinutes?: number }) {
  return (
    <Layout preview="Your Plug sign-in link" reason="You're getting this because someone asked to sign in to Plug with this address.">
      <H1>Sign in to Plug</H1>
      <P>Tap the button to sign in. The link works once and expires in {expiresMinutes} minutes.</P>
      <CtaButton href={url}>Sign in</CtaButton>
      <P muted>If you didn't ask for this, you can ignore it. Nobody gets in without the link.</P>
    </Layout>
  );
}
