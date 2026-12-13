import { describe, expect, it } from 'vitest';
import { DRIVE_SCOPE, EMAIL_SCOPE, hasRequiredScopes } from '../background/auth';
import { docIdFromUrl } from '../shared/googleDoc';
// @ts-expect-error plain JS build helper
import { extensionIdFromKey } from '../../scripts/extension-id.mjs';
import manifest from '../../manifest.base.json';

describe('hasRequiredScopes', () => {
  it('accepts a grant with Drive and email', () => {
    expect(hasRequiredScopes(['openid', EMAIL_SCOPE, DRIVE_SCOPE])).toBe(true);
  });
  it('rejects a grant where the student unticked Drive', () => {
    expect(hasRequiredScopes(['openid', EMAIL_SCOPE])).toBe(false);
  });
  it('treats a missing list as granted (older Chrome)', () => {
    expect(hasRequiredScopes(undefined)).toBe(true);
  });
});

describe('docIdFromUrl', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  it('reads the ID from an editor URL', () => {
    expect(docIdFromUrl(`https://docs.google.com/document/d/${id}/edit`)).toBe(id);
  });
  it('handles multi-account URLs', () => {
    expect(docIdFromUrl(`https://docs.google.com/document/u/1/d/${id}/edit#heading=h.1`)).toBe(id);
  });
  it('ignores the Docs home page and other sites', () => {
    expect(docIdFromUrl('https://docs.google.com/document/u/0/')).toBeNull();
    expect(docIdFromUrl(`https://example.com/document/d/${id}/edit`)).toBeNull();
    expect(docIdFromUrl('not a url')).toBeNull();
  });
});

describe('manifest', () => {
  it('pins the extension ID with a key', () => {
    expect(extensionIdFromKey(manifest.key)).toBe('bjaglgnbdhehinkophjalcihimeofann');
  });
  it('asks only for read-only Drive access', () => {
    expect(manifest.oauth2.scopes).toContain(DRIVE_SCOPE);
    expect(manifest.oauth2.scopes.some((s: string) => s.includes('auth/drive') && s !== DRIVE_SCOPE)).toBe(false);
  });
});
