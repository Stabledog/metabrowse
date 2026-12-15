// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { dropUrls, wireUrlDrop } from '../editor-drop.ts';

describe('dropUrls', () => {
  it('takes a bare URL', () => {
    expect(dropUrls('https://example.com/a')).toEqual(['https://example.com/a']);
  });

  it('unwraps the Windows .url format (mb#1)', () => {
    expect(dropUrls('[InternetShortcut]\r\nURL=https://example.com/a\r\n'))
      .toEqual(['https://example.com/a']);
  });

  it('takes a uri-list of several URLs, deduplicated', () => {
    expect(dropUrls('https://a.com/\nhttps://b.com/\nhttps://a.com/'))
      .toEqual(['https://a.com/', 'https://b.com/']);
  });

  it('strips [title](url) decoration', () => {
    expect(dropUrls('[Home](https://example.com/)')).toEqual(['https://example.com/']);
  });

  it('declines text that is more than URLs', () => {
    expect(dropUrls('see https://example.com/ for details')).toBeNull();
  });

  it('declines empty text', () => {
    expect(dropUrls('')).toBeNull();
  });
});

describe('wireUrlDrop', () => {
  function drop(container: HTMLElement, data: Record<string, string>): Event {
    const e = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'dataTransfer', { value: { getData: (t: string) => data[t] ?? '', files: [{}] } });
    container.dispatchEvent(e);
    return e;
  }

  it('inserts the URL from an Edge .url drop and stops the default drop', () => {
    const container = document.createElement('div');
    const inserted: string[] = [];
    wireUrlDrop(container, t => inserted.push(t));
    const e = drop(container, { 'text/plain': '[InternetShortcut]\r\nURL=https://example.com/a\r\n' });
    expect(inserted).toEqual(['https://example.com/a']);
    expect(e.defaultPrevented).toBe(true);
  });

  it('leaves non-URL drops to CodeMirror', () => {
    const container = document.createElement('div');
    const inserted: string[] = [];
    wireUrlDrop(container, t => inserted.push(t));
    const e = drop(container, { 'text/plain': 'just some words' });
    expect(inserted).toEqual([]);
    expect(e.defaultPrevented).toBe(false);
  });

  it('does nothing when veditor lacks insertLineBelowCursor', () => {
    const container = document.createElement('div');
    wireUrlDrop(container, undefined);
    expect(drop(container, { 'text/uri-list': 'https://example.com/' }).defaultPrevented).toBe(false);
  });
});
