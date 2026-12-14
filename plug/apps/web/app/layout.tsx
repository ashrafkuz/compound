import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { AnalyticsProvider } from "@/components/analytics";

// Self-hosted (OFL, see app/fonts/OFL.txt) so builds never depend on fetching Google Fonts.
const inter = localFont({
  src: [
    { path: "./fonts/inter-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/inter-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/inter-latin-600-normal.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-inter",
  display: "swap",
});
const jakarta = localFont({
  src: [{ path: "./fonts/plus-jakarta-sans-latin-800-normal.woff2", weight: "800", style: "normal" }],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
  title: { default: "Plug: your plug for internships", template: "%s | Plug" },
  description: "Plug finds every internship, early insight and diversity program you qualify for, drafts the applications in your voice, and tracks all of it.",
  applicationName: "Plug",
  appleWebApp: { capable: true, title: "Plug", statusBarStyle: "default" },
  icons: { apple: "/icons/180" },
};

export const viewport: Viewport = {
  themeColor: "#FAF8F2",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jakarta.variable}`}>
      <body className="bg-paper text-ink antialiased">
        <AnalyticsProvider posthogKey={process.env.NEXT_PUBLIC_POSTHOG_KEY ?? ""} posthogHost={process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com"}>
          {children}
        </AnalyticsProvider>
      </body>
    </html>
  );
}
