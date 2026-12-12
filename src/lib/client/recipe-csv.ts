import { parseIngredients } from '../domain/ingredients.ts';
import { parseQuantity, quantity } from '../domain/quantities.ts';
import type { Recipe, RecipeContent } from '../domain/model.ts';
import { recipeCategories } from '../domain/recipe-categories.ts';
import { csvLine } from './csv.ts';

const headers = ['Title', 'Description', 'Source URL', 'Photo URL', 'Serves', 'Yield', 'Prep Time', 'Cook Time', 'Ingredients', 'Directions', 'Notes', 'Tags', 'Calories Per Serving', 'Protein G', 'Carbs G', 'Fat G', 'Nutrition Source', 'Rating', 'Private', 'Total Time', 'Prep Reminders', 'Course', 'Cuisine', 'Main Ingredient'];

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
    recipe.nutrition?.calories.toString() ?? '', recipe.nutrition?.protein.toString() ?? '', recipe.nutrition?.carbs.toString() ?? '', recipe.nutrition?.fat.toString() ?? '', recipe.nutrition?.source ?? '',
    recipe.rating?.toString() ?? '', recipe.onlyMe ? 'true' : 'false', recipe.totalMinutes?.toString() ?? '',
    recipe.prepReminders?.length ? JSON.stringify(recipe.prepReminders) : '',
    recipe.categories?.course ?? '', recipe.categories?.cuisine ?? '', recipe.categories?.mainIngredient ?? ''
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

export type ImportRow = { index: number; recipe: RecipeContent; labels: string[]; rating: number | null; onlyMe: boolean; error?: string; duplicate: boolean; selected: boolean };

function minutes(value: string): number | null {
  if (/^\d+$/.test(value)) return Number(value);
  const clock = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/.exec(value);
  if (clock) return 60 * Number(clock[1]) + Number(clock[2]) + (Number(clock[3] ?? 0) >= 30 ? 1 : 0);
  const words = /^(?:(\d+)\s*(?:h|hr|hrs|hour|hours)\s*)?(?:(\d+)\s*(?:m|min|mins|minute|minutes))?$/i.exec(value);
  return words && (words[1] || words[2]) ? 60 * Number(words[1] ?? 0) + Number(words[2] ?? 0) : null;
}

function servings(value: string) {
  const fraction = /^(\d{1,9})\/([1-9]\d{0,6})$/.exec(value);
  return fraction ? quantity(Number(fraction[1]), Number(fraction[2])) : parseQuantity(value);
}

export async function importRecipes(csv: string, existingSources: string[] = []): Promise<ImportRow[]> {
  const [columns, ...rows] = csvRows(csv.replace(/^\uFEFF/, ''));
  if (!columns?.length) throw new Error('This CSV is empty.');
  const names = columns.map((name) => name.toLowerCase().replace(/[^a-z]/g, ''));
  if (!names.some((name) => ['title', 'name', 'recipe'].includes(name))) throw new Error('The CSV needs a Title or Name column.');
  const { recipeContent, recipeLabels } = await import('../domain/commands.ts');
  const used = new Set(existingSources.filter(Boolean));
  const unescape = (cell: string) => /^'[\t\r\n ]*[=+\-@]/.test(cell) ? cell.slice(1) : cell;
  return rows.flatMap((row, offset) => {
    if (!row.some((cell) => cell.trim())) return [];
    const get = (...keys: string[]) => unescape(row[names.findIndex((name) => keys.includes(name))] ?? '').trim();
    const title = get('title', 'name', 'recipe');
    const sourceUrl = get('sourceurl', 'url', 'website');
    const duplicate = !!sourceUrl && used.has(sourceUrl);
    const numeric = (value: string) => /^\d+(?:\.\d+)?(?:\s*(?:g|kcal))?$/i.test(value) ? Number.parseFloat(value) : null;
    const calories = numeric(get('caloriesperserving', 'calories'));
    const protein = numeric(get('proteing', 'protein'));
    const carbs = numeric(get('carbsg', 'carbohydrate', 'carbs'));
    const fat = numeric(get('fatg', 'fat'));
    const recipe = {
      title, sourceUrl, description: get('description', 'summary'), imageUrl: get('photourl', 'imageurl', 'photo'),
      servings: servings(get('serves', 'servings')), yieldText: get('yield'),
      ingredients: parseIngredients(get('ingredients')), steps: get('directions', 'instructions', 'steps').split(/\r?\n/).map((step) => step.trim()).filter(Boolean),
      prepMinutes: minutes(get('preptime', 'prepminutes')), cookMinutes: minutes(get('cooktime', 'cookminutes')),
      totalMinutes: minutes(get('totaltime', 'totalminutes')), prepNotes: get('notes', 'prepnotes'),
      categories: recipeCategories({ course: get('course'), cuisine: get('cuisine'), mainIngredient: get('mainingredient') }),
      nutrition: calories === null || protein === null || carbs === null || fat === null ? null : { calories, protein, carbs, fat, source: get('nutritionsource') || 'Imported recipe' }
    };
    const rating = /^[1-5](?:\.0+)?$/.test(get('rating')) ? Number(get('rating')) : null;
    const onlyMe = /^(?:1|true|yes)$/i.test(get('private'));
    const labels = [...new Set(get('tags', 'labels').split(',').map((label) => label.trim()).filter(Boolean))];
    let prepReminders: unknown;
    const reminderColumn = get('prepreminders');
    if (reminderColumn) {
      try { prepReminders = JSON.parse(reminderColumn); } catch { prepReminders = null; }
    }
    const parsed = recipeContent.safeParse({ ...recipe, prepReminders });
    const field = parsed.error?.issues[0]?.path[0];
    let error: string | undefined;
    if (row.length !== columns.length) error = 'Column count differs from the header.';
    else if (!title) error = 'This row needs a recipe title.';
    else if (field === 'sourceUrl' || field === 'imageUrl') error = field === 'sourceUrl' ? 'Enter a valid recipe URL.' : 'Enter a valid photo URL.';
    else if (field) error = `Check the value in the ${String(field).replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)} field.`;
    else if (!recipeLabels.safeParse(labels).success) error = 'Use up to 30 tags with at most 250 characters each.';
    if (sourceUrl && !error) used.add(sourceUrl);
    return [{ index: offset + 2, recipe: parsed.success ? parsed.data : recipe, labels, rating, onlyMe, duplicate: duplicate && !error,
      error: error ?? (duplicate ? 'Source URL already appears in the library or this file.' : undefined), selected: !error && !duplicate }];
  });
}
