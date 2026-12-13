const manifest = chrome.runtime.getManifest();
const appOrigin = new URL(manifest.content_scripts[0].matches[0]).origin;
const publishers = new Set(manifest.host_permissions.map((pattern) => pattern.slice('https://*.'.length, -'/*'.length)));

function recipeUrl(input) {
  if (typeof input !== 'string' || input.length > 2000) return null;
  try {
    const url = new URL(input);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && publishers.has(url.hostname.replace(/^www\./, '')) ? url : null;
  } catch { return null; }
}

// This function runs in the isolated extension world of the tab opened for this request.
function readPage(expectedHost, expectedPath) {
  if (location.protocol !== 'https:' || location.hostname.replace(/^www\./, '') !== expectedHost
    || location.pathname.replace(/\/$/, '') !== expectedPath) return null;

  const recipes = [];
  const fields = ['name', 'description', 'recipeYield', 'image', 'prepTime', 'cookTime', 'totalTime',
    'recipeIngredient', 'recipeInstructions', 'recipeNotes', 'nutrition', 'recipeCategory', 'recipeCuisine'];
  function collect(value, depth) {
    if (!value || typeof value !== 'object' || depth > 24 || recipes.length >= 20) return;
    if (Array.isArray(value)) {
      for (const node of value) collect(node, depth + 1);
      return;
    }
    const types = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
    if (types.some((type) => typeof type === 'string' && /(?:^|\/)Recipe$/.test(type))
      && typeof value.name === 'string' && value.name.trim()) {
      const recipe = { '@type': 'Recipe' };
      for (const field of fields) if (Object.hasOwn(value, field)) recipe[field] = value[field];
      recipes.push(recipe);
      if (JSON.stringify(recipes).length > 1_750_000) recipes.pop();
    }
    for (const child of [value['@graph'], value.mainEntity, value.itemListElement, value.item]) collect(child, depth + 1);
  }
  for (const script of document.querySelectorAll('script[type="application/ld+json" i]')) {
    if (!script.textContent || script.textContent.length > 1_750_000) continue;
    try { collect(JSON.parse(script.textContent), 0); } catch { /* Continue with the other recipe metadata. */ }
  }
  return recipes.length ? JSON.stringify(recipes) : null;
}

let importing = false;

async function openRecipe(url, openerTabId) {
  const expectedHost = url.hostname.replace(/^www\./, '');
  const expectedPath = url.pathname.replace(/\/$/, '');
  const existing = await chrome.tabs.query({ url: [`https://${expectedHost}/*`, `https://www.${expectedHost}/*`] });
  for (const tab of existing) {
    const candidate = recipeUrl(tab.url);
    if (candidate?.pathname.replace(/\/$/, '') !== expectedPath) continue;
    const result = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, func: readPage, args: [expectedHost, expectedPath]
    }).catch(() => []);
    if (result[0]?.result) return { data: result[0].result };
  }

  const tab = await chrome.tabs.create({ url: url.href, active: true, openerTabId });
  const deadline = Date.now() + 16000;
  while (Date.now() < deadline) {
    const current = await chrome.tabs.get(tab.id).catch(() => null);
    if (!current) return { error: 'The publisher tab was closed before the recipe was ready.' };
    // Recipe metadata can be ready while images or ads are still loading.
    const result = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, func: readPage, args: [expectedHost, expectedPath]
    }).catch(() => []);
    const data = result[0]?.result;
    if (data) {
      const latest = await chrome.tabs.get(tab.id).catch(() => null);
      const stillOnRecipe = recipeUrl(latest?.url);
      if (stillOnRecipe?.hostname.replace(/^www\./, '') === expectedHost
        && stillOnRecipe.pathname.replace(/\/$/, '') === expectedPath) {
        await chrome.tabs.remove(tab.id).catch(() => {});
      }
      return { data };
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return { error: 'The publisher tab did not provide recipe data. Check the open page and try again.' };
}

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.origin !== appOrigin || !sender.tab?.id || sender.frameId !== 0) return;
  const url = recipeUrl(request?.url);
  if (request?.action === 'supports') {
    reply({ supported: !!url });
    return;
  }
  if (request?.action !== 'capture' || !url) return;
  if (importing) {
    reply({ error: 'Another recipe is already opening in the browser.' });
    return;
  }
  importing = true;
  openRecipe(url, sender.tab.id).then(reply, () => reply({ error: 'The recipe companion could not open the publisher page.' }))
    .finally(() => { importing = false; });
  return true;
});
