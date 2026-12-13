const sizes = [16, 32, 48, 128] as const;

export async function setToolbarIcon(paused: boolean): Promise<void> {
  const prefix = paused ? 'icons/icon-paused-' : 'icons/icon-';
  const path = Object.fromEntries(sizes.map((s) => [s, `${prefix}${s}.png`]));
  await chrome.action.setIcon({ path });
  await chrome.action.setTitle({ title: paused ? 'Compound is paused' : 'Compound' });
}
