# Desain — Tutup celah linking Discord + XP dari chat

Tanggal: 2026-11-23 · Status: disetujui user ("gaskan, perkuat super ketat")

## Kenapa
1. Endpoint `/discord/*` backend terbuka: siapa pun bisa link Discord orang ke akunnya (curi hadiah daily), unlink akun orang, dan intip data akun (username, koin, VIP, bio) cukup dengan `discord_id`. Bot juga memakai `discord_id` mentah sebagai `state` OAuth.
2. User ingin member yang chat di #general dapat XP NanimeID asli → alasan kuat untuk link akun & server lebih ramai.

## Goals / non-goals / anti-goals
- Goal: semua endpoint Discord hanya bisa dipanggil bot (atau user pemilik akun untuk unlink); chat di channel terpilih memberi XP akun NanimeID yang sudah ter-link.
- Non-goal: sistem level terpisah khusus Discord; role otomatis; kartu profil (ide lain, nanti).
- Anti-goal: XP bisa di-farm lewat spam/alt/bot; app Flutter rusak saat unlink; bot down saat deploy.

## Pendekatan (dipilih user)
- **XP NanimeID asli** (dipilih) vs level khusus Discord (ditolak: tidak tersambung ke app).
- Batas anti-spam ditegakkan **di backend (Redis)**, bukan hanya di bot — bot dianggap bisa salah/di-restart; pm2 cluster 4 butuh state bersama (Redis sudah dipakai watchpartyV2). Tanpa migrasi Prisma.

## Bagian 1 — Keamanan
Backend (`nanimeid-dev-be`):
- Middleware `requireBotSecret` (pakai `DISCORD_BOT_API_SECRET`, `timingSafeEqual`) untuk `POST /discord/link`, `POST /discord/resolve`, `GET /discord/link`, `GET /discord/link/:discord_id`.
- `POST /discord/unlink`: bot secret → unlink by `discord_id`; selain itu wajib `authenticate` dan hanya unlink milik `req.user.id` (abaikan `discord_id` body). Flutter sudah kirim token → tetap jalan.
- Secret tidak diset di env → endpoint menolak (fail closed).

Bot (`nanimeid-bot`):
- `/login` membuat nonce acak (`crypto.randomBytes(24)`), map in-memory nonce → `{discordId, exp}` TTL 10 menit, sekali pakai. Link = `/auth/google?n=<nonce>`; `state` OAuth = nonce. Callback memvalidasi & menghapus nonce sebelum apa pun.
- Satu helper `api(path, body)` yang selalu kirim `X-Bot-Secret`.
- Callback tidak membocorkan detail error (`String(e)`, respons token Google) ke browser — log di server saja.
- Refactor ringan: render embed status jadi satu fungsi (dipakai `/check` & tombol).

## Bagian 2 — XP dari chat (super ketat)
Alur: `messageCreate` di channel terpilih → filter lokal bot → `POST /discord/chat-xp` (bot secret) `{discord_id, content_hash, account_created_at, joined_at}` → backend cek batas di Redis → `addUserXP` → balas `{granted, amount, level_up?, level}`. Level naik → bot reply singkat di channel.

Filter di bot (murah, buang sampah sebelum hit API):
- Hanya guild channel di env `CHAT_XP_CHANNEL_IDS` (koma); abaikan bot, webhook, system message, DM.
- Akun Discord umur ≥ 7 hari; join server ≥ 24 jam.
- Teks bermakna (setelah buang URL, mention, emoji custom/unicode, spasi) ≥ 8 karakter dan ≥ 2 kata; bukan satu karakter diulang (mis. "wkwkwkwk" tetap lolos, "aaaaaaaa" tidak: ≥ 4 karakter unik).
- Cooldown lokal 60 dtk per user (hemat request).

Penegakan di backend (otoritatif, Redis, fail closed bila Redis error → tidak ada XP):
- Hanya akun ter-link (404 → bot diam).
- Cooldown 60 dtk per `user_id` (`SET NX EX`) — juga menutup 1 akun app ↔ ganti-ganti Discord.
- Pesan duplikat: hash konten sama dengan 5 hash terakhir user (24 jam) → tolak.
- Kuota harian per user: maks 20 grant/hari (WIB), `INCR` + expire.
- Rate limit global endpoint: maks 600 grant/menit (rem darurat).
- Base XP per grant: 5 (multiplier VIP dari `addUserXP` tetap berlaku). Semua angka via env (`DISCORD_CHAT_XP_BASE`, `_COOLDOWN_SEC`, `_DAILY_CAP`).
- Validasi ulang umur akun/join di backend dari field yang dikirim bot (pertahanan berlapis, bukan kepercayaan penuh).

Bot UX:
- Level naik → reply `🎉 <@user> naik ke Level N — <title>!` (auto-hapus tidak; tanpa ping berlebih, `allowedMentions` hanya user itu).
- `/check` menambah baris "XP chat hari ini: x/20" (opsional, dari respons resolve bila mudah — call builder).
- Tidak ada pesan saat ditolak (diam), agar tidak jadi spam.

## Konfigurasi & deploy
- Developer Portal: nyalakan **Message Content Intent** (user). Intent bot: `Guilds, GuildMessages, MessageContent, DirectMessages`.
- Bot `.env`: `CHAT_XP_CHANNEL_IDS` (ID #general — user berikan).
- Urutan: deploy bot (sudah kirim secret ke semua endpoint) → deploy backend (staging + backup + `pm2 reload api-utama` + smoke test: `/discord/resolve` tanpa secret = 401) → `pm2 restart bot-dc`.

## Diserahkan ke builder
Nama file/fungsi, struktur modul bot (boleh pecah `index.js` jadi beberapa file), format key Redis, detail regex emoji.
