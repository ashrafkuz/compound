// Builds the extension into dist/. Usage: node scripts/build.mjs [--watch]
import { build } from 'vite';
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
const watch = process.argv.includes('--watch');

function readEnv() {
  const env = { ...process.env };
  const file = resolve(root, '.env');
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return env;
}

function writeStatic() {
  // The OAuth client ID in manifest.base.json is the trial project's. It is not a secret (it ships
  // in every copy of the extension). Set COMPOUND_OAUTH_CLIENT_ID to build against your own project.
  const env = readEnv();
  const parsed = JSON.parse(readFileSync(resolve(root, 'manifest.base.json'), 'utf8'));
  if (env.COMPOUND_OAUTH_CLIENT_ID) parsed.oauth2.client_id = env.COMPOUND_OAUTH_CLIENT_ID;
  const manifest = JSON.stringify(parsed, null, 2);
  mkdirSync(dist, { recursive: true });
  writeFileSync(resolve(dist, 'manifest.json'), manifest);
  cpSync(resolve(root, '../brand-kit/icons'), resolve(dist, 'icons'), { recursive: true });
}

rmSync(dist, { recursive: true, force: true });
writeStatic();

// Where the backend lives, e.g. https://abcd.supabase.co/functions/v1/api. Not a secret.
// The deployed API. Not a secret: the server checks every caller's Google token.
const DEFAULT_API_URL = 'https://fwlxgryqeqgvawmbmwwt.supabase.co/functions/v1/api';
const apiUrl = (readEnv().COMPOUND_API_URL || DEFAULT_API_URL).replace(/\/+$/, '');

const define = { __COMPOUND_API_URL__: JSON.stringify(apiUrl) };

const watchOpt = watch ? {} : null;
await build({ root, configFile: resolve(root, 'vite.config.ts'), define, build: { watch: watchOpt } });
await build({
  root,
  configFile: false,
  define,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    watch: watchOpt,
    lib: {
      entry: resolve(root, 'src/content/index.ts'),
      formats: ['iife'],
      name: 'CompoundContent',
      fileName: () => 'content.js',
    },
  },
});
if (!watch) console.log(`\n[compound] Built to ${dist}. Load it at chrome://extensions with "Load unpacked".`);
