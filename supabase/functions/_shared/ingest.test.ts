import { beforeEach, describe, expect, it } from 'vitest';
import type { Embedder } from './ai.ts';
import type { DriveFile } from './google.ts';
import { ingestFile, type IngestDeps } from './ingest.ts';
import { MemoryStore } from './memoryStore.test-helper.ts';

const body = Array.from({ length: 120 }, (_, i) => `pricing${i}`).join(' ');

class FakeEmbedder implements Embedder {
  model = 'fake';
  dimensions = 3;
  calls = 0;
  async embed(texts: string[]) {
    this.calls++;
    return { vectors: texts.map(() => [0.1, 0.2, 0.3]), tokens: texts.length * 100, costCents: 0.5 };
  }
}

function setup(file: Partial<DriveFile> = {}, text = body) {
  const store = new MemoryStore();
  const embedder = new FakeEmbedder();
  const state = {
    file: { id: 'file-1234567890', name: 'Pricing experiment', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2026-11-01T00:00:00Z', webViewLink: 'https://docs.google.com/document/d/x', ...file } as DriveFile,
    text,
  };
  const deps: IngestDeps = {
    store,
    embedder,
    budget: { userMonthlyCents: 100, globalMonthlyCents: 2000 },
    drive: { getFile: async () => state.file, readText: async () => ({ text: state.text, sections: [] }) },
  };
  return { store, embedder, state, deps, run: () => ingestFile('user-1', 'src-1', state.file.id, deps) };
}

describe('ingestFile', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it('indexes a new file with chunks, embeddings and a cost event', async () => {
    const r = await t.run();
    expect(r.status).toBe('indexed');
    expect(t.store.chunks).toHaveLength(1);
    expect(t.store.chunks[0]!.embedding).toEqual([0.1, 0.2, 0.3]);
    const ev = t.store.events.find((e) => e.type === 'indexed_file')!;
    expect(ev.cents).toBe(0.5);
    expect(JSON.stringify(ev.props)).not.toContain('pricing0'); // no document text in logs
  });

  it('skips a file whose modified time has not changed', async () => {
    await t.run();
    const r = await t.run();
    expect(r.status).toBe('unchanged');
    expect(t.embedder.calls).toBe(1);
  });

  it('skips re-embedding when the date changed but the words did not', async () => {
    await t.run();
    t.state.file = { ...t.state.file, modifiedTime: '2026-11-02T00:00:00Z', name: 'Pricing experiment v2' };
    t.state.text = `${body}\r\n`;
    const r = await t.run();
    expect(r.status).toBe('unchanged');
    expect(t.embedder.calls).toBe(1);
    expect([...t.store.docs.values()][0]!.name).toBe('Pricing experiment v2');
  });

  it('re-embeds and replaces chunks when the words change', async () => {
    await t.run();
    t.state.file = { ...t.state.file, modifiedTime: '2026-11-03T00:00:00Z' };
    t.state.text = `${body} with a new finding about the control group`;
    expect((await t.run()).status).toBe('indexed');
    expect(t.store.chunks).toHaveLength(1);
    expect(t.store.chunks[0]!.content).toContain('control group');
  });

  it('marks near-empty files without embedding', async () => {
    t = setup({}, 'Just a title');
    expect((await t.run()).status).toBe('empty');
    expect(t.embedder.calls).toBe(0);
  });

  it('skips unsupported, large and trashed files', async () => {
    for (const f of [{ mimeType: 'image/png' }, { size: String(11 * 1024 * 1024), mimeType: 'application/pdf' }, { trashed: true }]) {
      t = setup(f);
      expect((await t.run()).status).toBe('skipped');
      expect(t.embedder.calls).toBe(0);
    }
  });

  it('stops at the monthly budget', async () => {
    t.store.spend.set('user-1', 100);
    const r = await t.run();
    expect(r.status).toBe('budget');
    expect(t.embedder.calls).toBe(0);
  });

  it('stops for everyone at the global ceiling', async () => {
    t.store.spend.set(null, 2000);
    expect((await t.run()).status).toBe('budget');
    expect(t.store.events.some((e) => e.type === 'budget_global_reached')).toBe(true);
  });

  it('notes files shared by someone else', async () => {
    t = setup({ ownedByMe: false });
    await t.run();
    expect([...t.store.docs.values()][0]!.permissionNote).toMatch(/Shared with you/);
  });
});
