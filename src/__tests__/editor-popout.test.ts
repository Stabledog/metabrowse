import { describe, it, expect, vi } from 'vitest';
import { popOutToTab, type PopOutDeps } from '../editor.ts';

function deps(over: Partial<PopOutDeps> = {}) {
  const tab = { opener: {} } as unknown as Window;
  const calls: string[] = [];
  const d: PopOutDeps = {
    framed: true,
    save: vi.fn(async () => { calls.push('save'); return true; }),
    open: vi.fn(() => { calls.push('open'); return tab; }),
    leave: vi.fn(() => { calls.push('leave'); }),
    status: vi.fn(),
    ...over,
  };
  return { d, tab, calls };
}

describe('popOutToTab', () => {
  it('saves, then opens the tab, then returns the sidebar to browsing', async () => {
    const { d, tab, calls } = deps();
    expect(await popOutToTab(d)).toBe(true);
    expect(calls).toEqual(['save', 'open', 'leave']);
    expect(tab.opener).toBeNull();
  });

  it('stays in the editor when the save fails', async () => {
    const { d } = deps({ save: vi.fn(async () => false) });
    expect(await popOutToTab(d)).toBe(false);
    expect(d.open).not.toHaveBeenCalled();
    expect(d.leave).not.toHaveBeenCalled();
  });

  it('stays in the editor and says so when the tab is blocked', async () => {
    const { d } = deps({ open: vi.fn(() => null) });
    expect(await popOutToTab(d)).toBe(false);
    expect(d.leave).not.toHaveBeenCalled();
    expect(d.status).toHaveBeenCalledWith('Saved, but the new tab was blocked', true);
  });

  it('does nothing but explain when already in a top-level tab', async () => {
    const { d } = deps({ framed: false });
    expect(await popOutToTab(d)).toBe(false);
    expect(d.save).not.toHaveBeenCalled();
    expect(d.status).toHaveBeenCalledWith('Already in a tab');
  });
});
