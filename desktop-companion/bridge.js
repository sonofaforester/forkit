window.addEventListener('message', (event) => {
  const request = event.data;
  if (event.source !== window || event.origin !== location.origin || request?.channel !== 'fork-it:recipe-request') return;
  if (!['supports', 'capture'].includes(request.action) || typeof request.id !== 'string' || typeof request.url !== 'string') return;

  chrome.runtime.sendMessage({ action: request.action, url: request.url }).then((result) => {
    window.postMessage({ channel: 'fork-it:recipe-response', id: request.id, result }, location.origin);
  }).catch(() => {
    window.postMessage({ channel: 'fork-it:recipe-response', id: request.id, result: { error: 'The recipe companion is unavailable.' } }, location.origin);
  });
});
