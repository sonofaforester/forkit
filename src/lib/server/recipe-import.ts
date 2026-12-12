import { parseIngredients } from '$lib/domain/ingredients';
import type { RecipeContent } from '$lib/domain/model';
import { parseQuantity } from '$lib/domain/quantities';

const publishers = ['sallysbakingaddiction.com', 'allrecipes.com', 'seriouseats.com', 'budgetbytes.com', 'simplyrecipes.com', 'skinnytaste.com', 'recipetineats.com', 'cookieandkate.com', 'minimalistbaker.com', 'loveandlemons.com', 'bbcgoodfood.com', 'foodnetwork.com', 'kingarthurbaking.com', 'thekitchn.com'];

function urlForImport(raw: string, base?: string): URL {
  let url: URL;
  try { url = new URL(raw, base); } catch { throw new Error('Enter a valid recipe link.'); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !publishers.some((host) => url.hostname === host || url.hostname === `www.${host}`)) {
    throw new Error('This site is not supported for automatic import yet. You can save the link and add the recipe by hand.');
  }
  return url;
}

function clean(value: unknown): string {
  if (typeof value !== 'string') return '';
  const named: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', ndash: '–', mdash: '—' };
  return value.replace(/<[^>]*>/g, '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code.startsWith('#')) {
      const point = code[1]?.toLowerCase() === 'x' ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    }
    return named[code.toLowerCase()] ?? entity;
  }).trim();
}

type RecordValue = Record<string, unknown>;

function findRecipe(value: unknown): RecordValue | undefined {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findRecipe(entry);
      if (found) return found;
    }
    return undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  const object = value as RecordValue;
  const kinds = Array.isArray(object['@type']) ? object['@type'] : [object['@type']];
  if (kinds.some((kind) => typeof kind === 'string' && /(?:^|\/)Recipe$/.test(kind))) return object;
  return findRecipe(object['@graph']) ?? findRecipe(object.mainEntity);
}

function instructions(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(instructions);
  if (typeof value === 'string') return value.split(/(?:\r?\n|<br\s*\/?\s*>)/i).map(clean).filter(Boolean);
  if (!value || typeof value !== 'object') return [];
  const object = value as RecordValue;
  return instructions(object.itemListElement ?? object.text);
}

function duration(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  return match ? 60 * Number(match[1] ?? 0) + Number(match[2] ?? 0) + (Number(match[3] ?? 0) >= 30 ? 1 : 0) : null;
}

function image(value: unknown, base: string): string {
  if (Array.isArray(value)) return image(value[0], base);
  if (value && typeof value === 'object') return image((value as RecordValue).url, base);
  if (typeof value !== 'string') return '';
  try { const url = new URL(value, base); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; }
}

export function parseRecipePage(html: string, url: string): RecipeContent | null {
  const scripts = html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi);
  for (const [, data] of scripts) {
    let recipe: RecordValue | undefined;
    try { recipe = findRecipe(JSON.parse(data)); } catch { continue; }
    if (!recipe || !clean(recipe.name)) continue;
    const value = Array.isArray(recipe.recipeYield) ? recipe.recipeYield[0] : recipe.recipeYield;
    const yieldText = typeof value === 'number' ? String(value) : clean(value);
    const serves = /^(?:serves?\s+)?(\d+(?:\.\d+)?)(?:\s+servings?)?$/i.exec(yieldText);
    return { title: clean(recipe.name), description: clean(recipe.description), sourceUrl: url, imageUrl: image(recipe.image, url),
      servings: serves ? parseQuantity(serves[1]) : null, yieldText, prepMinutes: duration(recipe.prepTime), cookMinutes: duration(recipe.cookTime),
      ingredients: parseIngredients(Array.isArray(recipe.recipeIngredient) ? recipe.recipeIngredient.map(clean).join('\n') : clean(recipe.recipeIngredient)),
      steps: instructions(recipe.recipeInstructions), prepNotes: '' };
  }
  return null;
}

export async function fetchRecipe(raw: string): Promise<RecipeContent> {
  let url = urlForImport(raw);
  const signal = AbortSignal.timeout(7_000);
  for (let redirects = 0; redirects < 4; redirects += 1) {
    const response = await fetch(url, { redirect: 'manual', signal, headers: { Accept: 'text/html' } });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = urlForImport(location, url.href);
      continue;
    }
    if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/html')) throw new Error('The recipe page could not be opened.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let html = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1_750_000) { await reader.cancel(); throw new Error('The recipe page is too large to import.'); }
      html += decoder.decode(value, { stream: true });
    }
    const recipe = parseRecipePage(html + decoder.decode(), url.href);
    if (recipe) return recipe;
    throw new Error('No structured recipe was found. You can still add it by hand.');
  }
  throw new Error('The recipe page redirected too many times.');
}
