// Markdown that the forge renders, per DSK-067. Desk adds no Markdown library.

const TRAILING_SLASHES = /\/+$/u;

/**
 * The forge's Markdown API links a bare `#12` to `<forge>/issues/12`, without the repository. Desk points those links at
 * the repository of the text, so they open the right issue.
 */
export function fixIssueLinks(html: string, webUrl: string, org: string, repo: string): string {
  const base = webUrl.replace(TRAILING_SLASHES, "");
  return html.replaceAll(`href="${base}/issues/`, `href="${base}/${org}/${repo}/issues/`);
}

/** Plain text as HTML, for the design data, which has no forge to render it. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
