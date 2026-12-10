import { validDailySnapshot } from '../web/daily-model.mjs';

const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};
const dj = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: HEADERS });

/**
 * GET /api/daily — latest aggregated daily snapshot, or {snapshot:null}.
 * PUT /api/daily — stores one snapshot (replaces the previous day's).
 *
 * Auth and same-origin are enforced by the caller (worker/index.mjs), the
 * same way as /api/catalog. The snapshot holds aggregated numbers only —
 * never API keys, tokens, passwords or credentials of any kind.
 */
export async function dailyRequest(req, env, deps) {
  const url = new URL(req.url);
  if (url.pathname !== '/api/daily') return null;
  if (req.method === 'GET') {
    const row = await env.DB.prepare(
      'SELECT payload FROM panel_daily_snapshots WHERE id = ?'
    )
      .bind('latest')
      .first();
    let snapshot = null;
    if (row) {
      try {
        const parsed = JSON.parse(row.payload);
        snapshot = validDailySnapshot(parsed) ? parsed : null;
      } catch {
        snapshot = null;
      }
    }
    return dj({ snapshot });
  }
  if (req.method !== 'PUT') return dj({ error: 'Método inválido' }, 405);
  if (deps?.sameOrigin && !deps.sameOrigin(req)) return dj({ error: 'Origem inválida' }, 403);
  if (Number(req.headers.get('Content-Length') || 0) > 16384)
    return dj({ error: 'Solicitação grande demais' }, 413);
  const text = await req.text();
  if (text.length > 16384) return dj({ error: 'Solicitação grande demais' }, 413);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return dj({ error: 'JSON inválido' }, 400);
  }
  if (!validDailySnapshot(data)) return dj({ error: 'Instantâneo inválido' }, 400);
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO panel_daily_snapshots (id, payload, updated_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at'
  )
    .bind('latest', JSON.stringify(data), now)
    .run();
  return dj({ updatedAt: now });
}
