// Klien API NanimeID untuk bot. Selalu kirim X-Bot-Secret.
const API_URL = process.env.API_URL;

async function call(path, { method = 'GET', body } = {}) {
  const resp = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Bot-Secret': process.env.DISCORD_BOT_API_SECRET || '',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const text = await resp.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* bukan JSON */ }
  return { status: resp.status, ok: resp.ok, data, text };
}

// discord_id → user_id NanimeID (null bila belum link)
async function resolveUserId(discordId) {
  const r = await call('discord/resolve', { method: 'POST', body: { discord_id: String(discordId) } });
  if (!r.ok) return null;
  return r.data?.data?.user?.id ?? null;
}

async function getPublicProfile(userId) {
  const r = await call(`profile/${Number(userId)}`);
  return r.ok ? r.data : null;
}

module.exports = { call, resolveUserId, getPublicProfile, API_URL };
