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
  const env = readEnv();
  const clientId = env.COMPOUND_OAUTH_CLIENT_ID || '';
  if (!clientId) {
    console.warn('\n[compound] COMPOUND_OAUTH_CLIENT_ID is not set. Sign-in will fail until you add it to extension/.env\n');
  }
  const manifest = readFileSync(resolve(root, 'manifest.base.json'), 'utf8').replace(
    '__COMPOUND_OAUTH_CLIENT_ID__',
    clientId || 'MISSING_CLIENT_ID.apps.googleusercontent.com',
  );
  mkdirSync(dist, { recursive: true });
  writeFileSync(resolve(dist, 'manifest.json'), manifest);
  cpSync(resolve(root, '../brand-kit/icons'), resolve(dist, 'icons'), { recursive: true });
}

rmSync(dist, { recursive: true, force: true });
writeStatic();

const watchOpt = watch ? {} : null;
await build({ root, configFile: resolve(root, 'vite.config.ts'), build: { watch: watchOpt } });
await build({
  root,
  configFile: false,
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
