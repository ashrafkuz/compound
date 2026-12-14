import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import { loadEnvConfig } from "@next/env";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");

// One .env at the repo root for every app.
loadEnvConfig(repoRoot, process.env.NODE_ENV !== "production");

/**
 * Sibling packages built by other workstreams may not exist yet. If a package has no source, alias it to
 * a stub so the web app still builds; lib/integrations.ts falls back gracefully at runtime.
 */
const optionalPackages = ["humanizer", "email"] as const;
const aliases: Record<string, string> = {};
for (const p of optionalPackages) {
  if (!existsSync(join(repoRoot, "packages", p, "src", "index.ts"))) aliases[`@plug/${p}$`] = join(here, "lib", "stubs", `${p}.ts`);
}

// File tracing must start at the git checkout root. Plug lives in a subfolder of its repo, and Vercel
// lays out the build relative to the checkout, so tracing from plug/ packages the server under the wrong path.
function gitRoot(from: string): string {
  for (let d = from; ; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) return d;
    if (dirname(d) === d) return from;
  }
}
const tracingRoot = process.env.VERCEL ? resolve(repoRoot, "..") : gitRoot(repoRoot);

const isDev = process.env.NODE_ENV !== "production";
const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${posthogHost} https://*.posthog.com${isDev ? " ws: wss:" : ""}`,
  "frame-ancestors 'none'",
  "form-action 'self' https://checkout.stripe.com",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@plug/core", "@plug/db", "@plug/ui", "@plug/humanizer", "@plug/email", "@plug/ats", "@plug/sources"],
  serverExternalPackages: ["postgres", "pg-boss", "playwright", "playwright-core", "@anthropic-ai/sdk", "unpdf", "mammoth", "stripe"],
  outputFileTracingRoot: tracingRoot,
  // Types are checked by scripts/typecheck.mjs (run by `pnpm build`), which fails on any web/ui error.
  typescript: { tsconfigPath: "tsconfig.json", ignoreBuildErrors: false },
  eslint: { ignoreDuringBuilds: true },
  experimental: { serverActions: { bodySizeLimit: "8mb" } },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  webpack(cfg) {
    cfg.resolve = cfg.resolve ?? {};
    cfg.resolve.alias = { ...(cfg.resolve.alias ?? {}), ...aliases };
    // Packages are consumed from TS source with extensionless relative imports.
    cfg.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"], ...(cfg.resolve.extensionAlias ?? {}) };
    return cfg;
  },
};

export default config;
