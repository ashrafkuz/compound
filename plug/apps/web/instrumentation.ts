/**
 * Load the repo-root .env into the server runtime (next.config.ts loads it for the build, but dev and
 * `next start` evaluate server code in a separate process). Real deployments set env vars directly.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./instrumentation-node");
}
