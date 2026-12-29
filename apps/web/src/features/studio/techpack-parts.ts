/**
 * Printing a part of a tech pack (ADR-131). A document is a list of `<section>`s, each starting on a
 * new page, so leaving some out gives a complete, shorter document.
 */

export interface DocumentPart {
  index: number;
  title: string;
}

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const sectionsOf = (doc: Document) =>
  [...doc.body.children].filter((el) => el.tagName === 'SECTION');

export function documentParts(html: string): DocumentPart[] {
  return sectionsOf(parse(html)).map((el, index) => ({
    index,
    title: el.classList.contains('cover2')
      ? 'Cover'
      : el.querySelector('h2')?.textContent?.trim() ||
        el.querySelector('h1')?.textContent?.trim() ||
        `Part ${index + 1}`,
  }));
}

/** The document with only these parts. */
export function onlyParts(html: string, keep: ReadonlySet<number>): string {
  const doc = parse(html);
  sectionsOf(doc).forEach((el, i) => {
    if (!keep.has(i)) el.remove();
  });
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

/** “1-3, 5” → [1, 2, 3, 5]; null when it is not a list of pages of the document. */
export function pageList(text: string, pages: number): number[] | null {
  const out = new Set<number>();
  const parts = text
    .split(/[,;]/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const p of parts) {
    const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(p);
    if (!m) return null;
    const from = Number(m[1]);
    const to = Number(m[2] ?? m[1]);
    if (from < 1 || to < from || to > pages) return null;
    for (let i = from; i <= to; i++) out.add(i);
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}
