export function geminiScanAvailable(request: Request, apiKey?: string) {
  const edgeRequest: Request & { cf?: { country?: string } } = request;
  return !!apiKey && edgeRequest.cf?.country === 'US';
}
