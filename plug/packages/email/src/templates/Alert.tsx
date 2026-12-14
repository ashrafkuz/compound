import * as React from "react";
import { CtaButton, H1, Layout, P } from "../components";
import type { AlertData } from "../types";

export function AlertEmail({ data, headline }: { data: AlertData; headline: string }) {
  return (
    <Layout preview={headline} reason="You're getting this because you turned on instant alerts in Plug.">
      <H1>{headline}</H1>
      <P>{data.detail}</P>
      <CtaButton href={data.url}>{data.kind === "program_opened" ? "See the program" : "Open your tracker"}</CtaButton>
    </Layout>
  );
}
