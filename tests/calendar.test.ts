import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarFeed } from '../src/lib/domain/calendar-feed.ts';
import { matchingDateRange } from '../src/lib/domain/dates.ts';
import { nutritionTotal, scaleNutrition } from '../src/lib/domain/nutrition.ts';
import { recipeFromText } from '../src/lib/domain/recipe-text.ts';
import { parseRecipePage } from '../src/lib/server/recipe-import.ts';

test('calendar feed escapes event names and folds on UTF-8 byte boundaries', () => {
  const title = `Lemon, dill; salad\n${'Crème brûlée 🍋 '.repeat(8)}`;
  const feed = calendarFeed([{ id: 'example-1', slot: 'Dinner', title, day: '2026-12-31' }], new Date('2026-12-01T10:23:34.567Z'));
  assert.match(feed, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/);
  assert.match(feed.replaceAll('\r\n ', ''), /SUMMARY:Dinner: Lemon\\, dill\\; salad\\nCrème brûlée 🍋/);
  assert.match(feed, /DTSTAMP:20261201T102334Z/);
  assert.ok(feed.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75));
});

test('matching planner ranges preserve calendar days and reject unsupported endpoints', () => {
  assert.deepEqual(matchingDateRange('2027-03-13', '2027-03-15', '2027-04-29'), { targetEnd: '2027-05-01', overlaps: false });
  assert.deepEqual(matchingDateRange('2027-12-31', '2028-01-02', '2028-01-02'), { targetEnd: '2028-01-04', overlaps: true });
  assert.deepEqual(matchingDateRange('2028-02-29', '2028-02-29', '2028-03-03'), { targetEnd: '2028-03-03', overlaps: false });
  assert.equal(matchingDateRange('2027-03-13', '2027-03-12', '2027-04-29'), null);
  assert.equal(matchingDateRange('9999-12-24', '9999-12-31', '9999-12-31'), null);
});

test('food log totals scale with the number of servings eaten', () => {
  const bowl = { calories: 375, protein: 20, carbs: 44, fat: 13 };
  const half = scaleNutrition(bowl, 0.5);
  assert.deepEqual(nutritionTotal([bowl, half]), { calories: 562.5, protein: 30, carbs: 66, fat: 19.5 });
});

test('pasted or scanned text becomes an editable recipe draft', () => {
  const recipe = recipeFromText('Lemon rice\nServes 2\nIngredients\n• 1 cup rice\nDirections\n1. Cook the rice.\nNotes\nUse a fresh lemon.');
  assert.equal(recipe.title, 'Lemon rice');
  assert.equal(recipe.servings?.numerator, 2);
  assert.equal(recipe.ingredients[0].name, 'rice');
  assert.deepEqual(recipe.steps, ['Cook the rice.']);
  assert.equal(recipe.prepNotes, 'Use a fresh lemon.');
});

test('public video captions are imported only when they have recipe sections', () => {
  const url = 'https://www.youtube.com/watch?v=example';
  const html = '<meta property="og:title" content="Lemon rice"><meta property="og:description" content="Ingredients&#10;1 cup rice&#10;Directions&#10;Cook the rice.">';
  const [recipe] = parseRecipePage(html, url);
  assert.equal(recipe?.sourceUrl, url);
  assert.equal(recipe?.ingredients[0].name, 'rice');
  assert.deepEqual(recipe?.steps, ['Cook the rice.']);
  assert.deepEqual(parseRecipePage('<meta name="description" content="A kitchen video">', url), []);
});
