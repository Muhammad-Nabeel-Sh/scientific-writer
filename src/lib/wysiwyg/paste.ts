/**
 * Pasting from Word, Google Docs and web pages (UE11): the clipboard HTML is
 * cleaned before the editor reads it with the schema's parse rules —
 *  - Word's conditional comments, <o:p>, <style>, <meta>, <xml> go
 *  - Word's "lists" (paragraphs with mso-list and a typed number or bullet)
 *    become real <ul>/<ol>
 *  - a paragraph whose Word style (its class) has the name of one of the
 *    layout's paragraph styles keeps that style (data-wp-style)
 * Fonts, sizes and colours are dropped by the schema (it has no mark for
 * them); bold and italic are read from <b>/<i> or font-weight/font-style
 * (schema.ts), headings, lists, quotes, tables and links are kept.
 */

const LIST_ITEM = /mso-list:\s*l(\d+)\s+level(\d+)/i;

/** Word's list marker text: is it a number (ordered) or a bullet? */
function orderedMarker(text: string): boolean {
  return /^\s*([0-9٠-٩]+|[a-zA-Z]|[أ-ي]|[ivxlcdmIVXLCDM]+)[.)\-]/.test(text);
}

function wordLists(doc: Document): void {
  const paras = [...doc.querySelectorAll('p')].filter((p) => LIST_ITEM.test(p.getAttribute('style') ?? ''));
  let list: HTMLElement | null = null;
  let last: Element | null = null;
  for (const p of paras) {
    // the typed marker ("1." or "·") sits in a span marked mso-list:Ignore
    const ignore = [...p.querySelectorAll('span')].find((s) => /mso-list:\s*ignore/i.test(s.getAttribute('style') ?? ''));
    const marker = ignore?.textContent ?? '';
    ignore?.remove();
    const tag = orderedMarker(marker) ? 'ol' : 'ul';
    const li = doc.createElement('li');
    li.innerHTML = p.innerHTML;
    // a new list unless this paragraph follows the previous item directly
    if (!list || last?.nextElementSibling !== p || list.tagName.toLowerCase() !== tag) {
      list = doc.createElement(tag);
      p.before(list);
    }
    list.appendChild(li);
    last = p;
    // keep `last` pointing at where the next item would be: the list itself stands where p was
    p.remove();
    last = list;
  }
}

/**
 * Clean clipboard HTML for the editor. `styles` are the layout's paragraph
 * styles: a Word paragraph style with the same name or label is kept.
 */
export function cleanPastedHtml(html: string, styles: { name: string; label: string }[] = []): string {
  // Word's conditional comments wrap list markers and VML
  const stripped = html
    .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?o:p[^>]*>/gi, '');
  const doc = new DOMParser().parseFromString(stripped, 'text/html');
  doc.querySelectorAll('style, meta, link, xml, script, title').forEach((e) => e.remove());
  wordLists(doc);
  // a table cell holds one line (pipe tables): paragraphs inside cells are unwrapped
  doc.querySelectorAll('td, th').forEach((cell) => {
    const blocks = [...cell.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6, li')];
    blocks.forEach((b, i) => {
      const frag = doc.createDocumentFragment();
      if (i > 0) frag.appendChild(doc.createTextNode(' '));
      while (b.firstChild) frag.appendChild(b.firstChild);
      b.replaceWith(frag);
    });
    cell.querySelectorAll('ul, ol, br').forEach((e) => e.replaceWith(doc.createTextNode(' ')));
  });
  if (styles.length) {
    const norm = (n: string) => n.replace(/[\s_-]+/g, '').toLowerCase();
    const byName = new Map<string, string>();
    for (const s of styles) {
      byName.set(norm(s.label), s.name);
      byName.set(norm(s.name), s.name);
    }
    doc.querySelectorAll('p[class], div[class]').forEach((el) => {
      for (const cls of el.className.split(/\s+/)) {
        const name = byName.get(norm(cls));
        if (name) {
          el.setAttribute('data-wp-style', name);
          break;
        }
      }
    });
  }
  return doc.body.innerHTML;
}
