/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/waifu.js
 * Description : Headerless 4-column data/waifus.csv character collector,
 *               virtual wallet, and trading game supporting both male and
 *               female anime characters with .character primary command.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const settings = require('../settings');
const { formatCatTime } = require('../lib/time');
const { formatError } = require('../lib/uiFormat');

const DATA_DIR = path.join(__dirname, '../data');
const DB_FILE = path.join(DATA_DIR, 'waifu_economy.json');
const CSV_FILE = path.join(DATA_DIR, 'waifus.csv');
const ANILIST_BASE = 'https://graphql.anilist.co';

const activeSpawns = new Map(); // chatId -> spawn object
const characterMetaCache = new Map(); // anilistId -> { name, series, gender }
const SPAWN_TTL_MS = 2 * 60 * 1000;
const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const STARTER_BALANCE = 300;

let cachedCsvCards = null;

const BROWSER_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'application/json, image/avif, image/webp, image/apng, image/*, */*;q=0.8'
};

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatCharacterBanner(lines, headerTag = '🎭 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐓𝐑𝐀𝐃𝐄') {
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

function parseCsvLine(line) {
    const fields = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        const next = line[i + 1];
        if (ch === '"') {
            if (inQuotes && next === '"') {
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === ',' && !inQuotes) {
            fields.push(current.trim());
            current = '';
        } else {
            current += ch;
        }
    }
    fields.push(current.trim());
    return fields;
}

function isUsableImageUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed)) return false;
    if (/questionmark|no-image|default_avatar|placeholder/i.test(trimmed)) return false;
    return true;
}

function inferRarityAndValue(rowIndex, anilistId) {
    const seed = ((rowIndex * 37) + (anilistId || 0)) % 100;
    if (seed < 12) return { rarity: 'Mythic', value: 2500 };
    if (seed < 40) return { rarity: 'SSR', value: 1200 };
    if (seed < 75) return { rarity: 'Rare', value: 650 };
    return { rarity: 'Common', value: 350 };
}

function loadCsvCatalog(forceReload = false) {
    if (Array.isArray(cachedCsvCards) && cachedCsvCards.length > 0 && !forceReload) {
        return cachedCsvCards;
    }

    try {
        if (!fs.existsSync(CSV_FILE)) return [];
        const raw = fs.readFileSync(CSV_FILE, 'utf8').replace(/^\uFEFF/, '');
        const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (!lines.length) return [];

        const cards = [];
        for (let i = 0; i < lines.length; i++) {
            const cols = parseCsvLine(lines[i]);
            if (cols.length < 2) continue;

            const col0 = String(cols[0] || '').trim();
            const col1 = String(cols[1] || '').trim();
            const col2 = String(cols[2] || '').trim();
            const col3 = String(cols[3] || '').trim();

            // Skip accidental header row if present
            if (i === 0 && /^https?:\/\//i.test(col0) === false && /^https?:\/\//i.test(col1) === false) {
                continue;
            }

            const charUrl = /^https?:\/\//i.test(col0) ? col0 : '';
            const imageUrl = isUsableImageUrl(col1) ? col1 : (isUsableImageUrl(col0) ? col0 : '');
            if (!imageUrl) continue;

            const idMatch = charUrl.match(/\/character\/(\d+)/i) || imageUrl.match(/\/b?(\d+)-/i);
            const anilistId = idMatch ? Number(idMatch[1]) : (i + 1);
            const { rarity, value } = inferRarityAndValue(i, anilistId);

            cards.push({
                index: cards.length + 1,
                anilistId,
                code: `CHR-${anilistId}`,
                name: `Character #${anilistId}`,
                series: col3 || 'Anime Character',
                source: col2 || 'AniList CDN',
                characterUrl: charUrl,
                imageUrl,
                rarity,
                value
            });
        }

        cachedCsvCards = cards;
        return cards;
    } catch (err) {
        console.error('[CHARACTER] Failed reading data/waifus.csv:', err?.message || err);
        return [];
    }
}

async function resolveAniListCharacterMeta(card) {
    if (!card?.anilistId) return card;
    if (characterMetaCache.has(card.anilistId)) {
        const cached = characterMetaCache.get(card.anilistId);
        return {
            ...card,
            name: cached.name || card.name,
            series: cached.series || card.series,
            gender: cached.gender || ''
        };
    }

    try {
        const gql = `
            query ($id: Int) {
                Character(id: $id) {
                    name { full }
                    gender
                    media(perPage: 1, sort: POPULARITY_DESC) {
                        nodes {
                            title { english romaji }
                        }
                    }
                }
            }
        `;
        const res = await axios.post(
            ANILIST_BASE,
            { query: gql, variables: { id: card.anilistId } },
            {
                timeout: 8000,
                headers: {
                    ...BROWSER_HEADERS,
                    'Content-Type': 'application/json'
                }
            }
        );

        const charNode = res?.data?.data?.Character;
        const fullName = charNode?.name?.full ? String(charNode.name.full).trim() : '';
        const mediaNode = charNode?.media?.nodes?.[0];
        const seriesTitle = mediaNode?.title?.english || mediaNode?.title?.romaji || '';
        const gender = charNode?.gender ? String(charNode.gender).trim() : '';

        const meta = {
            name: fullName || card.name,
            series: seriesTitle || card.series,
            gender
        };
        characterMetaCache.set(card.anilistId, meta);

        return {
            ...card,
            name: meta.name,
            series: meta.series,
            gender: meta.gender
        };
    } catch (_) {
        return card;
    }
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
        console.error('[CHARACTER] Failed saving database:', err?.message || err);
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

function isValidImageResponse(buf, contentType = '') {
    if (!Buffer.isBuffer(buf) || buf.length < 1024) return false;
    const ct = String(contentType || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) {
        return false;
    }
    const textStart = buf.slice(0, 64).toString('utf8').trim().toLowerCase();
    if (textStart.startsWith('<!doctype') || textStart.startsWith('<html') || textStart.startsWith('{')) {
        return false;
    }
    return true;
}

async function downloadBuffer(url) {
    if (!isUsableImageUrl(url)) return null;
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 18000,
        maxRedirects: 5,
        maxContentLength: 12 * 1024 * 1024,
        headers: BROWSER_HEADERS
    });
    const buf = Buffer.from(res.data || '');
    const ct = res.headers?.['content-type'] || '';
    return isValidImageResponse(buf, ct) ? buf : null;
}

function pickCsvSpawnCard() {
    const catalog = loadCsvCatalog();
    if (!catalog.length) return null;

    const roll = Math.random() * 100;
    let targetRarity = 'Common';
    if (roll < 12) targetRarity = 'Mythic';
    else if (roll < 40) targetRarity = 'SSR';
    else if (roll < 75) targetRarity = 'Rare';

    const pool = catalog.filter((c) => c.rarity === targetRarity);
    const source = pool.length ? pool : catalog;
    const base = source[Math.floor(Math.random() * source.length)];
    const uid = `${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 89 + 10)}`;

    return {
        ...base,
        uid,
        claimedAt: formatCatTime()
    };
}

async function fetchCsvCardBuffer(card, catalog) {
    // 1. Exact CSV card imageUrl
    try {
        const buf = await downloadBuffer(card?.imageUrl);
        if (buf) return buf;
    } catch (_) {}

    // 2. Fallback to another verified CSV entry in data/waifus.csv
    if (Array.isArray(catalog) && catalog.length > 0) {
        for (let attempt = 0; attempt < 5; attempt++) {
            const alt = catalog[Math.floor(Math.random() * catalog.length)];
            try {
                const buf = await downloadBuffer(alt.imageUrl);
                if (buf) return buf;
            } catch (_) {}
        }
    }

    return null;
}

async function handleCharacterClaim(sock, chatId, message) {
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
        anilistId: spawn.anilistId,
        code: spawn.code,
        name: spawn.name,
        series: spawn.series,
        gender: spawn.gender || '',
        rarity: spawn.rarity,
        value: spawn.value,
        imageUrl: spawn.imageUrl,
        characterUrl: spawn.characterUrl || '',
        claimedAt: formatCatTime()
    });
    saveDb(db);

    const tag = senderJid ? `@${String(senderJid).split('@')[0]}` : 'Player';
    await sock.sendMessage(
        chatId,
        {
            text: formatCharacterBanner([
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

async function characterCommand(sock, chatId, message, args = []) {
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
        const catalog = loadCsvCatalog();

        if (!catalog.length) {
            await sock.sendMessage(
                chatId,
                { text: formatError('📁 𝐂𝐀𝐓𝐀𝐋𝐎𝐆 𝐄𝐌𝐏𝐓𝐘', 'No valid character cards found in data/waifus.csv.') },
                { quoted: message }
            );
            return;
        }

        // 1. Wallet & Rank
        if (sub === 'wallet' || sub === 'bal' || sub === 'balance' || sub === 'rank') {
            const db = loadDb();
            const user = ensureUser(db, senderJid);
            saveDb(db);
            const rank = getCollectorRank(user.harem.length, user.balance);

            await sock.sendMessage(
                chatId,
                {
                    text: formatCharacterBanner([
                        `𝐏𝐥𝐚𝐲𝐞𝐫     : ${senderTag}`,
                        `𝐑𝐚𝐧𝐤       : ${rank}`,
                        `𝐖𝐚𝐥𝐥𝐞𝐭     : ¥${user.balance}`,
                        `𝐂𝐨𝐥𝐥𝐞𝐜𝐭𝐢𝐨𝐧 : ${user.harem.length} / ${catalog.length} 𝐜𝐚𝐫𝐝𝐬`,
                        `𝐓𝐢𝐦𝐞       : ${formatCatTime()}`
                    ], '👛 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐖𝐀𝐋𝐋𝐄𝐓'),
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
                        text: formatCharacterBanner([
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
                    text: formatCharacterBanner([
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

        // 3. Collection / Harem
        if (sub === 'harem' || sub === 'collection' || sub === 'bag' || sub === 'list') {
            const db = loadDb();
            const user = ensureUser(db, senderJid);
            saveDb(db);

            if (!user.harem.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatCharacterBanner([
                            `📭 ${senderTag} 𝐡𝐚𝐬 𝐧𝐨 𝐜𝐚𝐫𝐝𝐬 𝐲𝐞𝐭.`,
                            `𝐒𝐩𝐚𝐰𝐧 𝐟𝐫𝐨𝐦 ${catalog.length} 𝐜𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫𝐬 𝐰𝐢𝐭𝐡 *${prefix}character*!`
                        ], '🎭 𝐂𝐎𝐋𝐋𝐄𝐂𝐓𝐈𝐎𝐍'),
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
            listLines.push(`𝐕𝐢𝐞𝐰 : *${prefix}character view <id>* | 𝐒𝐞𝐥𝐥 : *${prefix}character sell <id>*`);
            listLines.push(`𝐆𝐢𝐟𝐭 : *${prefix}character gift @user <id>* | 𝐏𝐚𝐲 : *${prefix}character pay @user <amt>*`);

            await sock.sendMessage(
                chatId,
                {
                    text: formatCharacterBanner(listLines, `🎭 𝐂𝐎𝐋𝐋𝐄𝐂𝐓𝐈𝐎𝐍 (${user.harem.length})`),
                    ...(senderJid ? { mentions: [senderJid] } : {})
                },
                { quoted: message }
            );
            return;
        }

        // 4. View Character Card With CSV Artwork
        if (sub === 'view' || sub === 'card' || sub === 'show') {
            const targetId = String(parts[1] || '').replace(/^#/, '').trim();
            if (!targetId) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatCharacterBanner([
                            `⚠️ 𝐔𝐬𝐚𝐠𝐞 : *${prefix}character view <id>*`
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
                        text: formatCharacterBanner([
                            `❌ 𝐂𝐚𝐫𝐝 #${targetId} 𝐧𝐨𝐭 𝐟𝐨𝐮𝐧𝐝 𝐢𝐧 𝐲𝐨𝐮𝐫 𝐜𝐨𝐥𝐥𝐞𝐜𝐭𝐢𝐨𝐧.`
                        ], '🖼️ 𝐂𝐀𝐑𝐃 𝐕𝐈𝐄𝐖')
                    },
                    { quoted: message }
                );
                return;
            }

            const caption = formatCharacterBanner([
                `♪ 𝐍𝐚𝐦𝐞    : ${card.name} (${card.code || 'CARD'})`,
                `🎬 𝐒𝐞𝐫𝐢𝐞𝐬  : ${card.series}`,
                ...(card.gender ? [`⚧ 𝐆𝐞𝐧𝐝𝐞𝐫  : ${card.gender}`] : []),
                `⭐ 𝐑𝐚𝐫𝐢𝐭𝐲  : ${getRarityBadge(card.rarity)}`,
                `💰 𝐕𝐚𝐥𝐮𝐞   : ¥${card.value}`,
                `🆔 𝐂𝐚𝐫𝐝 𝐈𝐃 : #${card.uid}`,
                `𝐎𝐰𝐧𝐞𝐫     : ${senderTag}`,
                `𝐂𝐥𝐚𝐢𝐦𝐞𝐝   : ${card.claimedAt || formatCatTime()}`
            ], '🖼️ 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐂𝐀𝐑𝐃');

            const imgBuf = await fetchCsvCardBuffer(card, catalog);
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
                        text: formatCharacterBanner([
                            `⚠️ 𝐔𝐬𝐚𝐠𝐞 : *${prefix}character sell <id>*`,
                            `𝐂𝐡𝐞𝐜𝐤 𝐈𝐃𝐬 𝐰𝐢𝐭𝐡 *${prefix}character harem*`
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
                        text: formatCharacterBanner([
                            `❌ 𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 #${targetId} 𝐧𝐨𝐭 𝐟𝐨𝐮𝐧𝐝 𝐢𝐧 𝐲𝐨𝐮𝐫 𝐜𝐨𝐥𝐥𝐞𝐜𝐭𝐢𝐨𝐧.`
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
                    text: formatCharacterBanner([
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
                        text: formatCharacterBanner([
                            `⚠️ 𝐔𝐬𝐚𝐠𝐞 : *${prefix}character pay @user <amount>*`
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
                        text: formatCharacterBanner([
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
                    text: formatCharacterBanner([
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
                        text: formatCharacterBanner([
                            `⚠️ 𝐔𝐬𝐚𝐠𝐞 : *${prefix}character gift @user <id>*`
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
                        text: formatCharacterBanner([
                            `❌ 𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 #${charId} 𝐧𝐨𝐭 𝐟𝐨𝐮𝐧𝐝 𝐢𝐧 𝐲𝐨𝐮𝐫 𝐜𝐨𝐥𝐥𝐞𝐜𝐭𝐢𝐨𝐧.`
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
                    text: formatCharacterBanner([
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

        // 8. Default: Spawn Character Card Directly From data/waifus.csv
        const picked = pickCsvSpawnCard();
        const spawned = await resolveAniListCharacterMeta(picked);
        const imgBuf = await fetchCsvCardBuffer(spawned, catalog);
        const expiresAt = Date.now() + SPAWN_TTL_MS;

        activeSpawns.set(chatId, { ...spawned, expiresAt });

        setTimeout(() => {
            const cur = activeSpawns.get(chatId);
            if (cur && cur.expiresAt === expiresAt) {
                activeSpawns.delete(chatId);
            }
        }, SPAWN_TTL_MS + 500);

        const caption = formatCharacterBanner([
            '✨ 𝐀 𝐖𝐢𝐥𝐝 𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 𝐀𝐩𝐩𝐞𝐚𝐫𝐞𝐝!',
            `♪ 𝐍𝐚𝐦𝐞    : ${spawned.name} (${spawned.code})`,
            `🎬 𝐒𝐞𝐫𝐢𝐞𝐬  : ${spawned.series}`,
            ...(spawned.gender ? [`⚧ 𝐆𝐞𝐧𝐝𝐞𝐫  : ${spawned.gender}`] : []),
            `⭐ 𝐑𝐚𝐫𝐢𝐭𝐲  : ${getRarityBadge(spawned.rarity)} (¥${spawned.value})`,
            `🆔 𝐂𝐚𝐫𝐝 𝐈𝐃 : #${spawned.uid}`,
            '',
            '𝐑𝐞𝐩𝐥𝐲 *claim* 𝐰𝐢𝐭𝐡𝐢𝐧 𝟐 𝐦𝐢𝐧𝐬 𝐭𝐨 𝐜𝐥𝐚𝐢𝐦!',
            `𝐖𝐚𝐥𝐥𝐞𝐭 : *${prefix}character wallet* | *${prefix}character daily*`,
            `𝐓𝐢𝐦𝐞   : ${formatCatTime()}`
        ], `🎭 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐒𝐏𝐀𝐖𝐍 (${catalog.length})`);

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
        console.error('[CHARACTER] Command error:', err?.message || err);
        try {
            await sock.sendMessage(
                chatId,
                { text: formatError('⚠️ 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐄𝐑𝐑𝐎𝐑', err?.message || 'Could not process character command.') },
                { quoted: message }
            );
        } catch (_) {}
    }
}

module.exports = characterCommand;
module.exports.handleCharacterClaim = handleCharacterClaim;
module.exports.handleWaifuClaim = handleCharacterClaim;
