/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/anime.js
 * Description : Finds anime via Jikan (MyAnimeList data) and returns the
 *               matching animeani.web.app link, built with the site's own
 *               URL rule:  /anime/<english-title-slug>-<mal_id>
 *               Also: animu GIF/sticker/quote commands in banner style.
 * ============================================================================ */

const axios = require('axios');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const webp = require('node-webpmux');
const crypto = require('crypto');
const settings = require('../settings');

const ANIMEANI_BASE = 'https://animeani.web.app/anime';
const JIKAN_BASE = 'https://api.jikan.moe/v4';
const ANIMU_BASE = 'https://api.some-random-api.com/animu';
const REQUEST_TIMEOUT_MS = 15000;
const MAX_RESULTS = 5;

const SUPPORTED_TYPES = [
    'nom', 'poke', 'cry', 'kiss', 'pat', 'hug', 'wink', 'face-palm', 'quote'
];

// Common abbreviations -> full titles (Jikan search can't resolve these)
const ALIASES = {
    jjk: 'jujutsu kaisen',
    aot: 'attack on titan',
    snk: 'attack on titan',
    mha: 'my hero academia',
    bnha: 'my hero academia',
    hxh: 'hunter x hunter',
    opm: 'one punch man',
    fma: 'fullmetal alchemist',
    fmab: 'fullmetal alchemist brotherhood',
    csm: 'chainsaw man',
    dbz: 'dragon ball z',
    dbs: 'dragon ball super',
    sao: 'sword art online',
    tybw: 'bleach thousand-year blood war',
    kny: 'demon slayer',
    'demonslayer': 'demon slayer',
    'solo': 'solo leveling',
    tokyoghoul: 'tokyo ghoul',
    onepiece: 'one piece',
    nnt: 'seven deadly sins',
    ds: 'demon slayer'
};

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatAnimeBanner(lines, headerTag = '🎌 𝐀𝐍𝐈𝐌𝐄') {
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

/* ----------------------------- URL building ------------------------------ */

function slugify(text) {
    return String(text || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/['’]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

/**
 * animeani.web.app rule (confirmed from real links):
 *   jujutsu-kaisen-season-2-51009
 *   bleach-thousand-year-blood-war-41467
 *   solo-leveling-52299
 *   -52741                (no English title -> empty slug)
 * i.e. slugify(title_english) + '-' + mal_id
 */
function buildAnimeaniUrl(item) {
    return `${ANIMEANI_BASE}/${slugify(item.title_english)}-${item.mal_id}`;
}

/* ---------------------------- Jikan helpers ------------------------------ */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function jikanGet(endpoint, params) {
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const res = await axios.get(`${JIKAN_BASE}${endpoint}`, {
                params,
                timeout: 10000
            });
            return res.data;
        } catch (err) {
            const status = err?.response?.status;
            // Jikan rate limit / transient errors -> back off and retry
            if (status === 429 || status >= 500 || !status) {
                await sleep(800 * (attempt + 1));
                continue;
            }
            return null; // 404 etc.
        }
    }
    return null;
}

function toResult(item) {
    const year = item.year || item.aired?.prop?.from?.year || '';
    return {
        malId: item.mal_id,
        title: item.title_english || item.title || 'Unknown',
        type: item.type || 'N/A',
        year,
        episodes: item.episodes ?? '?',
        score: item.score ?? 'N/A',
        url: buildAnimeaniUrl(item)
    };
}

async function searchAnime(query) {
    const data = await jikanGet('/anime', {
        q: query,
        limit: 10,
        sfw: true,
        order_by: 'popularity',
        sort: 'asc'
    });
    const list = Array.isArray(data?.data) ? data.data : [];

    const seen = new Set();
    const out = [];
    for (const item of list) {
        if (!item?.mal_id || seen.has(item.mal_id)) continue;
        seen.add(item.mal_id);
        out.push(toResult(item));
        if (out.length >= MAX_RESULTS) break;
    }
    return out;
}

async function getAnimeById(malId) {
    const data = await jikanGet(`/anime/${malId}`);
    return data?.data?.mal_id ? toResult(data.data) : null;
}

/* ---------------------------- Query handling ----------------------------- */

function expandAliases(query) {
    return query
        .split(/\s+/)
        .map((word) => ALIASES[word.toLowerCase()] || word)
        .join(' ')
        .trim();
}

// Pull a MAL id out of: a number, an animeani URL, a slug-id, or a MAL URL
function extractMalId(raw) {
    const text = String(raw || '').trim();

    if (/^\d{1,7}$/.test(text)) return Number(text);

    const ani = text.match(/animeani\.web\.app\/anime\/[^\s?#/]*?-(\d+)(?:[/?#]|$)/i);
    if (ani) return Number(ani[1]);

    const mal = text.match(/myanimelist\.net\/anime\/(\d+)/i);
    if (mal) return Number(mal[1]);

    if (/^[a-z0-9-]*-\d+$/i.test(text)) {
        return Number(text.match(/-(\d+)$/)[1]);
    }
    return null;
}

/* ------------------------------ Lookup flow ------------------------------ */

async function handleAnimeLookup(sock, chatId, message, query, prefix) {
    const cleanQuery = String(query || '').trim();

    if (!cleanQuery) {
        await sock.sendMessage(
            chatId,
            {
                text: formatAnimeBanner([
                    `𝐔𝐬𝐚𝐠𝐞 : *${prefix}anime <title>*`,
                    `𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : ${prefix}anime jujutsu kaisen season 2`,
                    `𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : ${prefix}anime solo leveling`,
                    `𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : ${prefix}anime 52299  (MAL id)`,
                    `𝐁𝐲    : ${getBrandTitle()}`
                ], '🎌 𝐀𝐍𝐈𝐌𝐄 𝐋𝐈𝐍𝐊𝐒')
            },
            { quoted: message }
        );
        return;
    }

    let results = [];

    // 1. Direct id / URL -> exact anime
    const malId = extractMalId(cleanQuery);
    if (malId) {
        const exact = await getAnimeById(malId);
        if (exact) results = [exact];
    }

    // 2. Title search (with abbreviation expansion)
    if (results.length === 0) {
        results = await searchAnime(expandAliases(cleanQuery));
    }

    if (results.length === 0) {
        await sock.sendMessage(
            chatId,
            {
                text: formatAnimeBanner([
                    `❌ 𝐍𝐨 𝐫𝐞𝐬𝐮𝐥𝐭𝐬 𝐟𝐨𝐮𝐧𝐝 𝐟𝐨𝐫 : *${cleanQuery}*`,
                    '𝐓𝐢𝐩 : Try the full title, e.g. "jujutsu kaisen season 2"',
                    `𝐁𝐲  : ${getBrandTitle()}`
                ], '⚠️ 𝐀𝐍𝐈𝐌𝐄 𝐍𝐎𝐓 𝐅𝐎𝐔𝐍𝐃')
            },
            { quoted: message }
        );
        return;
    }

    const lines = results.map((r, i) => {
        const meta = [r.type, r.year, `⭐ ${r.score}`, `Eps: ${r.episodes}`]
            .filter(Boolean)
            .join(' | ');
        return `${i + 1}. ${r.title}\n   ${meta}\n   ▶️ ${r.url}`;
    });

    await sock.sendMessage(
        chatId,
        {
            text: formatAnimeBanner([
                `𝐐𝐮𝐞𝐫𝐲 : ${cleanQuery}`,
                '',
                ...lines,
                '',
                `𝐁𝐲    : ${getBrandTitle()}`
            ], '🔎 𝐀𝐍𝐈𝐌𝐄 𝐑𝐄𝐒𝐔𝐋𝐓𝐒')
        },
        { quoted: message }
    );
}

/* ---------------------------- Animu (stickers) --------------------------- */

function normalizeType(input) {
    const lower = String(input || '').trim().toLowerCase();
    if (!lower) return '';
    if (lower === 'facepalm' || lower === 'face_palm') return 'face-palm';
    if (lower === 'quote' || lower === 'animu-quote' || lower === 'animuquote') return 'quote';
    return lower;
}

function resolveRawText(message, args) {
    if (Array.isArray(args) && args.length > 0) {
        return args.join(' ').trim();
    }
    if (typeof args === 'string' && args.trim()) {
        return args.trim();
    }

    const m = message?.message || {};
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
}

function resolveSubArg(message, args) {
    const raw = resolveRawText(message, args);
    if (!raw) return '';
    const cleaned = raw.replace(/^[.!#/\\]?(?:animu|anime)\b/i, '').trim();
    return cleaned ? cleaned.split(/\s+/)[0] : '';
}

function runFfmpeg(args) {
    return new Promise((resolve, reject) => {
        execFile('ffmpeg', args, { timeout: 25000 }, (err, _stdout, stderr) => {
            if (err) {
                reject(new Error(stderr || err.message || 'FFmpeg execution failed'));
                return;
            }
            resolve();
        });
    });
}

function buildExifBuffer(packname, author) {
    const json = {
        'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
        'sticker-pack-name': packname,
        'sticker-pack-publisher': author,
        emojis: ['🎌']
    };
    const exifAttr = Buffer.from([
        0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x16, 0x00, 0x00, 0x00
    ]);
    const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
    const exif = Buffer.concat([exifAttr, jsonBuffer]);
    exif.writeUIntLE(jsonBuffer.length, 14, 4);
    return exif;
}

async function convertMediaToSticker(mediaBuffer, isAnimated) {
    const tmpDir = path.join(process.cwd(), 'tmp');
    if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
    }

    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inputExt = isAnimated ? 'gif' : 'jpg';
    const input = path.join(tmpDir, `animu_${stamp}.${inputExt}`);
    const output = path.join(tmpDir, `animu_${stamp}.webp`);

    try {
        fs.writeFileSync(input, mediaBuffer);

        const vfFilter = isAnimated
            ? 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,fps=15'
            : 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000';

        const ffmpegArgs = [
            '-y',
            '-i', input,
            '-vf', vfFilter,
            '-c:v', 'libwebp',
            '-preset', 'default',
            '-loop', '0',
            '-vsync', '0',
            '-pix_fmt', 'yuva420p',
            '-quality', isAnimated ? '60' : '75',
            '-compression_level', '6',
            output
        ];

        await runFfmpeg(ffmpegArgs);

        const webpBuffer = fs.readFileSync(output);
        const img = new webp.Image();
        await img.load(webpBuffer);
        img.exif = buildExifBuffer(getBrandTitle(), settings?.author || 'TresforWrld');

        return await img.save(null);
    } finally {
        try { fs.unlinkSync(input); } catch (_) {}
        try { fs.unlinkSync(output); } catch (_) {}
    }
}

function formatQuoteText(quotePayload) {
    if (!quotePayload) return '';
    if (typeof quotePayload === 'string') return quotePayload.trim();
    if (typeof quotePayload === 'object') {
        const text = quotePayload.quote || quotePayload.text || '';
        const character = quotePayload.character || quotePayload.author || '';
        const anime = quotePayload.anime || '';
        const lines = [];
        if (text) lines.push(`"${text}"`);
        if (character) lines.push(`𝐂𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫 : ${character}`);
        if (anime) lines.push(`𝐀𝐧𝐢𝐦𝐞      : ${anime}`);
        return lines.join('\n');
    }
    return '';
}

async function sendAnimu(sock, chatId, message, type) {
    const endpoint = `${ANIMU_BASE}/${type}`;
    const res = await axios.get(endpoint, { timeout: REQUEST_TIMEOUT_MS });
    const data = res.data || {};

    if (data.link) {
        const link = String(data.link).trim();
        const cleanUrl = link.split('?')[0].toLowerCase();
        const isGifLink = cleanUrl.endsWith('.gif');
        const isImageLink = /\.(jpg|jpeg|png|webp)$/.test(cleanUrl);

        if (isGifLink || isImageLink) {
            try {
                const resp = await axios.get(link, {
                    responseType: 'arraybuffer',
                    timeout: REQUEST_TIMEOUT_MS,
                    headers: { 'User-Agent': 'Mozilla/5.0' }
                });
                const mediaBuf = Buffer.from(resp.data);
                const stickerBuf = await convertMediaToSticker(mediaBuf, isGifLink);
                await sock.sendMessage(
                    chatId,
                    { sticker: stickerBuf },
                    { quoted: message }
                );
                return;
            } catch (error) {
                console.error('[ANIME] Error converting media to sticker:', error?.message || error);
            }
        }

        try {
            await sock.sendMessage(
                chatId,
                {
                    image: { url: link },
                    caption: formatAnimeBanner([
                        `𝐓𝐲𝐩𝐞 : ${type}`,
                        `𝐁𝐲   : ${getBrandTitle()}`
                    ], '🎌 𝐀𝐍𝐈𝐌𝐄 𝐌𝐄𝐃𝐈𝐀')
                },
                { quoted: message }
            );
            return;
        } catch (_) {}
    }

    const formattedQuote = formatQuoteText(data.quote);
    if (formattedQuote) {
        await sock.sendMessage(
            chatId,
            {
                text: formatAnimeBanner([
                    formattedQuote,
                    '',
                    `𝐁𝐲 : ${getBrandTitle()}`
                ], '💬 𝐀𝐍𝐈𝐌𝐄 𝐐𝐔𝐎𝐓𝐄')
            },
            { quoted: message }
        );
        return;
    }

    await sock.sendMessage(
        chatId,
        {
            text: formatAnimeBanner([
                '❌ 𝐅𝐞𝐭𝐜𝐡 𝐅𝐚𝐢𝐥𝐞𝐝',
                '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐟𝐞𝐭𝐜𝐡 𝐚𝐧𝐢𝐦𝐮.'
            ], '⚠️ 𝐀𝐍𝐈𝐌𝐄 𝐄𝐑𝐑𝐎𝐑')
        },
        { quoted: message }
    );
}

/* --------------------------- Main command handler ------------------------ */

async function animeCommand(sock, chatId, message, args) {
    const prefix = settings?.prefix || '.';
    const rawText = resolveRawText(message, args);
    const cleanedQuery = rawText.replace(/^[.!#/\\]?(?:animu|anime)\b/i, '').trim();
    const subArg = resolveSubArg(message, args);
    const sub = normalizeType(subArg);

    try {
        if (!sock || !chatId || !message?.key) return;

        const isExplicitAnimeCmd = /^[.!#/\\]?anime\b/i.test(rawText);
        if (isExplicitAnimeCmd || (cleanedQuery && !SUPPORTED_TYPES.includes(sub))) {
            await handleAnimeLookup(sock, chatId, message, cleanedQuery, prefix);
            return;
        }

        if (!sub) {
            let typesList = SUPPORTED_TYPES.join(', ');
            try {
                const res = await axios.get(ANIMU_BASE, { timeout: 8000 });
                if (Array.isArray(res.data?.types) && res.data.types.length > 0) {
                    typesList = res.data.types
                        .map((s) => String(s).replace(/^\/?animu\/?/i, ''))
                        .filter(Boolean)
                        .join(', ');
                }
            } catch (_) {}

            await sock.sendMessage(
                chatId,
                {
                    text: formatAnimeBanner([
                        `𝐔𝐬𝐚𝐠𝐞  : *${prefix}animu <type>*`,
                        `𝐓𝐲𝐩𝐞𝐬 : ${typesList}`,
                        `𝐁𝐲    : ${getBrandTitle()}`
                    ], '🎌 𝐀𝐍𝐈𝐌𝐄 𝐌𝐄𝐍𝐔')
                },
                { quoted: message }
            );
            return;
        }

        await sendAnimu(sock, chatId, message, sub);
    } catch (err) {
        console.error('[ANIME] Error in anime command:', err?.message || err);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAnimeBanner([
                        '❌ 𝐀𝐧𝐢𝐦𝐞 𝐄𝐫𝐫𝐨𝐫',
                        '𝐀𝐧 𝐞𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝 𝐰𝐡𝐢𝐥𝐞 𝐟𝐞𝐭𝐜𝐡𝐢𝐧𝐠 𝐚𝐧𝐢𝐦𝐞.'
                    ], '⚠️ 𝐀𝐍𝐈𝐌𝐄 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (_) {}
    }
}

module.exports = { animeCommand };
