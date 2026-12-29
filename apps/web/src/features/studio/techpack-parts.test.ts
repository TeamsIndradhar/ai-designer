// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { documentParts, onlyParts, pageList } from './techpack-parts';

const html = `<!doctype html><html><head><style>section{color:red}</style></head><body>
<section class="cover2"><h1>Shirt</h1></section>
<section><header><h2>Size chart — EU</h2></header><section>inner</section></section>
<section><h2>Bill of materials (BoM)</h2></section></body></html>`;

describe('printing part of a tech pack (ADR-131)', () => {
  it('names the parts', () => {
    expect(documentParts(html).map((p) => p.title)).toEqual([
      'Cover',
      'Size chart — EU',
      'Bill of materials (BoM)',
    ]);
  });

  it('keeps the chosen parts, their contents and the styles', () => {
    const out = onlyParts(html, new Set([1]));
    expect(documentParts(out).map((p) => p.title)).toEqual(['Size chart — EU']);
    expect(out).toContain('inner');
    expect(out).toContain('section{color:red}');
    expect(out).not.toContain('Shirt');
  });

  it('reads page numbers and refuses what is not in the document', () => {
    expect(pageList('1-3, 5', 6)).toEqual([1, 2, 3, 5]);
    expect(pageList('5, 2–3, 3', 6)).toEqual([2, 3, 5]);
    for (const bad of ['', '0', '7', '3-1', 'two', '1-9']) expect(pageList(bad, 6)).toBeNull();
  });
});
