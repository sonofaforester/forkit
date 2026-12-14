import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanWithGemini } from '../src/lib/server/gemini-recipe.ts';
import { geminiScanAvailable } from '../src/lib/server/recipe-scan-access.ts';

const extracted = {
  hasRecipe: true, title: 'Lemon tahini beans', ingredients: ['# Dressing', '1 ½ tbsp lemon juice', '2 tsp tahini'],
  directions: ['Whisk in a bowl.', 'Fold the dressing into the beans.'], servings: '4', yieldText: '', notes: '',
  prepMinutes: 10, cookMinutes: null, totalMinutes: null, unreadable: true
};
function geminiResult(value: unknown) {
  return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }] });
}

test('Gemini scan preserves fractions, sections, and app validation across ordered photos', async () => {
  const result = await scanWithGemini(['first', 'second'], ' test-key\n', async (url, options) => {
    assert.match(String(url), /gemini-3\.5-flash-lite:generateContent$/);
    assert.equal(new Headers(options?.headers).get('x-goog-api-key'), 'test-key');
    assert.equal(options?.redirect, 'manual');
    const body = JSON.parse(String(options?.body));
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
    assert.deepEqual(body.contents[0].parts.slice(1), [
      { inlineData: { mimeType: 'image/jpeg', data: 'first' } },
      { inlineData: { mimeType: 'image/jpeg', data: 'second' } }
    ]);
    return geminiResult(extracted);
  });
  assert.equal(result.recipe.title, extracted.title);
  assert.equal(result.recipe.ingredients[0].section, 'Dressing');
  assert.equal(result.recipe.ingredients[0].original, '1 ½ tbsp lemon juice');
  assert.deepEqual(result.recipe.ingredients[0].amount, { numerator: 3, denominator: 2 });
  assert.deepEqual(result.recipe.servings, { numerator: 4, denominator: 1 });
  assert.deepEqual(result.recipe.steps, extracted.directions);
  assert.equal(result.recipe.cookMinutes, null);
  assert.equal(result.unreadable, true);
});

test('Gemini scan leaves unreadable titles blank and rejects non-recipes and quota exhaustion', async () => {
  const draft = await scanWithGemini(['a'], 'test-key', async () => geminiResult({ ...extracted, title: '', servings: null }));
  assert.equal(draft.recipe.title, '');
  assert.equal(draft.recipe.servings, null);
  await assert.rejects(scanWithGemini(['a'], 'test-key', async () => geminiResult({ ...extracted, hasRecipe: false })), { status: 422 });
  await assert.rejects(scanWithGemini(['a'], 'test-key', async () => new Response(null, { status: 429 })), { status: 429 });
  await assert.rejects(scanWithGemini(['a'], 'test-key', async () => Response.json({
    error: { details: [{ reason: 'API_KEY_INVALID' }], message: 'Sensitive provider detail omitted' }
  }, { status: 400 })), /Google rejected the API key/);
  await assert.rejects(scanWithGemini(['a'], 'test-key', async () => geminiResult({ title: 'Unstructured' })), { status: 502 });
});

test('Flash-Lite draft accepts a numeric serving count and fenced text in multiple parts', async () => {
  const json = JSON.stringify({ title: extracted.title, ingredients: extracted.ingredients, directions: extracted.directions, servings: 4 });
  const draft = await scanWithGemini(['a'], 'test-key', async () => Response.json({
    candidates: [{ finishReason: 'STOP', content: { parts: [
      { thought: true, text: 'Only the final answer belongs in the recipe.' },
      { text: '```json\n' + json.slice(0, 50) }, { text: json.slice(50) + '\n```' }
    ] } }]
  }));
  assert.deepEqual(draft.recipe.servings, { numerator: 4, denominator: 1 });
  assert.equal(draft.recipe.totalMinutes, null);
  assert.equal(draft.recipe.prepNotes, '');
});

test('Gemini scanning availability requires the Worker key and a supported client region', () => {
  const request = new Request('https://example.com', { headers: { 'CF-IPCountry': 'US' } });
  assert.equal(geminiScanAvailable(request, 'test-key'), false);
  Object.assign(request, { cf: { country: 'US' } });
  assert.equal(geminiScanAvailable(request), false);
  assert.equal(geminiScanAvailable(request, 'test-key'), true);
  Object.assign(request, { cf: { country: 'GB' } });
  assert.equal(geminiScanAvailable(request, 'test-key'), false);
});
