require('dotenv').config();

const { Client, GatewayIntentBits, Events, REST, Routes, Partials, ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, AttachmentBuilder, ApplicationCommandOptionType } = require('discord.js');
const express = require('express');
const { resolveUserId, getPublicProfile, API_URL: NANIME_API } = require('./src/nanimeApi');
const { renderProfileCard } = require('./src/profileCard');

// Cooldown /profile per user (render gambar cukup berat)
const PROFILE_COOLDOWN_MS = 10000;
const profileCooldown = new Map();

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const API_URL = process.env.API_URL;
const CLIENT_ID_GOOGLE = process.env.CLIENT_ID_GOOGLE;
const CLIENT_SECRET_GOOGLE = process.env.CLIENT_SECRET_GOOGLE;
const PORT = process.env.PORT || 3001;
const GUILD_ID = process.env.GUILD_ID;
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || `http://192.168.0.102:${PORT}`;

if (!DISCORD_TOKEN) {
  console.error('Missing DISCORD_TOKEN in .env');
  process.exit(1);
}

if (!CLIENT_ID) {
  console.error('Missing CLIENT_ID in .env');
  process.exit(1);
}

if (!API_URL) {
  console.error('Missing API_URL in .env');
  process.exit(1);
}

if (!CLIENT_ID_GOOGLE || !CLIENT_SECRET_GOOGLE) {
  console.error('Missing CLIENT_ID_GOOGLE or CLIENT_SECRET_GOOGLE in .env');
  process.exit(1);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.DirectMessages], partials: [Partials.Channel] });

client.once(Events.ClientReady, (c) => {
  console.log(`Logged in as ${c.user.tag}`);
  const permissions = 8;
  const scopes = ['bot', 'applications.commands'];
  const inviteUrl = `https://discord.com/api/oauth2/authorize?client_id=${CLIENT_ID}&permissions=${permissions}&scope=${encodeURIComponent(scopes.join(' '))}`;
  console.log('Invite the bot using this URL:');
  console.log(inviteUrl);
  const commands = [
    {
      name: 'login',
      description: 'Hubungkan akun Discord ke NanimeID via Google',
      dm_permission: true,
    },
    {
      name: 'check',
      description: 'Cek status akun NanimeID dari Discord ID kamu',
      dm_permission: true,
    },
    {
      name: 'profile',
      description: 'Tampilkan kartu profil NanimeID',
      dm_permission: true,
      options: [
        {
          name: 'user',
          description: 'Member yang mau dilihat profilnya (kosongkan untuk profil kamu)',
          type: ApplicationCommandOptionType.User,
          required: false,
        },
      ],
    },
    {
      name: 'checkin',
      description: 'Cek dan klaim daily reward NanimeID',
      dm_permission: true,
    },
  ];
  const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);
  const globalRoute = Routes.applicationCommands(CLIENT_ID);
  rest.put(globalRoute, { body: commands })
    .then(() => console.log('Registered global commands'))
    .catch((e) => console.error('Failed to register global commands:', e));
  if (GUILD_ID) {
    const guildRoute = Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID);
    rest.put(guildRoute, { body: commands })
      .then(() => console.log('Registered guild commands'))
      .catch((e) => console.error('Failed to register guild commands:', e));
  }
});

client.on('error', (err) => {
  console.error('Discord client error:', err);
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'login') {
        const link = `${PUBLIC_BASE_URL}/auth/google?discord_id=${interaction.user.id}`;
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setLabel('Login via Google')
            .setStyle(ButtonStyle.Link)
            .setURL(link),
          new ButtonBuilder()
            .setCustomId('check_status')
            .setLabel('Cek Status Akun')
            .setStyle(ButtonStyle.Secondary)
        );
        await interaction.reply({ content: 'Pilih aksi:', components: [row], ephemeral: true });
        return;
      }
      if (interaction.commandName === 'profile') {
        await handleProfile(interaction);
        return;
      }
      if (interaction.commandName === 'check') {
        const resp = await fetch(`${API_URL}discord/resolve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ discord_id: interaction.user.id }),
        });
        const text = await resp.text();
        if (resp.ok) {
          let payload;
          try { payload = JSON.parse(text); } catch { payload = null; }
          if (payload && payload.message === 'OK' && payload.data) {
            const d = payload.data;
            const embed = new EmbedBuilder()
              .setTitle('Status Akun NanimeID')
              .setColor(0x00b894);
            const userBlock = d.user || {};
            const googleMasked = d.google || null;
            const linking = d.linking || {};
            const bio = typeof d.bio === 'string' ? d.bio : null;
            const level = d.level || {};
            const vip = d.vip || {};
            const wallet = d.wallet || {};
            const fields = [];
            if (userBlock && (userBlock.id !== undefined || userBlock.username)) {
              fields.push({ name: 'User', value: `ID: ${userBlock.id ?? '-'}\nUsername: ${userBlock.username ?? '-'}`, inline: true });
            }
            if (googleMasked) {
              fields.push({ name: 'Google', value: String(googleMasked), inline: true });
            }
            if (linking && (linking.linked || linking.updated)) {
              fields.push({ name: 'Linking', value: `Linked: ${linking.linked || '-'}\nUpdated: ${linking.updated || '-'}`, inline: true });
            }
            if (level && (level.number !== undefined || level.title)) {
              fields.push({ name: 'Level', value: `Level: ${level.number ?? '-'}\nTitle: ${level.title ?? '-'}\nXP Total: ${level.xp_required_total ?? '-'}`, inline: true });
            }
            if (vip && (vip.level || vip.status)) {
              fields.push({ name: 'VIP', value: `Level: ${vip.level ?? '-'}\nStatus: ${vip.status ?? '-'}\nStart: ${vip.start ?? '-'}\nEnd: ${vip.end ?? '-'}`, inline: true });
            }
            if (wallet && (wallet.coins !== undefined)) {
              const walletUpdated = wallet.updated ? `\nUpdated: ${wallet.updated}` : '';
              fields.push({ name: 'Wallet', value: `Coins: ${wallet.coins}${walletUpdated}`, inline: true });
            }
            if (fields.length) embed.addFields(fields);
            if (bio) embed.addFields({ name: 'Bio', value: String(bio).slice(0, 1000), inline: false });
            await interaction.reply({ embeds: [embed], ephemeral: true });
          } else {
            await interaction.reply({ content: text, ephemeral: true });
          }
        } else if (resp.status === 404) {
          await interaction.reply({ content: 'Akun Discord belum terhubung. Silakan lakukan linking terlebih dahulu.', ephemeral: true });
        } else {
          await interaction.reply({ content: `Gagal cek status (${resp.status}).`, ephemeral: true });
        }
        return;
      }
      if (interaction.commandName === 'checkin') {
        const resp = await fetch(`${API_URL}discord/daily/preview`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Bot-Secret': process.env.DISCORD_BOT_API_SECRET || '' },
          body: JSON.stringify({ discord_id: interaction.user.id }),
        });
        const text = await resp.text();
        if (resp.ok) {
          let payload;
          try { payload = JSON.parse(text); } catch { payload = null; }
          if (payload && payload.message === 'OK' && payload.data) {
            const d = payload.data;
            const embed = new EmbedBuilder()
              .setTitle('Daily Reward')
              .setColor(0xf1c40f)
              .addFields(
                { name: 'Hari', value: String(d.day_number ?? '-'), inline: true },
                { name: 'Streak', value: String(d.streak ?? '-'), inline: true },
                { name: 'Tersedia', value: String(d.available ?? false), inline: true },
              );
            const type = d.type || '-';
            const reward = d.reward || {};
            let rewardDesc = `Tipe: ${type}`;
            if (type === 'COIN' && reward.coins_amount !== undefined) rewardDesc += `\nCoins: ${reward.coins_amount}`;
            if (type === 'BORDER' && reward.border_id) rewardDesc += `\nBorder ID: ${reward.border_id}`;
            if (type === 'VOUCHER' && reward.voucher_meta) rewardDesc += `\nVoucher: ${typeof reward.voucher_meta === 'string' ? reward.voucher_meta : JSON.stringify(reward.voucher_meta)}`;
            if (type === 'REDEEM_CODE' && reward.redeem_code_tpl) rewardDesc += `\nKode Template: ${reward.redeem_code_tpl}`;
            embed.addFields({ name: 'Reward', value: rewardDesc, inline: false });
            if (d.alreadyClaimed) embed.addFields({ name: 'Status', value: 'Sudah klaim hari ini', inline: false });
            const components = [];
            if (d.available && !d.alreadyClaimed) {
              const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                  .setCustomId('daily_claim')
                  .setLabel('Claim Sekarang')
                  .setStyle(ButtonStyle.Success)
              );
              components.push(row);
            }
            await interaction.reply({ embeds: [embed], components, ephemeral: true });
          } else {
            await interaction.reply({ content: text, ephemeral: true });
          }
        } else if (resp.status === 404) {
          await interaction.reply({ content: 'Akun Discord belum terhubung. Silakan lakukan linking terlebih dahulu.', ephemeral: true });
        } else {
          await interaction.reply({ content: `Gagal preview (${resp.status}).`, ephemeral: true });
        }
        return;
      }
      return;
    }
    if (interaction.isButton()) {
      if (interaction.customId === 'check_status') {
        const resp = await fetch(`${API_URL}discord/resolve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ discord_id: interaction.user.id }),
        });
        const text = await resp.text();
        if (resp.ok) {
          let payload;
          try { payload = JSON.parse(text); } catch { payload = null; }
          if (payload && payload.message === 'OK' && payload.data) {
            const d = payload.data;
            const embed = new EmbedBuilder()
              .setTitle('Status Akun NanimeID')
              .setColor(0x00b894);
            const userBlock = d.user || {};
            const googleMasked = d.google || null;
            const linking = d.linking || {};
            const bio = typeof d.bio === 'string' ? d.bio : null;
            const level = d.level || {};
            const vip = d.vip || {};
            const wallet = d.wallet || {};
            const fields = [];
            if (userBlock && (userBlock.id !== undefined || userBlock.username)) {
              fields.push({ name: 'User', value: `ID: ${userBlock.id ?? '-'}\nUsername: ${userBlock.username ?? '-'}`, inline: true });
            }
            if (googleMasked) fields.push({ name: 'Google', value: String(googleMasked), inline: true });
            if (linking && (linking.linked || linking.updated)) fields.push({ name: 'Linking', value: `Linked: ${linking.linked || '-'}\nUpdated: ${linking.updated || '-'}`, inline: true });
            if (level && (level.number !== undefined || level.title)) fields.push({ name: 'Level', value: `Level: ${level.number ?? '-'}\nTitle: ${level.title ?? '-'}\nXP Total: ${level.xp_required_total ?? '-'}`, inline: true });
            if (vip && (vip.level || vip.status)) fields.push({ name: 'VIP', value: `Level: ${vip.level ?? '-'}\nStatus: ${vip.status ?? '-'}\nStart: ${vip.start ?? '-'}\nEnd: ${vip.end ?? '-'}`, inline: true });
            if (wallet && (wallet.coins !== undefined)) fields.push({ name: 'Wallet', value: `Coins: ${wallet.coins}${wallet.updated ? `\nUpdated: ${wallet.updated}` : ''}`, inline: true });
            if (fields.length) embed.addFields(fields);
            if (bio) embed.addFields({ name: 'Bio', value: String(bio).slice(0, 1000), inline: false });
            await interaction.reply({ embeds: [embed], ephemeral: true });
          } else {
            await interaction.reply({ content: text, ephemeral: true });
          }
        } else if (resp.status === 404) {
          await interaction.reply({ content: 'Akun Discord belum terhubung. Silakan lakukan linking terlebih dahulu.', ephemeral: true });
        } else {
          await interaction.reply({ content: `Gagal cek status (${resp.status}).`, ephemeral: true });
        }
        return;
      }
      if (interaction.customId === 'daily_claim') {
        await interaction.deferReply({ ephemeral: true });
        const resp = await fetch(`${API_URL}discord/daily/claim`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Bot-Secret': process.env.DISCORD_BOT_API_SECRET || '' },
          body: JSON.stringify({ discord_id: interaction.user.id }),
        });
        const text = await resp.text();
        if (resp.ok) {
          let payload;
          try { payload = JSON.parse(text); } catch { payload = null; }
          if (payload && payload.message === 'OK' && payload.data) {
            const d = payload.data;
            const granted = d.granted || {};
            const embed = new EmbedBuilder()
              .setTitle('Daily Reward Claimed')
              .setColor(0x2ecc71)
              .addFields(
                { name: 'Hari', value: String(d.day_number ?? '-'), inline: true },
                { name: 'Streak', value: String(d.streak ?? '-'), inline: true },
                { name: 'Status', value: String(d.message ?? 'claimed'), inline: true },
              );
            let desc = `Tipe: ${granted.type || '-'}`;
            if (granted.type === 'COIN' && granted.coins !== undefined) desc += `\nCoins: ${granted.coins}`;
            embed.addFields({ name: 'Reward', value: desc, inline: false });
            await interaction.editReply({ embeds: [embed] });
          } else {
            await interaction.editReply({ content: text });
          }
        } else if (resp.status === 409) {
          await interaction.editReply({ content: 'Kamu sudah klaim reward hari ini.' });
        } else if (resp.status === 404) {
          await interaction.editReply({ content: 'Akun Discord belum terhubung atau reward tidak tersedia.' });
        } else {
          await interaction.editReply({ content: `Gagal claim (${resp.status}).` });
        }
        return;
      }
    }
  } catch (e) {
    try { if (!interaction.replied) await interaction.reply({ content: 'Terjadi kesalahan.', ephemeral: true }); } catch {}
    console.error('Interaction error:', e);
  }
});

async function handleProfile(interaction) {
  const target = interaction.options.getUser('user') || interaction.user;
  const self = target.id === interaction.user.id;
  const now = Date.now();
  const last = profileCooldown.get(interaction.user.id) || 0;
  if (now - last < PROFILE_COOLDOWN_MS) {
    const wait = Math.ceil((PROFILE_COOLDOWN_MS - (now - last)) / 1000);
    await interaction.reply({ content: `Tunggu ${wait} detik lagi ya sebelum pakai /profile.`, ephemeral: true });
    return;
  }
  if (target.bot) {
    await interaction.reply({ content: 'Bot tidak punya profil NanimeID.', ephemeral: true });
    return;
  }
  profileCooldown.set(interaction.user.id, now);
  await interaction.deferReply();
  try {
    const userId = await resolveUserId(target.id);
    if (!userId) {
      await interaction.editReply(self
        ? 'Akun Discord kamu belum terhubung ke NanimeID. Jalankan **/login** dulu, lalu coba /profile lagi.'
        : `**${target.username}** belum menghubungkan akun NanimeID.`);
      return;
    }
    const payload = await getPublicProfile(userId);
    if (!payload?.profile) {
      await interaction.editReply('Profil tidak bisa dimuat sekarang. Coba lagi sebentar lagi.');
      return;
    }
    const png = await renderProfileCard(payload, { assetBase: NANIME_API });
    const file = new AttachmentBuilder(png, { name: 'profile.png' });
    await interaction.editReply({ files: [file] });
  } catch (e) {
    console.error('profile error:', e);
    profileCooldown.delete(interaction.user.id);
    await interaction.editReply('Terjadi kesalahan saat membuat kartu profil.').catch(() => {});
  }
}

setInterval(() => {
  const cutoff = Date.now() - PROFILE_COOLDOWN_MS;
  for (const [k, v] of profileCooldown) if (v < cutoff) profileCooldown.delete(k);
}, 60000).unref();

client.login(DISCORD_TOKEN).catch((err) => {
  console.error('Failed to login to Discord:', err);
  process.exit(1);
});

const app = express();

const fetch = (...args) => import('node-fetch').then(({ default: fetch }) => fetch(...args));

app.get('/', (req, res) => {
  res.type('text/plain').send('NanimeID Bot Auth Server');
});

app.get('/auth/google', (req, res) => {
  const discordId = req.query.discord_id;
  if (!discordId) return res.status(400).json({ message: 'discord_id is required' });
  const redirectUri = `${PUBLIC_BASE_URL}/auth/google/callback`;
  const params = new URLSearchParams({
    client_id: CLIENT_ID_GOOGLE,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'offline',
    prompt: 'consent',
    state: String(discordId),
  });
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  res.redirect(url);
});

app.get('/auth/google/callback', async (req, res) => {
  try {
    const code = req.query.code;
    const state = req.query.state;
    if (!code || !state) return res.status(400).json({ message: 'invalid callback params' });
    const discordId = String(state);
    const redirectUri = `${PUBLIC_BASE_URL}/auth/google/callback`;
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: code,
        client_id: CLIENT_ID_GOOGLE,
        client_secret: CLIENT_SECRET_GOOGLE,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });
    if (!tokenResp.ok) {
      const text = await tokenResp.text();
      return res.status(400).json({ message: 'token exchange failed', detail: text });
    }
    const tokenJson = await tokenResp.json();
    const idToken = tokenJson.id_token;
    if (!idToken) return res.status(400).json({ message: 'id_token not found' });
    const linkResp = await fetch(`${API_URL}discord/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_token: idToken, discord_id: discordId }),
    });
    const text = await linkResp.text();
    if (linkResp.ok) {
      return res.redirect('https://discord.com/channels/@me/1438215910103056547');
    }
    res.status(linkResp.status).type('application/json').send(text);
  } catch (e) {
    res.status(500).json({ message: 'internal error', error: String(e) });
  }
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Auth server listening on ${PUBLIC_BASE_URL}`);
});

