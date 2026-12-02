const named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };

export function decodeHtml(value) {
  return value.replace(/&(amp|quot|apos|lt|gt|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/gi, (match, entity) => {
    const key = entity.toLowerCase();
    if (!key.startsWith('#')) return named[key];
    const code = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : match;
  });
}

export function openGraph(html) {
  const fields = new Map();
  const head = html.split(/<\/head\s*>/i, 1)[0];
  for (const [tag] of head.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const attrs = new Map([...tag.matchAll(/([a-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)]
      .map(([, name, quoted, single]) => [name.toLowerCase(), quoted ?? single]));
    const property = attrs.get('property');
    const content = attrs.get('content');
    if (property?.startsWith('og:') && content && !fields.has(property)) fields.set(property, decodeHtml(content));
  }
  return fields;
}
