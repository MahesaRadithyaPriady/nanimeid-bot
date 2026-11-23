# Keamanan Linking + XP Chat — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tutup celah endpoint `/discord/*` + OAuth state bot, lalu beri XP NanimeID asli untuk chat di channel terpilih dengan anti-spam super ketat.

**Architecture:** Backend jadi otoritas: endpoint Discord dikunci `X-Bot-Secret`; endpoint baru `POST /discord/chat-xp` menegakkan cooldown/kuota/duplikat di Redis lalu memanggil `addUserXP`. Bot (CJS, discord.js v14) dipecah jadi modul kecil; filter murah di bot menyaring sebelum hit API.

**Tech Stack:** Node 24, Express, Prisma, ioredis (backend, ESM); discord.js 14, express (bot, CJS); tes `node --test`.

**Spec:** `nanimeid-bot/design/2026-11-23-keamanan-dan-chat-xp.md`

## Global Constraints
- Header bot→backend: `X-Bot-Secret: <DISCORD_BOT_API_SECRET>`; bandingkan dengan `crypto.timingSafeEqual`; secret kosong di env → tolak (fail closed).
- Angka default: cooldown 60 dtk, kuota 20 grant/hari (hari WIB, UTC+7), base XP 5, duplikat = sama dengan 5 hash terakhir (TTL 24 jam), rem global 600 grant/menit, akun Discord ≥ 7 hari, join server ≥ 24 jam, teks bermakna ≥ 8 karakter & ≥ 2 kata & ≥ 4 karakter unik.
- Env backend: `DISCORD_CHAT_XP_BASE`, `DISCORD_CHAT_XP_COOLDOWN_SEC`, `DISCORD_CHAT_XP_DAILY_CAP`. Env bot: `CHAT_XP_CHANNEL_IDS` (koma).
- Redis error di jalur chat-xp → `{granted:false, reason:'unavailable'}`, tidak ada XP.
- Nonce OAuth: `crypto.randomBytes(24).toString('base64url')`, TTL 10 menit, sekali pakai.
- Semua teks ke user berbahasa Indonesia. Commit author: `git -c user.name="Mahesa Radithya Priady" -c user.email="mahesa@nanime.id"`, tanpa co-author.

## Review Focus
- Dua instans pm2 menerima request chat-xp user sama bersamaan → hanya satu grant (cooldown `SET NX` dulu, sebelum `addUserXP`). Tes di Task 2.
- Pergantian hari WIB (23:59 → 00:00 WIB) → kuota reset sesuai WIB, bukan UTC. Tes di Task 2.
- Nonce dipakai dua kali / kedaluwarsa / tak dikenal → callback 400 tanpa linking. Tes di Task 3.
- Pesan berisi hanya emoji custom `<:x:123>`, mention, atau URL → tidak lolos filter. Tes di Task 4.
- Flutter unlink dengan token user, `discord_id` body milik orang lain → yang ter-unlink hanya link milik user token. Tes di Task 1.

---

### Task 1: Backend — kunci endpoint `/discord/*` dengan bot secret

**Files:**
- Create: `nanimeid-dev-be/src/middlewares/botSecret.js`
- Modify: `nanimeid-dev-be/src/routes/discordLink.routes.js`, `src/routes/discordDailyReward.routes.js` (pakai helper baru, hapus `safeEqual` lokal), `src/controllers/discordLink.controller.js` (`unlink`), `src/services/discordLink.service.js` (tambah `unlinkByUserId`)
- Test: `nanimeid-dev-be/test/botSecret.test.js`

**Interfaces:**
- Produces: `isBotRequest(req): boolean`, `requireBotSecret(req,res,next)` (401 `{message:'Unauthorized'}`), `botOrUser(req,res,next)` (set `req.isDiscordBot=true` atau delegasi `authenticate`). `DiscordLinkService.unlinkByUserId(userId): {success:true}` (404 bila tak ada).

- [ ] **Step 1: Tes gagal** — `isBotRequest`: true untuk header benar; false untuk header salah, header kosong, dan saat `process.env.DISCORD_BOT_API_SECRET` tidak diset (meski header `''`). `requireBotSecret` memanggil `res.status(401)` tanpa header.
- [ ] **Step 2:** `node --test test/botSecret.test.js` → FAIL (module not found).
- [ ] **Step 3: Implementasi** middleware. Routes: `/link` (POST & GET keduanya), `/resolve` → `requireBotSecret`; `/unlink` → `botOrUser`. Controller `unlink`: `req.isDiscordBot ? unlinkByDiscordId(body.discord_id) : unlinkByUserId(req.user.id)` — body `discord_id` diabaikan untuk user. Respons sukses tetap `{message:'Unlinked', data:{success:true}}` (Flutter cek `res['success']` — tambah juga `success: true` di level atas agar cocok dengan Flutter).
- [ ] **Step 4:** tes PASS; `node -e "import('./src/routes/discordLink.routes.js')"` tanpa error.
- [ ] **Step 5: Commit** `fix(discord): kunci endpoint link/resolve/unlink dengan bot secret`.

### Task 2: Backend — `POST /discord/chat-xp`

**Files:**
- Create: `nanimeid-dev-be/src/services/discordChatXp.service.js`, `src/controllers/discordChatXp.controller.js`
- Modify: `src/routes/discordDailyReward.routes.js` (tambah route, `requireBotSecret`)
- Test: `nanimeid-dev-be/test/discordChatXp.test.js` (fake redis in-memory: `set(k,v,'EX',s,'NX')`, `incr`, `expire`, `lrange`, `lpush`, `ltrim`)

**Interfaces:**
- Consumes: `requireBotSecret` (Task 1), `addUserXP({userId, baseAmount})` dari `xp.service.js`, `getRedis()` dari `utils/redisClient.js`.
- Produces: `checkAndReserve({redis, userId, contentHash, now}) → {ok:true} | {ok:false, reason:'cooldown'|'duplicate'|'daily_cap'|'global_limit'|'unavailable'}`; `wibDayKey(date): 'YYYYMMDD'`; `grantChatXp({discordId, contentHash, accountCreatedAt, joinedAt, now, deps}) → {granted:boolean, reason?, amount?, level_up?:boolean, level?:{number,title}, daily_used?:number, daily_cap?:number}`. Endpoint body `{discord_id, content_hash, account_created_at, joined_at}` (ISO) → 200 dengan objek tersebut; 404 bila belum link.

- [ ] **Step 1: Tes gagal:** (a) grant pertama ok, kedua dalam 60 dtk → `cooldown`; (b) hash sama dengan salah satu 5 terakhir → `duplicate`; (c) grant ke-21 di hari WIB sama → `daily_cap`; (d) `wibDayKey(new Date('2026-11-23T16:59:00Z'))==='20261123'` dan `...T17:00:00Z` → `'20261124'`; (e) dua `checkAndReserve` paralel (`Promise.all`) user sama → tepat satu ok; (f) redis melempar → `unavailable`; (g) `grantChatXp` dengan `accountCreatedAt` < 7 hari atau `joinedAt` < 24 jam → `{granted:false, reason:'too_new'}` tanpa memanggil redis; (h) level_id sebelum ≠ sesudah → `level_up:true`.
- [ ] **Step 2:** `node --test test/discordChatXp.test.js` → FAIL.
- [ ] **Step 3: Implementasi.** Urutan cek: global (`INCR dcxp:g:<menit>` EX 120, >600 tolak) → cooldown `SET dcxp:cd:<uid> 1 EX 60 NX` → duplikat (`LRANGE dcxp:h:<uid> 0 4`) → kuota (`INCR dcxp:d:<uid>:<wibDay>` EX 172800, >cap tolak) → catat hash (`LPUSH`+`LTRIM 0 4`+`EXPIRE 86400`). `grantChatXp`: cari link by `discord_id` (404 bila tak ada), baca `userXP.level_id` lama, `addUserXP({userId, baseAmount: BASE})`, bandingkan `result.level?.id`. `deps` = `{redis, prisma, addUserXP}` agar bisa di-fake.
- [ ] **Step 4:** tes PASS.
- [ ] **Step 5: Commit** `feat(discord): endpoint chat-xp dengan anti-spam Redis`.

### Task 3: Bot — modul config, api, nonce, embed + OAuth aman

**Files:**
- Create: `nanimeid-bot/src/config.js`, `src/api.js`, `src/nonceStore.js`, `src/embeds.js`, `src/authServer.js`
- Modify: `nanimeid-bot/index.js` (jadi wiring saja), `package.json` (`"test": "node --test test/"`)
- Test: `nanimeid-bot/test/nonceStore.test.js`

**Interfaces:**
- Produces: `config` (`{DISCORD_TOKEN, CLIENT_ID, API_URL, BOT_SECRET, PUBLIC_BASE_URL, PORT, GUILD_ID, CHAT_XP_CHANNEL_IDS:Set<string>, ...google}`); `api(path, body) → Promise<{status:number, ok:boolean, data:any|null, text:string}>` (selalu `X-Bot-Secret`, timeout 10 dtk via `AbortSignal.timeout`, pakai `fetch` bawaan Node — buang `node-fetch`); `createNonceStore({ttlMs=600000, now=Date.now}) → {issue(discordId):string, consume(nonce):string|null}`; `statusEmbed(data):EmbedBuilder`, `dailyEmbed(data)`, `claimEmbed(data)`; `startAuthServer(nonceStore)`.

- [ ] **Step 1: Tes gagal** — `consume(issue('1'))==='1'`; consume kedua → `null`; nonce tak dikenal → `null`; lewat TTL (fake `now`) → `null`; `issue` dua kali menghasilkan nilai beda panjang ≥ 32.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implementasi.** `/login` → `${PUBLIC_BASE_URL}/auth/google?n=<nonce>`; `/auth/google` tolak bila nonce tak ada di store (cek tanpa consume — tambahkan `peek(nonce)`); `state=nonce`; callback `consume(state)` dulu → null = 400 "Link login kedaluwarsa, jalankan /login lagi." Error ke browser hanya pesan generik; detail di `console.error`. Tombol & `/check` pakai `statusEmbed` yang sama. `listen(PORT,'127.0.0.1')` dipertahankan. Bersihkan nonce kedaluwarsa tiap 5 menit.
- [ ] **Step 4:** `npm test` PASS; `node -e "require('./src/embeds')"` OK.
- [ ] **Step 5: Commit** `fix: OAuth state pakai nonce sekali pakai, semua call kirim bot secret`.

### Task 4: Bot — XP dari chat

**Files:**
- Create: `nanimeid-bot/src/chatFilter.js`, `src/chatXp.js`
- Modify: `nanimeid-bot/index.js` (intents `Guilds, GuildMessages, MessageContent, DirectMessages`; daftar `messageCreate`)
- Test: `nanimeid-bot/test/chatFilter.test.js`

**Interfaces:**
- Consumes: `api`, `config` (Task 3).
- Produces: `meaningfulText(content):string`; `passesFilter({content, isBot, isWebhook, isSystem, inGuild, channelId, channelIds:Set, accountCreatedAt:Date, joinedAt:Date|null, now:Date}) → {ok:boolean, reason?:string}`; `contentHash(text):string` (sha256 hex dari teks bermakna lowercase); `createLocalCooldown(ms=60000)` → `{hit(userId, now):boolean}`; `handleMessage(message)`.

- [ ] **Step 1: Tes gagal** — `meaningfulText('<:pog:123> <@456> https://x.y 😂')===''`; `passesFilter` tolak: `'aaaaaaaa bb'` (unik < 4), `'halo'` (< 8), `'halohalohalo'` (1 kata), bot, webhook, channel lain, akun 6 hari, joinedAt 23 jam, `joinedAt:null`; terima `'anime ini seru banget'` dari akun 30 hari/join 3 hari di channel terdaftar; `contentHash('Halo Semua')===contentHash('halo   semua')`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implementasi.** `handleMessage`: filter → cooldown lokal → `api('discord/chat-xp', {...})`; abaikan semua non-granted diam-diam; `level_up` → `message.reply({content:'🎉 <@id> naik ke **Level N** — title!', allowedMentions:{users:[id], repliedUser:false}})`. Error jaringan hanya `console.warn`. `CHAT_XP_CHANNEL_IDS` kosong → fitur mati.
- [ ] **Step 4:** `npm test` PASS.
- [ ] **Step 5: Commit** `feat: XP NanimeID dari chat di channel terpilih`.

### Task 5: Deploy + verifikasi + catatan

**Files:** Modify: `nanimeid-bot/progress.md`, `nanimeid-dev-be/progress.md`, `nanimeid-bot/.env` (`CHAT_XP_CHANNEL_IDS`)

- [ ] **Step 1:** User menyalakan Message Content Intent di Developer Portal & memberi ID channel #general.
- [ ] **Step 2:** Deploy bot ke `/home/mahesa/api/bot` (backup dulu, salin `index.js`, `src/`, `package*.json`, `.env`; `npm ci --omit=dev` bila deps berubah) → `pm2 restart bot-dc`; log berisi `Logged in as`.
- [ ] **Step 3:** Deploy backend (staging `~/deploy_staging/<TS>`, backup `~/deploy_backups/<TS>`, md5 abaikan CRLF) → `pm2 reload api-utama`. Smoke: `POST /2.1.0/discord/resolve` tanpa header → 401; dengan header → 404/200; `POST /2.1.0/discord/chat-xp` tanpa header → 401.
- [ ] **Step 4:** Tes manual Discord: `/login` → link berisi `n=`; `/check`; chat di #general → XP bertambah sekali per menit.
- [ ] **Step 5:** Tulis entri progress (kedua repo, saling rujuk), commit & push bot; commit backend.
