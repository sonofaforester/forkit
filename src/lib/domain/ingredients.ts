import { normalizeUnit } from './groceries.ts';
import { parseQuantity, type Quantity } from './quantities.ts';

export type Ingredient = {
  id: string;
  section: string;
  original: string;
  name: string;
  amount: Quantity | null;
  unit: string;
};

const amountPattern = /^(\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|(?:\d+\s*)?[¼½¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚]|\d+(?:\.\d+)?|\.\d+)\s*(.*)$/;
const compatibleUnit = /^(teaspoons?|tsp\.?|tablespoons?|tbsp\.?|cups?|grams?|g|kilograms?|kg|ounces?|oz\.?|pounds?|lbs?\.?|millilit(?:er|re)s?|ml|lit(?:er|re)s?|l|cloves?|cans?|packages?|pinch(?:es)?)\b\s*/i;

export function parseIngredient(original: string, section = '', id: string = crypto.randomUUID()): Ingredient {
  const line = original.trim();
  const parts = amountPattern.exec(line);
  if (!parts || /^(?:\s*[-–—]|to\s+\d)/i.test(parts[2])) return { id, section, original: line, name: line, amount: null, unit: '' };
  const amount = parseQuantity(parts[1]);
  const rest = parts[2].trim();
  const unitMatch = compatibleUnit.exec(rest);
  const unit = unitMatch ? normalizeUnit(unitMatch[1]).replace(/^(clove|can|package)s$/, '$1') : '';
  const name = rest.slice(unitMatch?.[0].length ?? 0).replace(/^\s*\(\s*\d[^)]*\)\s*/, '').replace(/^\s*of\s+/i, '').trim();
  if (!amount || !name) return { id, section, original: line, name: line, amount: null, unit: '' };
  return { id, section, original: line, name, amount, unit };
}

export function parseIngredients(text: string): Ingredient[] {
  let section = '';
  return text.split(/\r?\n/).flatMap((line) => {
    const input = line.trim();
    if (!input) return [];
    if (input === '#' || input.startsWith('# ') || /^[^\d\s][^:]*:$/.test(input)) {
      section = input.startsWith('#') ? input.slice(1).trim() : input.slice(0, -1);
      return [];
    }
    return [parseIngredient(input, section)];
  });
}
