/** @param {string} origin */
function clipRecipe(origin) {
  if (!/^https?:$/.test(location.protocol) || location.href.length > 2000) return;
  /** @type {Record<string, unknown>[]} */
  const recipes = [];
  const fields = ['name', 'description', 'recipeYield', 'image', 'prepTime', 'cookTime', 'totalTime', 'recipeIngredient', 'recipeInstructions', 'recipeNotes', 'nutrition'];
  const clip = new URLSearchParams({ 'recipe-source': location.href });
  let full = false;

  /** @param {unknown} value @param {number} depth */
  function collect(value, depth) {
    if (!value || typeof value !== 'object' || depth > 24 || full) return;
    if (Array.isArray(value)) {
      for (const item of value) collect(item, depth + 1);
      return;
    }
    const node = /** @type {Record<string, unknown>} */ (value);
    const kinds = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
    if (kinds.some((kind) => typeof kind === 'string' && /(?:^|\/)Recipe$/.test(kind)) && typeof node.name === 'string' && node.name.trim()) {
      /** @type {Record<string, unknown>} */
      const recipe = { '@type': 'Recipe' };
      for (const field of fields) if (Object.hasOwn(node, field)) recipe[field] = node[field];
      recipes.push(recipe);
      clip.set('recipe-data', JSON.stringify(recipes));
      if (clip.toString().length > 32000) {
        recipes.pop();
        if (recipes.length) clip.set('recipe-data', JSON.stringify(recipes));
        else clip.delete('recipe-data');
      }
      full = recipes.length === 20;
    }
    for (const child of [node['@graph'], node.mainEntity, node.itemListElement, node.item]) collect(child, depth + 1);
  }

  for (const script of document.querySelectorAll('script[type="application/ld+json" i]')) {
    if (full) break;
    if (!script.textContent || script.textContent.length > 1750000) continue;
    try { collect(JSON.parse(script.textContent), 0); } catch { /* Continue with other structured data on this page. */ }
  }
  window.open(`${origin}/#${clip}`, '_blank', 'noopener');
}
