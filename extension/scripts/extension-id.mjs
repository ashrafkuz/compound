// Prints the extension ID that Chrome derives from the "key" in manifest.base.json.
// Chrome takes the SHA-256 of the public key (DER), keeps the first 32 hex digits,
// and maps 0-9a-f to a-p.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export function extensionIdFromKey(base64Key) {
  const hex = createHash('sha256').update(Buffer.from(base64Key, 'base64')).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { key } = JSON.parse(readFileSync(resolve(root, 'manifest.base.json'), 'utf8'));
  console.log(extensionIdFromKey(key));
}
