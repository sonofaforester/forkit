export const maxRecipeLinks = 100;

export function recipeLinkKey(input: string): string | null {
  try {
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || input.length > 2_000) return null;
    url.hash = '';
    return url.href;
  } catch { return null; }
}

export function parseRecipeLinks(text: string): { input: string; url: string | null }[] {
  const seen = new Set<string>();
  const links: { input: string; url: string | null }[] = [];
  for (const line of text.split(/\r\n?|\n/)) {
    const input = line.trim();
    if (!input) continue;
    const key = recipeLinkKey(input);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    links.push({ input, url: key ? input : null });
  }
  return links;
}
