/** Editor view: loads veditor.web, fetches file, handles save. */


import { getFileContent, updateFileContent } from './github.ts';
import { setVeditorVersion } from './status-bar.ts';
import { escapeHtml, errorMessage, basename, contentPathFor } from './utils.ts';
import { APP_VERSION } from './version.ts';
import type { VEditorCallbacks } from './veditor.d.ts';
import { wireUrlDrop } from './editor-drop.ts';

// veditor base URL — must be set via VITE_VEDITOR_BASE at build time.
const VEDITOR_BASE = import.meta.env.VITE_VEDITOR_BASE as string | undefined;

// veditor API — populated on first use.
let veditor: typeof import('./veditor.d.ts') | null = null;
let veditorCssLoaded = false;
const CACHE_BUST = `v=${Date.now()}`;

export async function loadVeditor(): Promise<typeof import('./veditor.d.ts')> {
  if (veditor) return veditor;

  if (!VEDITOR_BASE) {
    throw new Error('VITE_VEDITOR_BASE not set at build time');
  }

  // Load CSS once
  if (!veditorCssLoaded) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `${VEDITOR_BASE}/veditor.css?${CACHE_BUST}`;
    document.head.appendChild(link);
    veditorCssLoaded = true;
  }

  veditor = await import(/* @vite-ignore */ `${VEDITOR_BASE}/veditor.js?${CACHE_BUST}`);
  if (veditor!.VERSION) setVeditorVersion(veditor!.VERSION);
  return veditor!;
}

/** Show a message in the editor header's status line. Errors stay until replaced; other messages clear after 2s. */
export function showEditorStatus(msg: string, isError = false): void {
  const el = document.getElementById('status-msg');
  if (!el) return;
  el.textContent = msg;
  el.className = isError ? 'error' : 'success';
  if (!isError) {
    setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, 2000);
  }
}

/**
 * Show metabrowse's version in the strip below the editor text, just right of
 * veditor's VIM/CUA toggle (which carries veditor's version). Call after createEditor.
 */
export function showAppVersion(container: HTMLElement): void {
  const badge = document.createElement('span');
  badge.className = 'editor-app-version';
  badge.textContent = `metabrowse v${APP_VERSION}`;
  container.appendChild(badge);
  const toggle = container.querySelector<HTMLElement>('.veditor-mode-toggle');
  if (toggle) badge.style.left = `${toggle.offsetLeft + toggle.offsetWidth + 8}px`;
}

function dirLabel(dirPath: string): string {
  if (!dirPath) return 'home';
  return basename(dirPath);
}

export interface PopOutDeps {
  framed: boolean;
  /** Saves the current buffer; false when nothing was saved. */
  save: () => Promise<boolean>;
  /** Opens the current edit URL in a new tab; null when blocked. */
  open: () => Window | null;
  /** Returns this frame to browsing. */
  leave: () => void;
  status: (msg: string, isError?: boolean) => void;
}

/**
 * Pop the editor out of the sidebar: save the current buffer, open it in a new
 * tab, then return the sidebar to browsing. Stays put when the save fails (the
 * status line already says why) or the tab is blocked. Returns whether it left.
 */
export async function popOutToTab(d: PopOutDeps): Promise<boolean> {
  if (!d.framed) {
    d.status('Already in a tab');
    return false;
  }
  if (!(await d.save())) return false;
  const tab = d.open();
  if (!tab) {
    d.status('Saved, but the new tab was blocked', true);
    return false;
  }
  tab.opener = null;
  d.leave();
  return true;
}

/**
 * The header's Save button: on a phone (no keyboard for :w or Ctrl+S) it is the
 * only visible way to save. Same as :w.
 */
export const SAVE_BUTTON_HTML =
  '<button type="button" class="editor-header-btn editor-save-btn" title="Save (:w)">Save</button>';

/** Wire the header's Save button to veditor's save. */
export function wireSaveButton(root: HTMLElement, save: () => unknown): void {
  root.querySelector('.editor-save-btn')?.addEventListener('click', () => { void save(); });
}

/** Show the editor for a given content path. */
export async function showEditor(
  target: HTMLElement,
  host: string,
  token: string,
  owner: string,
  repo: string,
  dirPath: string,
  contentPaths: string[],
): Promise<void> {
  const contentPath = contentPathFor(dirPath);
  /** In a sidebar (barouse or sidepod iframe) rather than a top-level tab. */
  const framed = window.parent !== window;

  target.innerHTML = `<div class="editor-loading">Loading editor...</div>`;

  // Load veditor + file in parallel
  let ved: typeof import('./veditor.d.ts');
  let content: string;
  let sha: string;

  try {
    const [v, file] = await Promise.all([
      loadVeditor(),
      // no-store: a just-popped-out tab must not read the pre-save copy from the HTTP cache.
      getFileContent(host, token, owner, repo, contentPath, { noStore: true }),
    ]);
    ved = v;
    content = file.content;
    sha = file.sha;
  } catch (err) {
    target.innerHTML = `
      <div class="editor-loading" style="flex-direction:column;gap:1rem;">
        <div style="color:#f38ba8;">Failed to load editor</div>
        <div style="font-size:0.85rem;">${escapeHtml(errorMessage(err))}</div>
      </div>
    `;
    return;
  }

  // Render editor UI
  target.innerHTML = `
    <div class="editor-screen">
      <header>
        <a class="filename" href="https://${escapeHtml(host)}/${escapeHtml(owner)}/${escapeHtml(repo)}/blob/main/${escapeHtml(contentPath)}" target="_blank" rel="noopener noreferrer">${escapeHtml(contentPath)}</a>
        <span id="status-msg"></span>
        ${SAVE_BUTTON_HTML}
        ${framed ? '<button type="button" class="editor-header-btn popout-btn" title="Save, open in a new tab, and return the sidebar to browsing (:popout)">⇱ Pop out</button>' : ''}
      </header>
      <div id="editor-container"></div>
    </div>
  `;

  const showStatus = showEditorStatus;

  function updateHeader(id: string): void {
    const path = contentPathFor(id);
    const el = target.querySelector<HTMLAnchorElement>('.filename');
    if (!el) return;
    el.textContent = path;
    el.href = `https://${host}/${owner}/${repo}/blob/main/${path}`;
  }

  function handleQuit(): void {
    const browseHash = dirPath ? `#/${dirPath}` : '#/';
    location.hash = browseHash;
  }

  let poppingOut = false;
  async function popOut(): Promise<void> {
    if (poppingOut) return;
    poppingOut = true;
    try {
      await popOutToTab({
        framed,
        save: () => ved.requestSave(),
        // onBufferSwitch keeps the hash on the buffer showing, so location.href is its edit URL.
        open: () => window.open(location.href, '_blank'),
        leave: handleQuit,
        status: showStatus,
      });
    } finally {
      poppingOut = false;
    }
  }

  // --- Multi-buffer callbacks (shared across all buffers) ---

  const documentList = contentPaths.map(p => ({ id: p, label: dirLabel(p) }));

  async function onListDocuments() {
    return documentList;
  }

  function makeBufferCallbacks(bufDirPath: string, initialSha: string, initialContent: string): VEditorCallbacks {
    let fileSha = initialSha;
    let originalContent = initialContent;
    const bufContentPath = contentPathFor(bufDirPath);

    return {
      onSave: async () => {
        const currentContent = ved.getEditorContent();
        if (currentContent === originalContent) {
          showStatus('No changes');
          return;
        }
        const filename = basename(bufContentPath);
        const message = `Update ${filename} via metabrowse editor`;
        try {
          showStatus('Saving...');
          const newSha = await updateFileContent(
            host, token, owner, repo, bufContentPath,
            currentContent, fileSha, message,
          );
          originalContent = currentContent;
          fileSha = newSha;
          showStatus('Saved');
        } catch (err) {
          showStatus(`Save failed: ${errorMessage(err)}`, true);
          return false; // not saved: veditor keeps the buffer dirty
        }
      },
      onQuit: handleQuit,
      onListDocuments,
      onLoadDocument,
      onBufferSwitch,
    };
  }

  async function onLoadDocument(id: string) {
    const path = contentPathFor(id);
    const file = await getFileContent(host, token, owner, repo, path, { noStore: true });
    return {
      content: file.content,
      label: dirLabel(id),
      callbacks: makeBufferCallbacks(id, file.sha, file.content),
    };
  }

  function onBufferSwitch(id: string, _label: string): void {
    updateHeader(id);
    const hash = id ? `#/edit/${id}` : '#/edit';
    history.replaceState(null, '', hash);
  }

  // --- Create editor with initial buffer ---

  const initialCallbacks = makeBufferCallbacks(dirPath, sha, content);

  wireSaveButton(target, () => ved.requestSave());
  target.querySelector('.popout-btn')?.addEventListener('click', () => { void popOut(); });

  const container = document.getElementById('editor-container')!;
  ved.createEditor(container, content, initialCallbacks, {
    storagePrefix: 'metabrowse',
    exCommands: { popout: () => { void popOut(); } },
    autoSaveMs: ved.getAutoSaveMs(),
    initialBufferId: dirPath,
    initialBufferLabel: dirLabel(dirPath),
  });
  wireUrlDrop(container, ved.insertLineBelowCursor);
  showAppVersion(container);
}
