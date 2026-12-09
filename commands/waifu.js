/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/waifu.js
 * Description : Full 339-character anime/waifu collector, virtual wallet, and
 *               player-to-player trading/gifting game with reliable image
 *               fetching, buffer validation, CAT timestamps, and TRESFOR-XD
 *               banner formatting.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const settings = require('../settings');
const { formatCatTime } = require('../lib/time');
const WAIFU_ROSTER = require('../data/waifu_roster');

const DATA_DIR = path.join(__dirname, '../data');
const DB_FILE = path.join(DATA_DIR, 'waifu_economy.json');

const activeSpawns = new Map(); // chatId -> spawn object
const imageUrlCache = new Map(); // characterName -> direct image URL
const SPAWN_TTL_MS = 2 * 60 * 1000;
const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const STARTER_BALANCE = 300;

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatWaifuBanner(lines, headerTag = '🌸 𝐖𝐀𝐈𝐅𝐔 𝐓𝐑𝐀𝐃𝐄') {
    const brand = getBrandTitle();
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function getRarityBadge(rarity) {
    switch (String(rarity || '').toLowerCase()) {
        case 'mythic':
            return '👑 𝐌𝐘𝐓𝐇𝐈𝐂';
        case 'ssr':
            return '💎 𝐒𝐒𝐑';
        case 'rare':
            return '🔥 𝐑𝐀𝐑𝐄';
        default:
            return '🌿 𝐂𝐎𝐌𝐌𝐎𝐍';
    }
}

function getCollectorRank(collectionCount = 0, balance = 0) {
    const score = collectionCount * 30 + Math.floor(balance / 50);
    if (score >= 600) return '👑 𝐀𝐧𝐢𝐦𝐞 𝐓𝐫𝐚𝐝𝐞 𝐄𝐦𝐩𝐞𝐫𝐨𝐫';
    if (score >= 300) return '💎 𝐌𝐚𝐬𝐭𝐞𝐫 𝐂𝐨𝐥𝐥𝐞𝐜𝐭𝐨𝐫';
    if (score >= 120) return '🔥 𝐒𝐞𝐚𝐬𝐨𝐧𝐞𝐝 𝐓𝐫𝐚𝐝𝐞𝐫';
    if (score >= 45) return '⚡ 𝐑𝐢𝐬𝐢𝐧𝐠 𝐂𝐥𝐚𝐢𝐦𝐞𝐫';
    return '🌱 𝐍𝐞𝐰 𝐂𝐨𝐥𝐥𝐞𝐜𝐭𝐨𝐫';
}

function loadDb() {
    try {
        if (!fs.existsSync(DB_FILE)) return { users: {} };
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object'
            ? { users: parsed.users || {} }
            : { users: {} };
    } catch (_) {
        return { users: {} };
    }
}

function saveDb(db) {
    try {
        if (!fs.existsSync(DATA_DIR)) {
            fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
    } catch (err) {
        console.error('[WAIFU] Failed saving database:', err?.message || err);
    }
}

function ensureUser(db, jid) {
    const key = String(jid || 'unknown');
    if (!db.users[key]) {
        db.users[key] = {
            balance: STARTER_BALANCE,
            lastDaily: 0,
            harem: []
        };
    }
    if (!Array.isArray(db.users[key].harem)) {
        db.users[key].harem = [];
    }
    if (typeof db.users[key].balance !== 'number') {
        db.users[key].balance = STARTER_BALANCE;
    }
    return db.users[key];
}

function getMessageText(message) {
    const m = message?.message || {};
    return String(
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
}

function getSenderJid(message) {
    return (
        message?.key?.participant ||
        message?.key?.participantPn ||
        message?.participant ||
        message?.key?.remoteJid ||
        ''
    );
}

function getMentionedJids(message) {
    const m = message?.message || {};
    const ctx =
        m?.extendedTextMessage?.contextInfo ||
        m?.imageMessage?.contextInfo ||
        m?.videoMessage?.contextInfo ||
        {};
    return Array.isArray(ctx.mentionedJid) ? ctx.mentionedJid : [];
}

function isValidImageBuffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 1024) return false;
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isPng =
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47;
    const isWebp =
        buf.length >= 12 &&
        buf.slice(0, 4).toString('ascii') === 'RIFF' &&
        buf.slice(8, 12).toString('ascii') === 'WEBP';
    return isJpeg || isPng || isWebp;
}

async function downloadBuffer(url) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 15000,
        maxContentLength: 10 * 1024 * 1024,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TRESFOR-XD/2.0',
            'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
        }
    });
    const buf = Buffer.from(res.data);
    return isValidImageBuffer(buf) ? buf : null;
}

// --- Fetch Character-Matched Artwork With Reliable Fallbacks ---
async function fetchCharacterImageBuffer(characterName) {
    const cleanName = String(characterName || '')
        .replace(/\s*\([^)]*\)/g, '')
        .trim();

    if (cleanName && imageUrlCache.has(cleanName)) {
        try {
            const cachedUrl = imageUrlCache.get(cleanName);
            const buf = await downloadBuffer(cachedUrl);
            if (buf) return { buffer: buf, imageUrl: cachedUrl };
        } catch (err) {
            console.log(`[WAIFU IMG] Cached URL failed for ${cleanName}:`, err?.response?.status || err?.message);
            imageUrlCache.delete(cleanName);
        }
    }

    // 1. Fast anime artwork APIs first (less prone to IP rate limits than Jikan)
    const fastEndpoints = [
        'https://api.waifu.pics/sfw/waifu',
        'https://api.waifu.pics/sfw/neko',
        'https://nekos.best/api/v2/waifu'
    ];

    for (const url of fastEndpoints) {
        try {
            const res = await axios.get(url, {
                timeout: 10000,
                headers: { 'User-Agent': 'TRESFOR-XD-Bot/2.0' }
            });
            const imgUrl =
                res?.data?.url ||
                res?.data?.results?.[0]?.url ||
                '';
            if (typeof imgUrl === 'string' && /^https?:\/\//i.test(imgUrl)) {
                const buf = await downloadBuffer(imgUrl);
                if (buf) return { buffer: buf, imageUrl: imgUrl };
            }
        } catch (err) {
            console.log(`[WAIFU IMG] Fallback ${url} failed:`, err?.response?.status || err?.message);
        }
    }

    // 2. Try Jikan (MyAnimeList) Character Artwork Lookup
    if (cleanName) {
        try {
            const jikanUrl = `https://api.jikan.moe/v4/characters?q=${encodeURIComponent(cleanName)}&limit=1`;
            const res = await axios.get(jikanUrl, {
                timeout: 10000,
                headers: { 'User-Agent': 'TRESFOR-XD-Bot/2.0' }
            });
            const charData = Array.isArray(res?.data?.data) ? res.data.data[0] : null;
            const imgUrl =
                charData?.images?.jpg?.image_url ||
                charData?.images?.webp?.image_url ||
                '';

            if (typeof imgUrl === 'string' && /^https?:\/\//i.test(imgUrl) && !imgUrl.includes('questionmark')) {
                const buf = await downloadBuffer(imgUrl);
                if (buf) {
                    imageUrlCache.set(cleanName, imgUrl);
                    return { buffer: buf, imageUrl: imgUrl };
                }
            }
        } catch (err) {
            console.log(`[WAIFU IMG] Jikan lookup failed for ${cleanName}:`, err?.response?.status || err?.message);
        }
    }

    console.log(`[WAIFU IMG] All image sources failed for ${cleanName || 'character'}, sending text fallback.`);
    return { buffer: null, imageUrl: '' };
}

// --- Pick Rarity-Weighted Character From 339-Character Roster ---
function pickSpawnCharacter() {
    const roll = Math.random() * 100;
    let targetRarity = 'Common';
    if (roll < 12) targetRarity = 'Mythic';
    else if (roll < 42) targetRarity = 'SSR';
    else if (roll < 80) targetRarity = 'Rare';

    const pool = WAIFU_ROSTER.filter((c) => c.rarity === targetRarity);
    const source = pool.length ? pool : WAIFU_ROSTER;
    const base = source[Math.floor(Math.random() * source.length)];
    const uid = `${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 89 + 10)}`;

    return {
        uid,
        code: base.code,
        name: base.name,
        series: base.series,
        rarity: base.rarity,
        value: base.value,
        claimedAt: formatCatTime()
    };
}

// --- Claim Active Spawn When User Replies "claim" ---
async function handleWaifuClaim(sock, chatId, message) {
    const spawn = activeSpawns.get(chatId);
    if (!spawn) return false;

    if (Date.now() > spawn.expiresAt) {
        activeSpawns.delete(chatId);
        return false;
    }

    const text = getMessageText(message).toLowerCase();
    if (!/^claim\b/.test(text)) return false;

    activeSpawns.delete(chatId);

    const senderJid = getSenderJid(message);
    const db = loadDb();
    const user = ensureUser(db, senderJid);
    user.harem.push({
        uid: spawn.uid,
        code: spawn.code,
        name: spawn.name,
        series: spawn.series,
        rarity: spawn.rarity,
        value: spawn.value,
        imageUrl: spawn.imageUrl || '',
        claimedAt: formatCatTime()
    });
    saveDb(db);

    const tag = senderJid ? `@${String(senderJid).split('@')[0]}` : 'Player';
    await sock.sendMessage(
        chatId,
        {
            text: formatWaifuBanner([
                '🎉 𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 𝐂𝐥𝐚𝐢𝐦𝐞𝐝!',
                `𝐂𝐥𝐚𝐢𝐦𝐞𝐫   : ${tag}`,
                `𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 : ${spawn.name} (${spawn.code})`,
                `𝐑𝐚𝐫𝐢𝐭𝐲    : ${getRarityBadge(spawn.rarity)}`,
                `𝐒𝐞𝐫𝐢𝐞𝐬    : ${spawn.series}`,
                `𝐂𝐚𝐫𝐝 𝐈𝐃   : #${spawn.uid} (𝐕𝐚𝐥𝐮𝐞: ¥${spawn.value})`,
                `𝐓𝐢𝐦𝐞      : ${formatCatTime()}`
            ], '✨ 𝐍𝐄𝐖 𝐂𝐋𝐀𝐈𝐌'),
            ...(senderJid ? { mentions: [senderJid] } : {})
        },
        { quoted: message }
    );

    return true;
}

// --- Main Waifu & Trading Command Handler ---
async function waifuCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const prefix = settings?.prefix || '.';
        const rawText = getMessageText(message);
        const parts = Array.isArray(args) && args.length
            ? args.map((a) => String(a).trim())
            : rawText.split(/\s+/).slice(1);

        const sub = String(parts[0] || '').toLowerCase();
        const senderJid = getSenderJid(message);
        const senderTag = senderJid ? `@${String(senderJid).split('@')[0]}` : 'Player';

        // 1. Wallet & Rank
        if (sub === 'wallet' || sub === 'bal' || sub === 'balance' || sub === 'rank') {
            const db = loadDb();
            const user = ensureUser(db, senderJid);
            saveDb(db);
            const rank = getCollectorRank(user.harem.length, user.balance);

            await sock.sendMessage(
                chatId,
                {
                    text: formatWaifuBanner([
                        `𝐏𝐥𝐚𝐲𝐞𝐫     : ${senderTag}`,
                        `𝐑𝐚𝐧𝐤       : ${rank}`,
                        `𝐖𝐚𝐥𝐥𝐞𝐭     : ¥${user.balance}`,
                        `𝐂𝐨𝐥𝐥𝐞𝐜𝐭𝐢𝐨𝐧 : ${user.harem.length} / ${WAIFU_ROSTER.length} 𝐜𝐚𝐫𝐝𝐬`,
                        `𝐓𝐢𝐦𝐞       : ${formatCatTime()}`
                    ], '👛 𝐖𝐀𝐈𝐅𝐔 𝐖𝐀𝐋𝐋𝐄𝐓'),
                    ...(senderJid ? { mentions: [senderJid] } : {})
                },
                { quoted: message }
            );
            return;
        }

        // 2. Daily Reward
        if (sub === 'daily') {
            const db = loadDb();
            const user = ensureUser(db, senderJid);
            const now = Date.now();
            const remaining = DAILY_COOLDOWN_MS - (now - (user.lastDaily || 0));

            if (remaining > 0) {
                const hrs = Math.ceil(remaining / (60 * 60 * 1000));
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatWaifuBanner([
                            '⏳ 𝐃𝐚𝐢𝐥𝐲 𝐀𝐥𝐫𝐞𝐚𝐝𝐲 𝐂𝐥𝐚𝐢𝐦𝐞𝐝',
                            `𝐂𝐨𝐦𝐞 𝐛𝐚𝐜𝐤 𝐢𝐧 ~${hrs} 𝐡𝐨𝐮𝐫(𝐬).`,
                            `𝐓𝐢𝐦𝐞 : ${formatCatTime()}`
                        ], '🎁 𝐃𝐀𝐈𝐋𝐘 𝐑𝐄𝐖𝐀𝐑𝐃')
                    },
                    { quoted: message }
                );
                return;
            }

            const bonus = 200;
            user.balance += bonus;
            user.lastDaily = now;
            saveDb(db);

            await sock.sendMessage(
                chatId,
                {
                    text: formatWaifuBanner([
                        '🎁 𝐃𝐚𝐢𝐥𝐲 𝐁𝐨𝐧𝐮𝐬 𝐂𝐥𝐚𝐢𝐦𝐞𝐝!',
                        `𝐏𝐥𝐚𝐲𝐞𝐫  : ${senderTag}`,
                        `𝐑𝐞𝐰𝐚𝐫𝐝  : +¥${bonus}`,
                        `𝐁𝐚𝐥𝐚𝐧𝐜𝐞 : ¥${user.balance}`,
                        `𝐓𝐢𝐦𝐞    : ${formatCatTime()}`
                    ], '🎁 𝐃𝐀𝐈𝐋𝐘 𝐑𝐄𝐖𝐀𝐑𝐃'),
                    ...(senderJid ? { mentions: [senderJid] } : {})
                },
                { quoted: message }
            );
            return;
        }

        // 3. Harem / Collection
        if (sub === 'harem' || sub === 'bag' || sub === 'list') {
            const db = loadDb();
            const user = ensureUser(db, senderJid);
            saveDb(db);

            if (!user.harem.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatWaifuBanner([
                            `📭 ${senderTag} 𝐡𝐚𝐬 𝐧𝐨 𝐜𝐚𝐫𝐝𝐬 𝐲𝐞𝐭.`,
                            `𝐒𝐩𝐚𝐰𝐧 𝐟𝐫𝐨𝐦 ${WAIFU_ROSTER.length} 𝐜𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫𝐬 𝐰𝐢𝐭𝐡 *${prefix}waifu*!`
                        ], '🌸 𝐇𝐀𝐑𝐄𝐌'),
                        ...(senderJid ? { mentions: [senderJid] } : {})
                    },
                    { quoted: message }
                );
                return;
            }

            const listLines = user.harem.slice(-12).map(
                (item, idx) => `${idx + 1}. #${item.uid} ${item.name} [${item.rarity}] — ¥${item.value}`
            );
            listLines.push('');
            listLines.push(`𝐕𝐢𝐞𝐰 : *${prefix}waifu view <id>* | 𝐒𝐞𝐥𝐥 : *${prefix}waifu sell <id>*`);
            listLines.push(`𝐆𝐢𝐟𝐭 : *${prefix}waifu gift @user <id>* | 𝐏𝐚𝐲 : *${prefix}waifu pay @user <amt>*`);

            await sock.sendMessage(
                chatId,
                {
                    text: formatWaifuBanner(listLines, `🌸 𝐂𝐎𝐋𝐋𝐄𝐂𝐓𝐈𝐎𝐍 (${user.harem.length})`),
                    ...(senderJid ? { mentions: [senderJid] } : {})
                },
                { quoted: message }
            );
            return;
        }

        // 4. View Character Card With Artwork
        if (sub === 'view' || sub === 'card' || sub === 'show') {
            const targetId = String(parts[1] || '').replace(/^#/, '').trim();
            if (!targetId) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatWaifuBanner([
                            `⚠️ 𝐔𝐬𝐚𝐠𝐞 : *${prefix}waifu view <id>*`
                        ], '🖼️ 𝐂𝐀𝐑𝐃 𝐕𝐈𝐄𝐖')
                    },
                    { quoted: message }
                );
                return;
            }

            const db = loadDb();
            const user = ensureUser(db, senderJid);
            const card = user.harem.find((c) => String(c.uid).toLowerCase() === targetId.toLowerCase());

            if (!card) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatWaifuBanner([
                            `❌ 𝐂𝐚𝐫𝐝 #${targetId} 𝐧𝐨𝐭 𝐟𝐨𝐮𝐧𝐝 𝐢𝐧 𝐲𝐨𝐮𝐫 𝐡𝐚𝐫𝐞𝐦.`
                        ], '🖼️ 𝐂𝐀𝐑𝐃 𝐕𝐈𝐄𝐖')
                    },
                    { quoted: message }
                );
                return;
            }

            const caption = formatWaifuBanner([
                `♪ 𝐍𝐚𝐦𝐞    : ${card.name} (${card.code || 'CARD'})`,
                `🎬 𝐒𝐞𝐫𝐢𝐞𝐬  : ${card.series}`,
                `⭐ 𝐑𝐚𝐫𝐢𝐭𝐲  : ${getRarityBadge(card.rarity)}`,
                `💰 𝐕𝐚𝐥𝐮𝐞   : ¥${card.value}`,
                `🆔 𝐂𝐚𝐫𝐝 𝐈𝐃 : #${card.uid}`,
                `𝐎𝐰𝐧𝐞𝐫     : ${senderTag}`,
                `𝐂𝐥𝐚𝐢𝐦𝐞𝐝   : ${card.claimedAt || formatCatTime()}`
            ], '🖼️ 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐂𝐀𝐑𝐃');

            const { buffer: imgBuf } = await fetchCharacterImageBuffer(card.name);
            if (imgBuf) {
                await sock.sendMessage(
                    chatId,
                    {
                        image: imgBuf,
                        caption,
                        ...(senderJid ? { mentions: [senderJid] } : {})
                    },
                    { quoted: message }
                );
            } else {
                await sock.sendMessage(
                    chatId,
                    {
                        text: caption,
                        ...(senderJid ? { mentions: [senderJid] } : {})
                    },
                    { quoted: message }
                );
            }
            return;
        }

        // 5. Sell Character to Market
        if (sub === 'sell') {
            const targetId = String(parts[1] || '').replace(/^#/, '').trim();
            if (!targetId) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatWaifuBanner([
                            `⚠️ 𝐔𝐬𝐚𝐠𝐞 : *${prefix}waifu sell <id>*`,
                            `𝐂𝐡𝐞𝐜𝐤 𝐈𝐃𝐬 𝐰𝐢𝐭𝐡 *${prefix}waifu harem*`
                        ], '💱 𝐌𝐀𝐑𝐊𝐄𝐓')
                    },
                    { quoted: message }
                );
                return;
            }

            const db = loadDb();
            const user = ensureUser(db, senderJid);
            const idx = user.harem.findIndex((c) => String(c.uid).toLowerCase() === targetId.toLowerCase());

            if (idx === -1) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatWaifuBanner([
                            `❌ 𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 #${targetId} 𝐧𝐨𝐭 𝐟𝐨𝐮𝐧𝐝 𝐢𝐧 𝐲𝐨𝐮𝐫 𝐡𝐚𝐫𝐞𝐦.`
                        ], '💱 𝐌𝐀𝐑𝐊𝐄𝐓')
                    },
                    { quoted: message }
                );
                return;
            }

            const [sold] = user.harem.splice(idx, 1);
            user.balance += sold.value;
            saveDb(db);

            await sock.sendMessage(
                chatId,
                {
                    text: formatWaifuBanner([
                        '💰 𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 𝐒𝐨𝐥𝐝!',
                        `𝐒𝐨𝐥𝐝    : ${sold.name} (#${sold.uid})`,
                        `𝐄𝐚𝐫𝐧𝐞𝐝  : +¥${sold.value}`,
                        `𝐁𝐚𝐥𝐚𝐧𝐜𝐞 : ¥${user.balance}`,
                        `𝐓𝐢𝐦𝐞    : ${formatCatTime()}`
                    ], '💱 𝐌𝐀𝐑𝐊𝐄𝐓')
                },
                { quoted: message }
            );
            return;
        }

        // 6. Pay Virtual Money to Another Member
        if (sub === 'pay' || sub === 'transfer') {
            const mentioned = getMentionedJids(message);
            const targetJid = mentioned[0];
            const amount = Number(parts.find((p, i) => i > 0 && /^\d+$/.test(p)));

            if (!targetJid || !amount || amount <= 0) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatWaifuBanner([
                            `⚠️ 𝐔𝐬𝐚𝐠𝐞 : *${prefix}waifu pay @user <amount>*`
                        ], '💸 𝐓𝐑𝐀𝐍𝐒𝐅𝐄𝐑')
                    },
                    { quoted: message }
                );
                return;
            }

            const db = loadDb();
            const sender = ensureUser(db, senderJid);
            const receiver = ensureUser(db, targetJid);

            if (sender.balance < amount) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatWaifuBanner([
                            '❌ 𝐈𝐧𝐬𝐮𝐟𝐟𝐢𝐜𝐢𝐞𝐧𝐭 𝐁𝐚𝐥𝐚𝐧𝐜𝐞',
                            `𝐘𝐨𝐮𝐫 𝐰𝐚𝐥𝐥𝐞𝐭 : ¥${sender.balance}`
                        ], '💸 𝐓𝐑𝐀𝐍𝐒𝐅𝐄𝐑')
                    },
                    { quoted: message }
                );
                return;
            }

            sender.balance -= amount;
            receiver.balance += amount;
            saveDb(db);

            const recvTag = `@${String(targetJid).split('@')[0]}`;
            await sock.sendMessage(
                chatId,
                {
                    text: formatWaifuBanner([
                        '💸 𝐌𝐨𝐧𝐞𝐲 𝐒𝐞𝐧𝐭!',
                        `𝐅𝐫𝐨𝐦   : ${senderTag}`,
                        `𝐓𝐨     : ${recvTag}`,
                        `𝐀𝐦𝐨𝐮𝐧𝐭 : ¥${amount}`,
                        `𝐓𝐢𝐦𝐞   : ${formatCatTime()}`
                    ], '💸 𝐓𝐑𝐀𝐍𝐒𝐅𝐄𝐑'),
                    mentions: [senderJid, targetJid].filter(Boolean)
                },
                { quoted: message }
            );
            return;
        }

        // 7. Gift / Trade Character to Another Member
        if (sub === 'gift' || sub === 'trade') {
            const mentioned = getMentionedJids(message);
            const targetJid = mentioned[0];
            const charId = String(parts.slice(1).find((p) => !p.startsWith('@')) || '')
                .replace(/^#/, '')
                .trim();

            if (!targetJid || !charId) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatWaifuBanner([
                            `⚠️ 𝐔𝐬𝐚𝐠𝐞 : *${prefix}waifu gift @user <id>*`
                        ], '🤝 𝐓𝐑𝐀𝐃𝐄')
                    },
                    { quoted: message }
                );
                return;
            }

            const db = loadDb();
            const sender = ensureUser(db, senderJid);
            const receiver = ensureUser(db, targetJid);
            const idx = sender.harem.findIndex((c) => String(c.uid).toLowerCase() === charId.toLowerCase());

            if (idx === -1) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatWaifuBanner([
                            `❌ 𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 #${charId} 𝐧𝐨𝐭 𝐟𝐨𝐮𝐧𝐝 𝐢𝐧 𝐲𝐨𝐮𝐫 𝐡𝐚𝐫𝐞𝐦.`
                        ], '🤝 𝐓𝐑𝐀𝐃𝐄')
                    },
                    { quoted: message }
                );
                return;
            }

            const [moved] = sender.harem.splice(idx, 1);
            receiver.harem.push({ ...moved, claimedAt: formatCatTime() });
            saveDb(db);

            const recvTag = `@${String(targetJid).split('@')[0]}`;
            await sock.sendMessage(
                chatId,
                {
                    text: formatWaifuBanner([
                        '🤝 𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 𝐓𝐫𝐚𝐧𝐬𝐟𝐞𝐫𝐫𝐞𝐝!',
                        `𝐅𝐫𝐨𝐦      : ${senderTag}`,
                        `𝐓𝐨        : ${recvTag}`,
                        `𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 : ${moved.name} (#${moved.uid})`,
                        `𝐓𝐢𝐦𝐞      : ${formatCatTime()}`
                    ], '🤝 𝐓𝐑𝐀𝐃𝐄'),
                    mentions: [senderJid, targetJid].filter(Boolean)
                },
                { quoted: message }
            );
            return;
        }

        // 8. Default: Spawn Character Card With Artwork From 339-Character Roster
        const spawned = pickSpawnCharacter();
        const { buffer: imgBuf, imageUrl } = await fetchCharacterImageBuffer(spawned.name);
        const expiresAt = Date.now() + SPAWN_TTL_MS;

        activeSpawns.set(chatId, { ...spawned, imageUrl, expiresAt });

        setTimeout(() => {
            const cur = activeSpawns.get(chatId);
            if (cur && cur.expiresAt === expiresAt) {
                activeSpawns.delete(chatId);
            }
        }, SPAWN_TTL_MS + 500);

        const caption = formatWaifuBanner([
            '✨ 𝐀 𝐖𝐢𝐥𝐝 𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 𝐀𝐩𝐩𝐞𝐚𝐫𝐞𝐝!',
            `♪ 𝐍𝐚𝐦𝐞    : ${spawned.name} (${spawned.code})`,
            `🎬 𝐒𝐞𝐫𝐢𝐞𝐬  : ${spawned.series}`,
            `⭐ 𝐑𝐚𝐫𝐢𝐭𝐲  : ${getRarityBadge(spawned.rarity)} (¥${spawned.value})`,
            `🆔 𝐂𝐚𝐫𝐝 𝐈𝐃 : #${spawned.uid}`,
            '',
            '𝐑𝐞𝐩𝐥𝐲 *claim* 𝐰𝐢𝐭𝐡𝐢𝐧 𝟐 𝐦𝐢𝐧𝐬 𝐭𝐨 𝐜𝐥𝐚𝐢𝐦!',
            `𝐖𝐚𝐥𝐥𝐞𝐭 : *${prefix}waifu wallet* | *${prefix}waifu daily*`,
            `𝐓𝐢𝐦𝐞   : ${formatCatTime()}`
        ], `🌸 𝐖𝐀𝐈𝐅𝐔 𝐒𝐏𝐀𝐖𝐍 (${WAIFU_ROSTER.length})`);

        if (imgBuf) {
            await sock.sendMessage(
                chatId,
                { image: imgBuf, caption },
                { quoted: message }
            );
        } else {
            await sock.sendMessage(
                chatId,
                { text: caption },
                { quoted: message }
            );
        }
    } catch (err) {
        console.error('[WAIFU] Command error:', err?.message || err);
    }
}

module.exports = waifuCommand;
module.exports.handleWaifuClaim = handleWaifuClaim;
