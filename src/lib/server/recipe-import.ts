import { categoryLengthLimit, recipeCategories } from '../domain/recipe-categories.ts';
import { parseIngredients } from '../domain/ingredients.ts';
import type { RecipeContent } from '../domain/model.ts';
import type { RecipeNutrition } from '../domain/nutrition.ts';
import { multiply, parseQuantity, type Quantity } from '../domain/quantities.ts';
import { recipeFromText } from '../domain/recipe-text.ts';

const publishers = [
  'allrecipes.com', 'bbcgoodfood.com', 'bonappetit.com', 'budgetbytes.com', 'cookieandkate.com', 'delish.com',
  'food.com', 'foodandwine.com', 'foodnetwork.com', 'goodhousekeeping.com', 'kingarthurbaking.com',
  'loveandlemons.com', 'minimalistbaker.com', 'natashaskitchen.com', 'recipetineats.com', 'sallysbakingaddiction.com',
  'seriouseats.com', 'simplyrecipes.com', 'skinnytaste.com', 'southernliving.com', 'spendwithpennies.com',
  'sugarspunrun.com', 'tasteofhome.com', 'tastesbetterfromscratch.com', 'tastingtable.com', 'thekitchn.com', 'thepioneerwoman.com'
];
const social = ['instagram.com', 'tiktok.com', 'youtube.com', 'youtu.be'];

function matchesHost(hostname: string, candidates: string[]) {
  return candidates.some((host) => hostname === host || hostname === `www.${host}` || (host === 'tiktok.com' && hostname === 'vm.tiktok.com'));
}

function urlForImport(raw: string, base?: string): URL {
  let url: URL;
  try { url = new URL(raw, base); } catch { throw new Error('Enter a valid recipe link.'); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !matchesHost(url.hostname, [...publishers, ...social])) {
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
const candidateLimit = 20;

function* recipeNodes(value: unknown, depth = 0): Generator<RecordValue> {
  if (depth > 24) return;
  if (Array.isArray(value)) {
    for (const entry of value) yield* recipeNodes(entry, depth + 1);
    return;
  }
  if (!value || typeof value !== 'object') return;
  const object = value as RecordValue;
  const kinds = Array.isArray(object['@type']) ? object['@type'] : [object['@type']];
  if (kinds.some((kind) => typeof kind === 'string' && /(?:^|\/)Recipe$/.test(kind))) yield object;
  for (const child of [object['@graph'], object.mainEntity, object.itemListElement, object.item]) yield* recipeNodes(child, depth + 1);
}

function instructions(value: unknown, depth = 0): string[] {
  if (depth > 24) return [];
  if (Array.isArray(value)) return value.flatMap((entry) => instructions(entry, depth + 1));
  if (typeof value === 'string') return value.split(/(?:\r?\n|<br\s*\/?\s*>)/i).map(clean).filter(Boolean);
  if (!value || typeof value !== 'object') return [];
  const object = value as RecordValue;
  return instructions(object.itemListElement ?? object.text, depth + 1);
}

function duration(value: unknown): number | null {
  const label = clean(value);
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(label)
    ?? /^(?:(\d+)\s*(?:hours?|hrs?|h)\s*)?(?:(\d+)\s*(?:minutes?|mins?|m)\s*)?(?:(\d+)\s*(?:seconds?|secs?|s))?$/i.exec(label);
  if (!match?.slice(1).some((part) => part !== undefined)) return null;
  const minutes = 60 * Number(match[1] ?? 0) + Number(match[2] ?? 0) + (Number(match[3] ?? 0) >= 30 ? 1 : 0);
  return Number.isSafeInteger(minutes) ? minutes : null;
}

function yieldCount(label: string): Quantity | null {
  const match = /^(?:(?:serves?|makes|yields?)\s+)?(\d+(?:\.\d+)?)(?:\s+(servings?|portions?|dozen))?$/i.exec(label);
  const amount = match ? parseQuantity(match[1]) : null;
  if (!amount?.numerator) return null;
  return match?.[2]?.toLowerCase() === 'dozen' ? multiply(amount, { numerator: 12, denominator: 1 }) : amount;
}

function image(value: unknown, base: string, depth = 0): string {
  if (depth > 24) return '';
  if (Array.isArray(value)) return image(value[0], base, depth + 1);
  if (value && typeof value === 'object') return image((value as RecordValue).url, base, depth + 1);
  if (typeof value !== 'string') return '';
  try { const url = new URL(value, base || undefined); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; }
}

function nutrition(value: unknown, url: string): RecipeNutrition | null {
  if (!value || typeof value !== 'object') return null;
  const object = value as RecordValue;
  const parse = (input: unknown, unit: RegExp) => {
    if (typeof input === 'number' && Number.isFinite(input) && input >= 0) return input;
    const match = unit.exec(clean(input));
    return match ? Number(match[1]) : null;
  };
  const calories = parse(object.calories, /^(\d+(?:\.\d+)?)\s*(?:kcal|calories?)?$/i);
  const protein = parse(object.proteinContent, /^(\d+(?:\.\d+)?)\s*g?$/i);
  const carbs = parse(object.carbohydrateContent, /^(\d+(?:\.\d+)?)\s*g?$/i);
  const fat = parse(object.fatContent, /^(\d+(?:\.\d+)?)\s*g?$/i);
  return calories === null || protein === null || carbs === null || fat === null ? null : { calories, protein, carbs, fat, source: url ? new URL(url).hostname : 'Imported recipe' };
}

function pageMetadata(html: string) {
  const metadata = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\s+[^>]*>/gi)) {
    const property = /(?:\sproperty|\sname)=["'](og:title|og:site_name|og:description|description)["']/i.exec(tag)?.[1].toLowerCase();
    const value = /\scontent=(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (property && value) metadata.set(property, clean(value[1] ?? value[2]));
  }
  return metadata;
}

function plainTitle(value: string) { return value.toLowerCase().replace(/\s+/g, ' ').trim(); }

function withoutPublisher(title: string, publisher: string) {
  const parts = /^(.*)\s+[|–—-]\s+(.+)$/.exec(title);
  if (!parts) return title;
  const suffix = plainTitle(parts[2]);
  return suffix === publisher || (suffix.length >= 6 && publisher.startsWith(suffix)) ? parts[1].trim() : title;
}

function visibleRecipeTitle(html: string, title: string) {
  const documentTitle = clean(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1]);
  if (plainTitle(documentTitle) !== plainTitle(title)) return title;
  const metadata = pageMetadata(html);
  const publisher = plainTitle(metadata.get('og:site_name') ?? '');
  if (!publisher || withoutPublisher(documentTitle, publisher) === documentTitle) return title;
  const headings = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)].map(([, value]) => clean(value));
  const socialTitle = withoutPublisher(metadata.get('og:title') ?? '', publisher);
  return headings.length === 1 && headings[0] && headings[0].length <= 250 && plainTitle(headings[0]) === plainTitle(socialTitle) ? headings[0] : title;
}

function hasClass(attributes: string, name: string) {
  const match = /\sclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attributes);
  return (match?.[1] ?? match?.[2] ?? '').split(/\s+/).includes(name);
}

function tasteOfHomeSteps(html: string) {
  const cards = [...html.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section\s*>/gi)]
    .filter(([, attributes]) => hasClass(attributes, 'recipe-card-wrap'));
  if (cards.length !== 1) return;
  const directions = [...cards[0][2].matchAll(/<ol\b([^>]*)>([\s\S]*?)<\/ol\s*>/gi)]
    .filter(([, attributes]) => hasClass(attributes, 'directions-list'));
  if (directions.length !== 1) return;
  const list = directions[0][2];
  const stepPattern = /<li\b([^>]*)>([\s\S]*?)<\/li\s*>/gi;
  const items = [...list.matchAll(stepPattern)];
  if (!items.length || /<\/?li\b/i.test(list.replace(stepPattern, ''))) return;
  const steps: string[] = [];
  for (const [, attributes, body] of items) {
    const number = /<span\b([^>]*)>\s*(\d+)\s*<\/span\s*>/i.exec(body);
    if (!hasClass(attributes, 'direction-step') || !number || !hasClass(number[1], 'step-number') || Number(number[2]) !== steps.length + 1) return;
    const text = clean(body.replace(number[0], '').replace(/<\/?(?:p|div|br)\b[^>]*>/gi, ' ')).replace(/\s+/g, ' ');
    if (!text) return;
    steps.push(text);
  }
  return steps;
}

export function parseRecipePage(html: string, url: string, sourceUrl = url): RecipeContent[] {
  const byContent = new Map<string, RecipeContent>();
  const scripts = html.matchAll(/<script\b[^>]*\s+type\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json(?=[\s>]))[^>]*>([\s\S]*?)<\/script\s*>/gi);
  for (const [, data] of scripts) {
    for (const recipe of parseRecipeJson(data, url, sourceUrl)) {
      const key = candidateKey(recipe);
      if (!byContent.has(key)) byContent.set(key, recipe);
      if (byContent.size === candidateLimit) return [...byContent.values()];
    }
  }
  if (byContent.size) {
    const recipes = [...byContent.values()];
    if (recipes.length === 1) {
      const recipe = recipes[0];
      recipe.title = visibleRecipeTitle(html, recipe.title);
      if (URL.canParse(url) && matchesHost(new URL(url).hostname, ['tasteofhome.com'])) {
        recipe.steps = tasteOfHomeSteps(html) ?? recipe.steps;
      }
    }
    return recipes;
  }
  if (url && matchesHost(new URL(url).hostname, social)) {
    const metadata = pageMetadata(html);
    const caption = metadata.get('og:description') || metadata.get('description');
    if (caption) {
      const title = metadata.get('og:title');
      const result = recipeFromText(title ? `${title}\n${caption}` : caption, sourceUrl);
      if (result.title && result.ingredients.length && result.steps.length) return [result];
    }
  }
  return [];
}

function candidateKey({ title, ingredients, steps }: RecipeContent) {
  return JSON.stringify([title, ingredients.map(({ original, section }) => [section, original]), steps]);
}

export function parseRecipeJson(data: string, url = '', sourceUrl = url): RecipeContent[] {
  let document: unknown;
  try { document = JSON.parse(data); } catch { return []; }
  const byContent = new Map<string, RecipeContent>();
  for (const node of recipeNodes(document)) {
    const title = clean(node.name);
    if (!title) continue;
    const recipe = recipeContent(node, title, url, sourceUrl);
    const key = candidateKey(recipe);
    if (!byContent.has(key)) byContent.set(key, recipe);
    if (byContent.size === candidateLimit) break;
  }
  return [...byContent.values()];
}

function categoryText(value: unknown) {
  const values = Array.isArray(value) ? value : [value];
  return values.map(clean).find(Boolean)?.slice(0, categoryLengthLimit);
}

function recipeContent(recipe: RecordValue, title: string, url: string, sourceUrl: string): RecipeContent {
  const yields = (Array.isArray(recipe.recipeYield) ? recipe.recipeYield : [recipe.recipeYield])
    .map((value) => typeof value === 'number' && Number.isFinite(value) ? String(value) : clean(value)).filter(Boolean);
  const yieldText = yields.find((value) => !/^\d+(?:\.\d+)?$/.test(value)) ?? yields[0] ?? '';
  const servings = yields.map(yieldCount).find((count) => count !== null) ?? null;
  return { title, description: clean(recipe.description), sourceUrl, imageUrl: image(recipe.image, url),
    servings, yieldText, prepMinutes: duration(recipe.prepTime), cookMinutes: duration(recipe.cookTime), totalMinutes: duration(recipe.totalTime),
    ingredients: parseIngredients(Array.isArray(recipe.recipeIngredient) ? recipe.recipeIngredient.map(clean).join('\n') : clean(recipe.recipeIngredient)),
    steps: instructions(recipe.recipeInstructions), prepNotes: instructions(recipe.recipeNotes).join('\n'), nutrition: nutrition(recipe.nutrition, url),
    categories: recipeCategories({ course: categoryText(recipe.recipeCategory), cuisine: categoryText(recipe.recipeCuisine) }) };
}

export async function fetchRecipes(raw: string): Promise<RecipeContent[]> {
  let url = urlForImport(raw);
  const sourceUrl = raw.trim();
  const signal = AbortSignal.timeout(7_000);
  for (let redirects = 0; redirects < 4; redirects += 1) {
    const response = await fetch(url, { redirect: 'manual', signal, headers: { Accept: 'text/html, application/xhtml+xml;q=0.9, */*;q=0.1' } }).catch((cause) => {
      if (signal.aborted) throw signal.reason;
      throw new Error('Fork It could not connect to the publisher.', { cause });
    });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = urlForImport(location, url.href);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      const status = response.status;
      if (status === 401 || status === 403) throw new Error(`The publisher refused this request (HTTP ${status}). Try pasting the recipe text or adding it by hand.`);
      if (status === 402) throw new Error('The publisher returned Payment Required (HTTP 402). Try the desktop clipper or paste the recipe text.');
      if (status === 406) throw new Error('The publisher declined the request for this page (HTTP 406). Try the desktop clipper or paste the recipe text.');
      if (status === 429) throw new Error('The publisher is limiting requests (HTTP 429). Try again later or paste the recipe text.');
      if (status === 404 || status === 410) throw new Error(`The publisher could not find this recipe page (HTTP ${status}). Check the link and try again.`);
      throw new Error(`The publisher could not open this recipe page (HTTP ${status}).`);
    }
    if (!response.body) throw new Error('The publisher returned an empty recipe page.');
    const mediaType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (mediaType !== 'text/html' && mediaType !== 'application/xhtml+xml') {
      await response.body?.cancel();
      throw new Error('The publisher returned an unsupported page format.');
    }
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
    const recipes = parseRecipePage(html + decoder.decode(), url.href, sourceUrl);
    if (recipes.length) return recipes;
    throw new Error('No structured recipe was found on this page.');
  }
  throw new Error('The recipe page redirected too many times.');
}
