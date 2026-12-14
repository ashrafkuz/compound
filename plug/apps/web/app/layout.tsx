import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { AnalyticsProvider } from "@/components/analytics";

const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-inter", display: "swap" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["800"], variable: "--font-jakarta", display: "swap" });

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
