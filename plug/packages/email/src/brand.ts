/** Plug brand tokens for email (docs/05). Yellow is only ever a background with ink text. */
export const BRAND = {
  yellow: "#FFD60A",
  ink: "#111111",
  paper: "#FAF8F2",
  white: "#FFFFFF",
  gray600: "#5C5A55",
  gray300: "#D6D4CE",
  green: "#1F7A4D",
  red: "#B42318",
  blue: "#1D4ED8",
  font: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  display: "'Plus Jakarta Sans', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
} as const;

export function appUrl() {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

export function unsubscribeUrl() {
  return `${appUrl()}/settings?unsubscribe=1`;
}

export function postalAddress() {
  return process.env.POSTAL_ADDRESS ?? "Plug, 2150 Shattuck Ave, Berkeley, CA 94704";
}

export function inboundDomain() {
  return process.env.INBOUND_EMAIL_DOMAIN ?? "in.plug.example";
}
