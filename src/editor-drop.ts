/**
 * URL drops into the open editor (mb#1). Without this, CodeMirror's default
 * drop handler reads the .url *file* that Edge/Windows attaches to a link drag
 * and inserts its contents ("[InternetShortcut]\nURL=..."). Ported from
 * notehub.web's editor drop handler, which handles the same drop correctly.
 */

const MD_LINK_RE = /\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
const URL_RE = /https?:\/\/[^\s<>"')\]]+/g;
const SHORTCUT_RE = /^\s*\[InternetShortcut\]\s*\r?\nURL=(\S+)\s*$/i;

/**
 * The URLs a drop's text carries, in order and deduplicated, or null when the
 * text holds anything besides URLs (then the drop isn't ours to claim).
 * Accepts the Windows .url format and strips [title](url) decoration.
 */
export function dropUrls(text: string): string[] | null {
  const shortcut = text.match(SHORTCUT_RE);
  if (shortcut) text = shortcut[1];
  const bare = text.replace(MD_LINK_RE, '$2');
  if (bare.replace(URL_RE, '').trim() !== '') return null;
  const out: string[] = [];
  for (const m of bare.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?)]+$/, '');
    if (url && !out.includes(url)) out.push(url);
  }
  return out.length ? out : null;
}

/**
 * Claim URL-only drops on the editor container and insert each URL on its own
 * line below the cursor. Anything else falls through to CodeMirror's default.
 */
export function wireUrlDrop(
  container: HTMLElement,
  insertLineBelowCursor: ((text: string) => void) | undefined,
): void {
  // The deployed veditor may predate insertLineBelowCursor: leave drops alone.
  if (typeof insertLineBelowCursor !== 'function') return;
  container.addEventListener('drop', (e: DragEvent) => {
    const dt = e.dataTransfer;
    if (!dt) return;
    // Don't bail when dt.files is non-empty: Edge/Windows presents a link drag
    // as a .url file, while the text flavors still carry the URL.
    const urls = dropUrls(dt.getData('text/uri-list') || dt.getData('text/plain'));
    if (!urls) return;
    e.preventDefault();
    e.stopPropagation();
    for (const url of urls) insertLineBelowCursor(url);
  }, { capture: true });
}
