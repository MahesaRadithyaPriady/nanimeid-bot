// Render kartu profil NanimeID → PNG Buffer (pakai @napi-rs/canvas).
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');
for (const w of ['Regular', 'SemiBold', 'Bold', 'ExtraBold']) {
  GlobalFonts.registerFromPath(path.join(FONT_DIR, `Poppins-${w}.ttf`), `Poppins ${w}`);
}

const W = 1200;
const H = 660;
const BANNER_H = 290;
const BG = '#0d0f16';
const PAD = 56;

const VIP_COLORS = { MASTER: '#ff5252', DIAMOND: '#7cc8ff', GOLD: '#ffcc4d', SILVER: '#cfd8dc', BRONZE: '#d7965c' };

function font(weight, size) {
  return `${size}px "Poppins ${weight}"`;
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('id-ID');
}

function fmtCompact(n) {
  const v = Number(n || 0);
  if (v >= 1e6) return `${(v / 1e6).toFixed(1).replace('.', ',').replace(',0', '')} jt`;
  if (v >= 1e4) return `${(v / 1e3).toFixed(1).replace('.', ',').replace(',0', '')} rb`;
  return fmtNum(v);
}

const INVISIBLE_RE = new RegExp('[' + [[0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x206f], [0xfeff, 0xfeff], [0x3164, 0x3164], [0x115f, 0x1160], [0xffa0, 0xffa0], [0xad, 0xad]]
  .map(([a, b]) => String.fromCharCode(a) + '-' + String.fromCharCode(b)).join('') + ']', 'g');
// Buang karakter tak terlihat (zero-width, filler Hangul, dsb.)
function cleanText(s) {
  return String(s || '')
    .replace(INVISIBLE_RE, '')
    .trim();
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgba(hex, a) {
  const c = hexToRgb(hex) || { r: 79, g: 195, b: 247 };
  return `rgba(${c.r},${c.g},${c.b},${a})`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

async function fetchImage(url, timeoutMs = 8000) {
  if (!url) return null;
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!resp.ok) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    return await loadImage(buf);
  } catch {
    return null;
  }
}

function drawCover(ctx, img, x, y, w, h) {
  const s = Math.max(w / img.width, h / img.height);
  const dw = img.width * s;
  const dh = img.height * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function pickAccent(d) {
  const badge = (d.badges_active || [])[0];
  if (badge && hexToRgb(badge.title_color)) return badge.title_color;
  const lvl = String(d.vip?.vip_level || '').toUpperCase();
  for (const k of Object.keys(VIP_COLORS)) if (lvl.includes(k)) return VIP_COLORS[k];
  return '#4FC3F7';
}

/**
 * @param {object} p  payload dari GET /profile/:id (field `profile` + `avatar_border_active`)
 * @param {{ assetBase: string }} opts  API_URL (dengan prefix versi) untuk path relatif seperti /static/badges/x.png
 */
async function renderProfileCard(p, { assetBase } = {}) {
  const d = p.profile || {};
  const prof = d.profile || {};
  const accent = pickAccent(d);
  const abs = (u) => (!u ? null : /^https?:/i.test(u) ? u : assetBase ? new URL(String(u).replace(/^[/]+/, ''), assetBase).toString() : null);
  const badge = (d.badges_active || [])[0] || null;

  const [banner, avatar, border, badgeIcon] = await Promise.all([
    fetchImage(abs(prof.banner_url)),
    fetchImage(abs(prof.avatar_url)),
    fetchImage(abs(p.avatar_border_active?.image_url)),
    fetchImage(abs(badge?.badge_icon)),
  ]);

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Latar + klip sudut membulat
  roundRect(ctx, 0, 0, W, H, 36);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);

  // Banner (atau gradasi aksen)
  if (banner) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, BANNER_H);
    ctx.clip();
    drawCover(ctx, banner, 0, 0, W, BANNER_H);
    ctx.restore();
  } else {
    const g = ctx.createLinearGradient(0, 0, W, BANNER_H);
    g.addColorStop(0, rgba(accent, 0.85));
    g.addColorStop(1, '#1b1f3a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, BANNER_H);
  }
  const fade = ctx.createLinearGradient(0, BANNER_H * 0.35, 0, BANNER_H + 2);
  fade.addColorStop(0, 'rgba(13,15,22,0)');
  fade.addColorStop(1, BG);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, W, BANNER_H + 2);

  // Cahaya aksen halus di bawah
  const glow = ctx.createRadialGradient(W * 0.85, H, 10, W * 0.85, H, 520);
  glow.addColorStop(0, rgba(accent, 0.18));
  glow.addColorStop(1, rgba(accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, BANNER_H, W, H - BANNER_H);

  // Watermark kanan atas
  ctx.font = font('Bold', 22);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 8;
  ctx.fillText('NanimeID', W - PAD + 10, 46);
  ctx.shadowBlur = 0;
  ctx.textAlign = 'left';

  // Avatar
  const AV_R = 92;
  const avCx = PAD + AV_R + 6;
  const avCy = BANNER_H - 10;
  ctx.beginPath();
  ctx.arc(avCx, avCy, AV_R + 8, 0, Math.PI * 2);
  ctx.fillStyle = BG;
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(avCx, avCy, AV_R, 0, Math.PI * 2);
  ctx.clip();
  if (avatar) {
    drawCover(ctx, avatar, avCx - AV_R, avCy - AV_R, AV_R * 2, AV_R * 2);
  } else {
    ctx.fillStyle = rgba(accent, 0.35);
    ctx.fillRect(avCx - AV_R, avCy - AV_R, AV_R * 2, AV_R * 2);
    const initial = (cleanText(d.user?.username)[0] || '?').toUpperCase();
    ctx.font = font('ExtraBold', 84);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initial, avCx, avCy + 4);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();
  if (border) {
    const bs = AV_R * 2 * 1.32;
    ctx.drawImage(border, avCx - bs / 2, avCy - bs / 2, bs, bs);
  } else {
    ctx.beginPath();
    ctx.arc(avCx, avCy, AV_R + 3, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = accent;
    ctx.stroke();
  }
  if (prof.is_online) {
    ctx.beginPath();
    ctx.arc(avCx + AV_R * 0.7, avCy + AV_R * 0.7, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#2ecc71';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = BG;
    ctx.stroke();
  }

  // Nama + chip VIP
  const textX = avCx + AV_R + 40;
  const username = cleanText(d.user?.username) || 'Pengguna';
  const fullName = cleanText(prof.full_name);
  const vipActive = String(d.vip?.status || '').toUpperCase() === 'ACTIVE' && d.vip?.vip_level;
  const chipText = vipActive ? `VIP ${d.vip.vip_level}` : null;
  ctx.font = font('Bold', 20);
  const chipW = chipText ? ctx.measureText(chipText).width + 36 : 0;

  ctx.font = font('ExtraBold', 50);
  const nameMax = W - PAD - textX - (chipW ? chipW + 18 : 0);
  const nameShown = fitText(ctx, fullName || username, nameMax);
  const nameY = BANNER_H + 38;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(nameShown, textX, nameY);
  if (chipText) {
    const cx = textX + ctx.measureText(nameShown).width + 18;
    const cy = nameY - 34;
    const cg = ctx.createLinearGradient(cx, cy, cx + chipW, cy);
    cg.addColorStop(0, accent);
    cg.addColorStop(1, rgba(accent, 0.6));
    roundRect(ctx, cx, cy, chipW, 38, 19);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.font = font('Bold', 20);
    ctx.fillStyle = '#fff';
    ctx.fillText(`${chipText}`, cx + 18, cy + 27);
  }

  // Sub-baris: @username · badge · clan
  let sx = textX;
  const subY = nameY + 40;
  ctx.font = font('SemiBold', 22);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  const handle = fullName ? `@${username}` : `#${d.user?.id ?? ''}`;
  ctx.fillText(handle, sx, subY);
  sx += ctx.measureText(handle).width;
  const sep = () => {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillText('  •  ', sx, subY);
    sx += ctx.measureText('  •  ').width;
  };
  if (badge?.badge_name) {
    sep();
    if (badgeIcon) {
      ctx.drawImage(badgeIcon, sx, subY - 24, 30, 30);
      sx += 38;
    }
    ctx.fillStyle = hexToRgb(badge.title_color) ? badge.title_color : accent;
    ctx.font = font('Bold', 22);
    ctx.fillText(badge.badge_name, sx, subY);
    sx += ctx.measureText(badge.badge_name).width;
    ctx.font = font('SemiBold', 22);
  }
  const clanName = cleanText(d.clan?.name || d.clan?.clan?.name);
  if (clanName) {
    sep();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(fitText(ctx, `Clan ${clanName}`, W - PAD - sx), sx, subY);
  }

  // Level + bar XP
  const lvlY = 448;
  const lvlNum = d.level?.level_number ?? 0;
  const prog = d.xp_progress || {};
  const pct = Math.max(0, Math.min(100, Number(prog.percent_to_next ?? 0)));
  ctx.font = font('Bold', 18);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillText('LEVEL', PAD, lvlY - 30);
  ctx.font = font('ExtraBold', 46);
  ctx.fillStyle = accent;
  ctx.fillText(String(lvlNum), PAD, lvlY + 14);
  const lvlW = Math.max(ctx.measureText(String(lvlNum)).width, 64);

  const barX = PAD + lvlW + 30;
  const barW = W - PAD - barX;
  const barY = lvlY - 12;
  const barH = 22;
  roundRect(ctx, barX, barY, barW, barH, barH / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fill();
  if (pct > 0) {
    const fw = Math.max(barH, (barW * pct) / 100);
    const bg = ctx.createLinearGradient(barX, 0, barX + fw, 0);
    bg.addColorStop(0, rgba(accent, 0.7));
    bg.addColorStop(1, accent);
    roundRect(ctx, barX, barY, fw, barH, barH / 2);
    ctx.fillStyle = bg;
    ctx.shadowColor = rgba(accent, 0.6);
    ctx.shadowBlur = 16;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.font = font('SemiBold', 18);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText(`${fmtNum(d.xp?.current_xp)} XP`, barX, barY - 12);
  ctx.textAlign = 'right';
  const nextTxt = prog.next_level_number
    ? `${fmtNum(prog.xp_to_next)} XP lagi ke Lv ${prog.next_level_number}  ·  ${pct}%`
    : 'Level maksimal';
  ctx.fillText(nextTxt, barX + barW, barY - 12);
  ctx.textAlign = 'left';

  // Statistik
  const stats = d.stats || {};
  const social = d.social || {};
  const tiles = [
    { v: fmtCompact(Math.floor((stats.minutes_watched || 0) / 60)), l: 'Jam nonton' },
    { v: fmtCompact(social.followers_count), l: 'Followers' },
    { v: fmtCompact(social.following_count), l: 'Following' },
    { v: fmtCompact(stats.likes_received), l: 'Likes' },
    { v: fmtCompact(stats.comments_count), l: 'Komentar' },
  ];
  const gap = 16;
  const tY = 500;
  const tH = 96;
  const tW = (W - PAD * 2 - gap * (tiles.length - 1)) / tiles.length;
  tiles.forEach((t, i) => {
    const x = PAD + i * (tW + gap);
    roundRect(ctx, x, tY, tW, tH, 20);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = font('ExtraBold', 32);
    ctx.fillStyle = '#fff';
    ctx.fillText(fitText(ctx, t.v, tW - 20), x + tW / 2, tY + 48);
    ctx.font = font('SemiBold', 16);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillText(t.l.toUpperCase(), x + tW / 2, tY + 76);
    ctx.textAlign = 'left';
  });

  // Footer
  ctx.font = font('Regular', 17);
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  const since = d.account_created_at
    ? new Date(d.account_created_at).toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })
    : null;
  if (since) ctx.fillText(`Member sejak ${since}`, PAD, H - 26);
  ctx.textAlign = 'right';
  ctx.fillText('NanimeID Bot  ·  /profile', W - PAD, H - 26);
  ctx.textAlign = 'left';

  ctx.restore();
  return canvas.toBuffer('image/png');
}

module.exports = { renderProfileCard, cleanText };
