import { parseIngredients } from '$lib/domain/ingredients';
import { parseQuantity } from '$lib/domain/quantities';
import type { Recipe, RecipeContent } from '$lib/domain/model';

const headers = ['Title', 'Description', 'Source URL', 'Photo URL', 'Serves', 'Yield', 'Prep Time', 'Cook Time', 'Ingredients', 'Directions', 'Notes', 'Tags', 'Calories Per Serving', 'Protein G', 'Carbs G', 'Fat G', 'Nutrition Source'];

function csvLine(cells: string[]): string {
  return cells.map((value) => {
    const safe = /^[\t\r\n ]*[=+\-@]/.test(value) ? `'${value}` : value;
    return `"${safe.replaceAll('"', '""')}"`;
  }).join(',');
}

export function ingredientsText(ingredients: RecipeContent['ingredients']) {
  let section = '';
  return ingredients.flatMap((ingredient) => {
    if (ingredient.section === section) return [ingredient.original];
    section = ingredient.section;
    return [`# ${section}`, ingredient.original];
  }).join('\n');
}

export function exportRecipes(recipes: Recipe[]): string {
  return [csvLine(headers), ...recipes.map((recipe) => csvLine([
    recipe.title, recipe.description, recipe.sourceUrl, recipe.imageUrl,
    recipe.servings ? `${recipe.servings.numerator}/${recipe.servings.denominator}` : '', recipe.yieldText,
    recipe.prepMinutes?.toString() ?? '', recipe.cookMinutes?.toString() ?? '',
    ingredientsText(recipe.ingredients), recipe.steps.join('\n'), recipe.prepNotes, recipe.labels.join(', '),
    recipe.nutrition?.calories.toString() ?? '', recipe.nutrition?.protein.toString() ?? '', recipe.nutrition?.carbs.toString() ?? '', recipe.nutrition?.fat.toString() ?? '', recipe.nutrition?.source ?? ''
  ]))].join('\r\n');
}

function csvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];
    if (character === '"') {
      if (quoted && csv[index + 1] === '"') { cell += '"'; index += 1; }
      else if (quoted || !cell) quoted = !quoted;
      else cell += character;
    } else if (!quoted && (character === '\n' || character === '\r')) {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (character === '\r' && csv[index + 1] === '\n') index += 1;
    } else if (!quoted && character === ',') { row.push(cell); cell = ''; }
    else cell += character;
  }
  if (quoted) throw new Error('The last quoted field in this CSV is unfinished.');
  if (row.length || cell) rows.push([...row, cell]);
  return rows;
}

export type ImportRow = { index: number; recipe: RecipeContent; labels: string[]; error?: string; selected: boolean };

export function importRecipes(csv: string, existingSources: string[] = []): ImportRow[] {
  const [columns, ...rows] = csvRows(csv.replace(/^\uFEFF/, ''));
  if (!columns?.length) throw new Error('This CSV is empty.');
  const names = columns.map((name) => name.toLowerCase().replace(/[^a-z]/g, ''));
  if (!names.some((name) => ['title', 'name', 'recipe'].includes(name))) throw new Error('The CSV needs a Title or Name column.');
  const used = new Set(existingSources.filter(Boolean));
  const unescape = (cell: string) => /^'[\t\r\n ]*[=+\-@]/.test(cell) ? cell.slice(1) : cell;
  return rows.flatMap((row, offset) => {
    if (!row.some((cell) => cell.trim())) return [];
    const get = (...keys: string[]) => unescape(row[names.findIndex((name) => keys.includes(name))] ?? '').trim();
    const title = get('title', 'name', 'recipe');
    const sourceUrl = get('sourceurl', 'url', 'website');
    const duplicate = !!sourceUrl && used.has(sourceUrl);
    if (sourceUrl) used.add(sourceUrl);
    const error = row.length !== columns.length ? 'Column count differs from the header.' : !title ? 'This row needs a recipe title.' : undefined;
    const minutes = (value: string) => /^\d+$/.test(value) ? Number(value) : null;
    const [calories, protein, carbs, fat] = ['caloriesperserving', 'proteing', 'carbsg', 'fatg'].map((key) => /^\d+(?:\.\d+)?$/.test(get(key)) ? Number(get(key)) : null);
    const recipe = {
      title, sourceUrl, description: get('description', 'summary'), imageUrl: get('photourl', 'imageurl', 'photo'),
      servings: parseQuantity(get('serves', 'servings')), yieldText: get('yield'),
      ingredients: parseIngredients(get('ingredients')), steps: get('directions', 'instructions', 'steps').split(/\r?\n/).filter(Boolean),
      prepMinutes: minutes(get('preptime', 'prepminutes')), cookMinutes: minutes(get('cooktime', 'cookminutes')), prepNotes: get('notes', 'prepnotes'),
      nutrition: calories === null || protein === null || carbs === null || fat === null ? null : { calories, protein, carbs, fat, source: get('nutritionsource') || 'Imported recipe' }
    };
    return [{ index: offset + 2, recipe, labels: get('tags', 'labels').split(',').map((label) => label.trim()).filter(Boolean), error: error ?? (duplicate ? 'Source URL already appears in the library or this file.' : undefined), selected: !error && !duplicate }];
  });
}
