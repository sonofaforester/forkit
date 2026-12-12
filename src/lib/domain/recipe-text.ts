import { parseIngredients } from './ingredients.ts';
import type { RecipeContent } from './model.ts';
import { parseQuantity } from './quantities.ts';

export function recipeFromText(input: string, sourceUrl = ''): RecipeContent {
  const lines = input.slice(0, 32_000).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const title = lines.shift()?.replace(/^#+\s*/, '').slice(0, 250) ?? '';
  let group: 'notes' | 'ingredients' | 'steps' = 'notes';
  let servings = null;
  const ingredients: string[] = [];
  const steps: string[] = [];
  const notes: string[] = [];
  for (const line of lines) {
    if (/^ingredients\b\s*:?\s*$/i.test(line)) { group = 'ingredients'; continue; }
    if (/^(?:instructions|directions|method|preparation|steps)\b\s*:?\s*$/i.test(line)) { group = 'steps'; continue; }
    if (/^notes?\b\s*:?\s*$/i.test(line)) { group = 'notes'; continue; }
    const yieldLine = /^(?:serves|servings|yield)\s*:?\s*(\d+(?:\.\d+)?)\s*$/i.exec(line);
    if (yieldLine) { servings = parseQuantity(yieldLine[1]); continue; }
    const cleaned = line.replace(/^[•·]\s+/, '');
    if (group === 'ingredients') ingredients.push(cleaned);
    else if (group === 'steps') steps.push(cleaned.replace(/^\d+[.)]\s+/, ''));
    else notes.push(line);
  }
  return { title, description: '', sourceUrl, imageUrl: '', servings, yieldText: '', prepMinutes: null, cookMinutes: null,
    ingredients: parseIngredients(ingredients.slice(0, 250).join('\n')), steps: steps.slice(0, 200), prepNotes: notes.join('\n').slice(0, 8_000) };
}
