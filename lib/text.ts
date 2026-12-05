const HTML_TOKEN_PATTERN =
  /<br\s*\/?>|<[^>]+>|&(?:#[0-9]+|#x[0-9a-f]+|amp|lt|gt|quot|apos|nbsp|mdash|ndash|hellip|rarr|middot);/gi;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  rarr: "→",
  middot: "·",
};

function decodeEntity(token: string): string {
  const body = token.slice(1, -1);
  if (body.startsWith("#")) {
    const codePoint = /^#x/i.test(body) ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    // Leave NUL, out-of-range and surrogate references verbatim so output stays
    // well-formed and no control character reaches digest or card text.
    if (codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) return token;
    return String.fromCodePoint(codePoint);
  }
  return NAMED_ENTITIES[body.toLowerCase()] ?? token;
}

export function stripHtml(text: string): string {
  return text.replace(HTML_TOKEN_PATTERN, (token) => {
    if (token.slice(1, 3).toLowerCase() === "br") return "\n";
    if (/^<\/p\s*>$/i.test(token)) return "\n";
    if (token.startsWith("<")) return "";
    return decodeEntity(token);
  }).trim();
}

export function truncateSingleLine(text: string, maxChars: number): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxChars) return singleLine;
  let prefix = singleLine.slice(0, maxChars - 1);
  const before = prefix.charCodeAt(prefix.length - 1);
  const after = singleLine.charCodeAt(prefix.length);
  // Move the cutoff before the pair if it falls between its UTF-16 code units.
  if (before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff) {
    prefix = prefix.slice(0, -1);
  }
  return `${prefix}…`;
}
