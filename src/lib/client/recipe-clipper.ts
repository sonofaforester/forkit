import bookmarklet from './recipe-clipper.bookmark.js?raw';

export type RecipeClip = { sourceUrl: string; data?: string };

export function clipperAddress(origin: string) {
  const script = bookmarklet.trim().replace(/\r?\n\s*/g, ' ');
  return `javascript:void (${script})(${JSON.stringify(origin)})`;
}

export function readRecipeClip(link: URL): RecipeClip | undefined {
  const fragment = new URLSearchParams(link.hash.slice(1));
  const hasClip = link.hash.startsWith('#recipe-source=');
  const sourceUrl = hasClip ? fragment.get('recipe-source') : link.searchParams.get('import');
  const data = hasClip && link.hash.length <= 32001 ? fragment.get('recipe-data') : null;
  if (hasClip) link.hash = '';
  link.searchParams.delete('import');
  if (!sourceUrl || sourceUrl.length > 2000) return undefined;
  try {
    const source = new URL(sourceUrl);
    if (!/^https?:$/.test(source.protocol) || source.username || source.password) return undefined;
    return { sourceUrl, data: data || undefined };
  } catch { return undefined; }
}
