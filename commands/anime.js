/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/anime.js
 * Description : Handles animeani.web.app anime links (<slug>-<id>), anime
 *               lookup/search, and animu GIF/sticker/quote commands in
 *               TRESFOR-XD banner style.
 * ============================================================================ */

const axios = require('axios');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const webp = require('node-webpmux');
const crypto = require('crypto');
const settings = require('../settings');

const ANIMEANI_BASE = 'https://animeani.web.app/anime';
const ANIMU_BASE = 'https://api.some-random-api.com/animu';
const REQUEST_TIMEOUT_MS = 15000;

const SUPPORTED_TYPES = [
    'nom', 'poke', 'cry', 'kiss', 'pat', 'hug', 'wink', 'face-palm', 'quote'
];

// Verified animeani.web.app entries (<slug>-<id>)
const KNOWN_ANIME = [
    {
        id: 16498,
        slug: 'attack-on-titan-16498',
        titles: ['attack on titan', 'aot', 'shingeki no kyojin']
    },
    {
        id: 22319,
        slug: 'tokyo-ghoul-22319',
        titles: ['tokyo ghoul', 'tokyoghoul']
    }
];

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

function slugifyTitle(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/https?:\/\/animeani\.web\.app\/anime\//gi, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function resolveAnimeaniEntry(query) {
    const raw = String(query || '').trim();
    if (!raw) return null;

    // 1. Direct animeani.web.app URL
    const urlMatch = raw.match(/https?:\/\/animeani\.web\.app\/anime\/([a-z0-9-]+?)(?:[/?#]|$)/i);
    if (urlMatch) {
        const slug = urlMatch[1].toLowerCase();
        const idMatch = slug.match(/-(\d+)$/);
        return {
            slug,
            id: idMatch ? Number(idMatch[1]) : null,
            url: `${ANIMEANI_BASE}/${slug}`,
            source: 'direct-url'
        };
    }

    // 2. Direct "<slug>-<digits>" input
    const slugIdMatch = raw.toLowerCase().match(/^([a-z0-9-]+)-(\d+)$/);
    if (slugIdMatch) {
        const slug = `${slugIdMatch[1]}-${slugIdMatch[2]}`;
        return {
            slug,
            id: Number(slugIdMatch[2]),
            url: `${ANIMEANI_BASE}/${slug}`,
            source: 'slug-id'
        };
    }

    // 3. Exact numeric ID match in known entries
    if (/^\d+$/.test(raw)) {
        const numId = Number(raw);
        const byId = KNOWN_ANIME.find((item) => item.id === numId);
        if (byId) {
            return {
                slug: byId.slug,
                id: byId.id,
                url: `${ANIMEANI_BASE}/${byId.slug}`,
                source: 'known-id'
            };
        }
        return null;
    }

    // 4. Title / alias match in known entries
    const normalized = raw.toLowerCase().replace(/\s+/g, ' ').trim();
    const byTitle = KNOWN_ANIME.find(
        (item) =>
            item.slug.includes(slugifyTitle(normalized)) ||
            item.titles.some((t) => t === normalized || t.includes(normalized) || normalized.includes(t))
    );

    if (byTitle) {
        return {
            slug: byTitle.slug,
            id: byTitle.id,
            url: `${ANIMEANI_BASE}/${byTitle.slug}`,
            source: 'known-title'
        };
    }

    return null;
}

async function searchAnimeFallback(query) {
    try {
        const res = await axios.get('https://api.jikan.moe/v4/anime', {
            params: { q: query, limit: 3 },
            timeout: 8000
        });
        const list = Array.isArray(res.data?.data) ? res.data.data : [];
        if (!list.length) return [];

        return list.map((item) => {
            const title = item.title_english || item.title || query;
            const slugBase = slugifyTitle(title);
            const slug = slugBase ? `${slugBase}-${item.mal_id}` : String(item.mal_id);
            return {
                title,
                malId: item.mal_id,
                slug,
                url: `${ANIMEANI_BASE}/${slug}`
            };
        });
    } catch (_) {
        return [];
    }
}

async function handleAnimeLookup(sock, chatId, message, query, prefix) {
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery) {
        const examples = KNOWN_ANIME.map((a) => `• ${a.titles[0]} → ${ANIMEANI_BASE}/${a.slug}`).join('\n');
        await sock.sendMessage(
            chatId,
            {
                text: formatAnimeBanner([
                    `𝐔𝐬𝐚𝐠𝐞 : *${prefix}anime <name or slug-id>*`,
                    examples,
                    `𝐁𝐲    : ${getBrandTitle()}`
                ], '🎌 𝐀𝐍𝐈𝐌𝐄 𝐋𝐈𝐍𝐊𝐒')
            },
            { quoted: message }
        );
        return;
    }

    const matched = resolveAnimeaniEntry(cleanQuery);
    if (matched) {
        await sock.sendMessage(
            chatId,
            {
                text: formatAnimeBanner([
                    `𝐐𝐮𝐞𝐫𝐲 : ${cleanQuery}`,
                    `𝐋𝐢𝐧𝐤  : ${matched.url}`,
                    ...(matched.id ? [`𝐈𝐃    : ${matched.id}`] : []),
                    `𝐁𝐲    : ${getBrandTitle()}`
                ], '🎌 𝐀𝐍𝐈𝐌𝐄 𝐋𝐈𝐍𝐊')
            },
            { quoted: message }
        );
        return;
    }

    // Avoid guessing a random ID when not in KNOWN_ANIME; search for candidate IDs instead
    const candidates = await searchAnimeFallback(cleanQuery);
    if (candidates.length > 0) {
        const formattedCandidates = candidates.map(
            (c, idx) => `${idx + 1}. ${c.title} (ID: ${c.malId})\n   ${c.url}`
        );
        await sock.sendMessage(
            chatId,
            {
                text: formatAnimeBanner([
                    `𝐐𝐮𝐞𝐫𝐲 : ${cleanQuery}`,
                    '𝐌𝐚𝐭𝐜𝐡𝐞𝐬 𝐰𝐢𝐭𝐡 𝐈𝐃𝐬:',
                    ...formattedCandidates,
                    `𝐁𝐲    : ${getBrandTitle()}`
                ], '🔎 𝐀𝐍𝐈𝐌𝐄 𝐒𝐄𝐀𝐑𝐂𝐇')
            },
            { quoted: message }
        );
        return;
    }

    await sock.sendMessage(
        chatId,
        {
            text: formatAnimeBanner([
                `❌ 𝐍𝐨 𝐯𝐞𝐫𝐢𝐟𝐢𝐞𝐝 𝐈𝐃 𝐟𝐨𝐮𝐧𝐝 𝐟𝐨𝐫 : *${cleanQuery}*`,
                '𝐓𝐫𝐲 𝐩𝐚𝐬𝐬𝐢𝐧𝐠 𝐭𝐡𝐞 𝐞𝐱𝐚𝐜𝐭 <slug>-<id> (e.g. attack-on-titan-16498)',
                `𝐁𝐲 : ${getBrandTitle()}`
            ], '⚠️ 𝐀𝐍𝐈𝐌𝐄 𝐍𝐎𝐓 𝐅𝐎𝐔𝐍𝐃')
        },
        { quoted: message }
    );
}

// --- Normalize Animu Subcommand Type ---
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

// --- Main Anime Command Handler ---
async function animeCommand(sock, chatId, message, args) {
    const prefix = settings?.prefix || '.';
    const rawText = resolveRawText(message, args);
    const cleanedQuery = rawText.replace(/^[.!#/\\]?(?:animu|anime)\b/i, '').trim();
    const subArg = resolveSubArg(message, args);
    const sub = normalizeType(subArg);

    try {
        if (!sock || !chatId || !message?.key) return;

        // If invoked as ".anime <query/slug-id>" or passed an anime query rather than an animu reaction type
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
                        '𝐀𝐧 𝐞𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝 𝐰𝐡𝐢𝐥𝐞 𝐟𝐞𝐭𝐜𝐡𝐢𝐧𝐠 𝐚𝐧𝐢𝐦𝐮.'
                    ], '⚠️ 𝐀𝐍𝐈𝐌𝐄 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (_) {}
    }
}

module.exports = { animeCommand };
