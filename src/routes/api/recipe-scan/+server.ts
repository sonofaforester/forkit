import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { transaction } from '$lib/server/database';
import { RecipeScanError, scanWithGemini } from '$lib/server/gemini-recipe';
import { geminiScanAvailable } from '$lib/server/recipe-scan-access';
import type { RequestHandler } from './$types';

const maxBody = 3_610_000;
const dailyScanLimit = 50;
const inputSchema = z.object({
  photos: z.array(z.string().max(1_200_000).refine((photo) => {
    if (!photo.startsWith('/9j/') || photo.length % 4 || /[^A-Za-z0-9+/=]|=[^=]/.test(photo)) return false;
    try { return atob(photo.slice(-8)).endsWith('\xff\xd9'); } catch { return false; }
  })).min(1).max(3),
  consent: z.literal(true)
});

async function readInput(request: Request) {
  if (request.headers.get('content-type') !== 'application/json') error(415, 'Choose a supported recipe photo.');
  if (Number(request.headers.get('content-length')) > maxBody) error(413, 'Choose smaller or fewer photos.');
  const reader = request.body?.getReader();
  if (!reader) error(400, 'Choose a recipe photo first.');
  const decoder = new TextDecoder();
  let body = '';
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBody) {
        await reader.cancel();
        error(413, 'Choose smaller or fewer photos.');
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } finally { reader.releaseLock(); }
  try { return inputSchema.parse(JSON.parse(body)); }
  catch { error(400, 'Choose up to three JPEG photos and confirm before using Gemini.'); }
}

export const POST: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to scan recipes.');
  const key = env.GEMINI_API_KEY;
  if (!key || !geminiScanAvailable(request, key)) error(503, 'Gemini is unavailable here. Read the photos on this device.');
  const { photos } = await readInput(request);
  const allowed = await transaction(async (db) => {
    const { rowCount } = await db.query(`
      insert into fork_it.recipe_scan_quota (account_id, scan_day, scans)
      values ($1, (now() at time zone 'UTC')::date, 1)
      on conflict (account_id) do update
      set scan_day=excluded.scan_day,
          scans=case when recipe_scan_quota.scan_day = excluded.scan_day then recipe_scan_quota.scans + 1 else 1 end
      where recipe_scan_quota.scan_day <> excluded.scan_day or recipe_scan_quota.scans < $2
      returning scans`, [user.id, dailyScanLimit]);
    return !!rowCount;
  });
  if (!allowed) error(429, `You reached the daily limit of ${dailyScanLimit} Gemini scans. You can still read photos on this device.`);
  try { return json(await scanWithGemini(photos, key), { headers: { 'Cache-Control': 'no-store' } }); }
  catch (cause) {
    if (cause instanceof RecipeScanError) error(cause.status, cause.message);
    throw cause;
  }
};
