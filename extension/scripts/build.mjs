// Builds the extension into dist/. Usage: node scripts/build.mjs [--watch]
import { build } from 'vite';
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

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
  const manifest = JSON.stringify(JSON.parse(readFileSync(resolve(root, 'manifest.base.json'), 'utf8')), null, 2);
  mkdirSync(dist, { recursive: true });
  writeFileSync(resolve(dist, 'manifest.json'), manifest);
  cpSync(resolve(root, '../brand-kit/icons'), resolve(dist, 'icons'), { recursive: true });
  // DM Sans for the card on Google Docs (web_accessible_resources). SIL OFL.
  const fontDir = resolve(dirname(createRequire(import.meta.url).resolve('@fontsource/dm-sans/package.json')), 'files');
  mkdirSync(resolve(dist, 'fonts'), { recursive: true });
  for (const w of ['400', '500', '600']) {
    const name = `dm-sans-latin-${w}-normal.woff2`;
    cpSync(resolve(fontDir, name), resolve(dist, 'fonts', name));
  }
}

rmSync(dist, { recursive: true, force: true });
writeStatic();

// Where the backend lives, e.g. https://abcd.supabase.co/functions/v1/api. Not a secret.
// The deployed API. Not a secret: the server checks every caller's Google token.
const DEFAULT_API_URL = 'https://fwlxgryqeqgvawmbmwwt.supabase.co/functions/v1/api';
const apiUrl = (readEnv().COMPOUND_API_URL || DEFAULT_API_URL).replace(/\/+$/, '');

// Google "Web application" OAuth client ID used by launchWebAuthFlow. Not a secret (its secret stays on
// the server). Override with COMPOUND_WEB_CLIENT_ID in extension/.env or the environment.
const webClientId = readEnv().COMPOUND_WEB_CLIENT_ID || '984863570193-l9t8fb16rpol2ovla7vone2oibd6cnn2.apps.googleusercontent.com';
const define = { __COMPOUND_API_URL__: JSON.stringify(apiUrl), __COMPOUND_WEB_CLIENT_ID__: JSON.stringify(webClientId) };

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
