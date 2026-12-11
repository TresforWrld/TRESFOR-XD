/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/anime.js
 * Description : Finds exact anime matches via Jikan (with AniList fallback),
 *               sends the anime cover image + formatted details + animeani link,
 *               and handles animu reaction stickers/images/quotes.
 * ============================================================================ */

const axios = require('axios');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const webp = require('node-webpmux');
const crypto = require('crypto');
const settings = require('../settings');

const ANIMEANI_HOME = 'https://animeani.web.app';
const ANIMEANI_BASE = 'https://animeani.web.app/anime';
const JIKAN_BASE = 'https://api.jikan.moe/v4';
const ANILIST_BASE = 'https://graphql.anilist.co';
const ANIMU_BASE = 'https://api.some-random-api.com/animu';

const HTTP_TIMEOUT_MS = 8000;
const MEDIA_TIMEOUT_MS = 10000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_RESULTS = 2;

const SUPPORTED_TYPES = [
    'nom', 'poke', 'cry', 'kiss', 'pat', 'hug', 'wink', 'face-palm', 'quote'
];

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
    demonslayer: 'demon slayer',
    solo: 'solo leveling',
    tokyoghoul: 'tokyo ghoul',
    onepiece: 'one piece',
    nnt: 'seven deadly sins',
    ds: 'demon slayer'
};

const GENRE_TAGS = {
    action: '⚔️ #Action',
    adventure: '🧭 #Adventure',
    comedy: '😂 #Comedy',
    drama: '🎭 #Drama',
    fantasy: '🪄 #Fantasy',
    horror: '👻 #Horror',
    mystery: '🕵️ #Mystery',
    romance: '💖 #Romance',
    'sci-fi': '🚀 #SciFi',
    slice: '🌿 #SliceOfLife',
    'slice of life': '🌿 #SliceOfLife',
    sports: '🏅 #Sports',
    supernatural: '✨ #Supernatural',
    suspense: '🔥 #Suspense',
    thriller: '⚡ #Thriller'
};

const lookupCache = new Map();

function getCachedLookup(key) {
    const entry = lookupCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.savedAt > CACHE_TTL_MS) {
        lookupCache.delete(key);
        return null;
    }
    return entry.value;
}

function setCachedLookup(key, value) {
    if (lookupCache.size > 200) {
        const oldestKey = lookupCache.keys().next().value;
        if (oldestKey) lookupCache.delete(oldestKey);
    }
    lookupCache.set(key, { value, savedAt: Date.now() });
}

function getBrandTitle() {
    const raw = String(settings?.botName || 'TRESFOR-XD').trim();
    return raw.normalize('NFKD').replace(/[^\x20-\x7E]/g, '').trim() || 'TRESFOR-XD';
}

function formatSimpleCard(lines, headerTag = 'ANIME') {
    const cleanHeader = String(headerTag || 'ANIME').trim().toUpperCase();
    const formattedRows = lines
        .map((line) => {
            if (line === '') return '';
            const sepIndex = line.indexOf(' : ');
            if (sepIndex !== -1) {
                const key = line.slice(0, sepIndex).trim().padEnd(10, ' ');
                const val = line.slice(sepIndex + 3).trim();
                return `⊙ ${key} : ${val}`;
            }
            return `⌬ ${line}`;
        })
        .filter((part, idx, arr) => !(part === '' && arr[idx - 1] === ''));

    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ 🌸㊂ ${cleanHeader}㊂🌸`,
        '┗━━━━━━━━━━━━━❥❥❥',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        ...formattedRows,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Watch More ~ ${ANIMEANI_HOME}`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '━━━━━━━━━━━━━━━━━━━━',
        '#anime #subbed #animeani',
        '✩ Powered by ANIME ANICADE'
    ].join('\n');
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

function buildAnimeaniUrl(titleEnglish, malId) {
    return `${ANIMEANI_BASE}/${slugify(titleEnglish)}-${malId}`;
}

/* ------------------------ Exact match filtering -------------------------- */

function normalizeTitleForMatch(text) {
    return String(text || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function queryExplicitlyWantsQualifier(query) {
    return /\b(season\s*\d+|s\d+|part\s*\d+|cour\s*\d+|movie|film|ova|ona|special|recap|summary|2nd|3rd|4th|5th)\b/i.test(query);
}

function hasUnrequestedQualifier(title) {
    return /\b(season\s*\d+|s\d+|part\s*\d+|cour\s*\d+|movie|film|ova|ona|special|recap|summary|2nd|3rd|4th|5th|-\s*season)\b/i.test(title);
}

function selectExactMatches(query, items) {
    if (!Array.isArray(items) || items.length === 0) return [];

    const normQuery = normalizeTitleForMatch(query);
    const wantsQualifier = queryExplicitlyWantsQualifier(query);

    const filtered = wantsQualifier
        ? items
        : items.filter((item) => {
            const candidateTitles = [item.title, item.titleEnglish, item.titleRomaji].filter(Boolean);
            return !candidateTitles.some((t) => hasUnrequestedQualifier(t));
        });

    const pool = filtered.length > 0 ? filtered : items;

    const exactMatches = pool.filter((item) => {
        const candidates = [item.title, item.titleEnglish, item.titleRomaji]
            .map(normalizeTitleForMatch)
            .filter(Boolean);
        return candidates.includes(normQuery);
    });

    if (exactMatches.length > 0) {
        return exactMatches.slice(0, 1);
    }

    const prefixMatches = pool.filter((item) => {
        const candidates = [item.title, item.titleEnglish, item.titleRomaji]
            .map(normalizeTitleForMatch)
            .filter(Boolean);
        return candidates.some((c) => c.startsWith(`${normQuery} `) || c === normQuery);
    });

    if (prefixMatches.length > 0) {
        return prefixMatches.slice(0, 1);
    }

    return pool.slice(0, MAX_RESULTS);
}

/* ---------------------------- Jikan & fallback --------------------------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function jikanGet(endpoint, params) {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const res = await axios.get(`${JIKAN_BASE}${endpoint}`, {
                params,
                timeout: HTTP_TIMEOUT_MS,
                headers: { 'User-Agent': 'TRESFOR-XD/1.0' }
            });
            return res.data;
        } catch (err) {
            const status = err?.response?.status;
            if (status === 404) return null;
            if (status === 429 || (status && status >= 500) || !status) {
                if (attempt === 0) {
                    await sleep(500);
                    continue;
                }
            }
            return null;
        }
    }
    return null;
}

function mapGenres(rawGenres = []) {
    const names = rawGenres
        .map((g) => (typeof g === 'string' ? g : g?.name))
        .filter(Boolean);

    if (names.length === 0) return 'N/A';

    return names.slice(0, 4).map((name) => {
        const key = String(name).toLowerCase().trim();
        if (GENRE_TAGS[key]) return GENRE_TAGS[key];
        const cleanTag = String(name).replace(/[^A-Za-z0-9]/g, '');
        return `#${cleanTag || 'Anime'}`;
    }).join(',  ');
}

function mapStatusLabel(rawStatus = '') {
    const upper = String(rawStatus || '').toUpperCase();
    if (upper.includes('FINISHED') || upper.includes('COMPLETED')) return 'FINISHED';
    if (upper.includes('AIRING') || upper.includes('RELEASING')) return 'AIRING';
    if (upper.includes('NOT_YET')) return 'UPCOMING';
    return upper || 'N/A';
}

function toResult(item) {
    const englishTitle = item.title_english || '';
    const romajiTitle = item.title || '';
    const displayTitle = englishTitle || romajiTitle || 'Unknown';
    const year = item.year || item.aired?.prop?.from?.year || 'N/A';
    const score = typeof item.score === 'number' ? item.score.toFixed(1) : (item.score ?? 'N/A');
    const image =
        item.images?.jpg?.large_image_url ||
        item.images?.jpg?.image_url ||
        item.images?.webp?.large_image_url ||
        '';
    const combinedGenres = [...(item.genres || []), ...(item.themes || [])];

    return {
        malId: item.mal_id,
        title: displayTitle,
        titleEnglish: englishTitle,
        titleRomaji: romajiTitle,
        genresText: mapGenres(combinedGenres),
        status: mapStatusLabel(item.status),
        type: item.type || 'N/A',
        year,
        episodes: item.episodes ?? 'N/A',
        score,
        image,
        url: buildAnimeaniUrl(englishTitle, item.mal_id)
    };
}

async function searchAniListFallback(query) {
    try {
        const gql = `
            query ($search: String, $perPage: Int) {
                Page(page: 1, perPage: $perPage) {
                    media(search: $search, type: ANIME, isAdult: false, sort: POPULARITY_DESC) {
                        idMal
                        format
                        status
                        seasonYear
                        episodes
                        averageScore
                        genres
                        coverImage {
                            large
                            extraLarge
                        }
                        title {
                            english
                            romaji
                        }
                    }
                }
            }
        `;
        const res = await axios.post(
            ANILIST_BASE,
            { query: gql, variables: { search: query, perPage: 10 } },
            { timeout: HTTP_TIMEOUT_MS, headers: { 'Content-Type': 'application/json' } }
        );
        const mediaList = res.data?.data?.Page?.media;
        if (!Array.isArray(mediaList)) return [];

        const seen = new Set();
        const out = [];
        for (const m of mediaList) {
            if (!m?.idMal || seen.has(m.idMal)) continue;
            seen.add(m.idMal);
            const englishTitle = m.title?.english || '';
            const romajiTitle = m.title?.romaji || '';
            out.push({
                malId: m.idMal,
                title: englishTitle || romajiTitle || 'Unknown',
                titleEnglish: englishTitle,
                titleRomaji: romajiTitle,
                genresText: mapGenres(m.genres || []),
                status: mapStatusLabel(m.status),
                type: m.format || 'N/A',
                year: m.seasonYear || 'N/A',
                episodes: m.episodes ?? 'N/A',
                score: typeof m.averageScore === 'number' ? (m.averageScore / 10).toFixed(1) : 'N/A',
                image: m.coverImage?.extraLarge || m.coverImage?.large || '',
                url: buildAnimeaniUrl(englishTitle, m.idMal)
            });
        }
        return out;
    } catch (_) {
        return [];
    }
}

async function searchAnime(query) {
    const cacheKey = `exact:${query.toLowerCase()}`;
    const cached = getCachedLookup(cacheKey);
    if (cached) return cached;

    const data = await jikanGet('/anime', {
        q: query,
        limit: 10,
        sfw: true,
        order_by: 'popularity',
        sort: 'asc'
    });
    const list = Array.isArray(data?.data) ? data.data : [];

    const seen = new Set();
    const mapped = [];
    for (const item of list) {
        if (!item?.mal_id || seen.has(item.mal_id)) continue;
        seen.add(item.mal_id);
        mapped.push(toResult(item));
    }

    let selected = selectExactMatches(query, mapped);
    if (selected.length === 0) {
        const fallbackList = await searchAniListFallback(query);
        selected = selectExactMatches(query, fallbackList);
    }

    if (selected.length > 0) {
        setCachedLookup(cacheKey, selected);
    }
    return selected;
}

async function getAnimeById(malId) {
    const cacheKey = `id:${malId}`;
    const cached = getCachedLookup(cacheKey);
    if (cached) return cached;

    const data = await jikanGet(`/anime/${malId}`);
    if (data?.data?.mal_id) {
        const mapped = toResult(data.data);
        setCachedLookup(cacheKey, mapped);
        return mapped;
    }
    return null;
}

/* ---------------------------- Query handling ----------------------------- */

function expandAliases(query) {
    return query
        .split(/\s+/)
        .map((word) => ALIASES[word.toLowerCase()] || word)
        .join(' ')
        .trim();
}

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

/* --------------------------- Anime Card Format --------------------------- */

function formatAnimeCard(item) {
    const statusTag = item.status === 'FINISHED' ? '#completed' : '#ongoing';
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ 🌸㊂ ${item.title}㊂🌸`,
        '┗━━━━━━━━━━━━━❥❥❥',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⊙ Genres     : ${item.genresText}`,
        `⊙ Status     : ${item.status}`,
        '⊙ Source     : ANIME ANICADE',
        `⊙ Episode    : ${item.episodes}`,
        '⊙ Audio      : Japanese',
        '⊙ Subtitle   : English',
        '⊙ Codec      : HEVC | AAC',
        '⊙ Resolution : 1080p',
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Link       : ${item.url}`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Watch More ~ ${ANIMEANI_HOME}`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '━━━━━━━━━━━━━━━━━━━━',
        `${statusTag} #anime #subbed #animeani`,
        '✩ Powered by ANIME ANICADE'
    ].join('\n');
}

/* ------------------------------ Lookup flow ------------------------------ */

async function handleAnimeLookup(sock, chatId, message, query, prefix) {
    const cleanQuery = String(query || '').trim();

    if (!cleanQuery) {
        await sock.sendMessage(
            chatId,
            {
                text: formatSimpleCard([
                    `Usage   : *${prefix}anime <title>*`,
                    `Example : ${prefix}anime attack on titan`,
                    `Example : ${prefix}anime solo leveling`,
                    `Example : ${prefix}anime 52299`
                ], 'ANIME LINKS')
            },
            { quoted: message }
        );
        return;
    }

    let results = [];
    const malId = extractMalId(cleanQuery);
    if (malId) {
        const exact = await getAnimeById(malId);
        if (exact) results = [exact];
    }

    if (results.length === 0) {
        results = await searchAnime(expandAliases(cleanQuery));
    }

    if (results.length === 0) {
        await sock.sendMessage(
            chatId,
            {
                text: formatSimpleCard([
                    `Status  : No exact match found`,
                    `Query   : *${cleanQuery}*`,
                    `Tip     : Include season if needed (e.g. season 2)`
                ], 'ANIME NOT FOUND')
            },
            { quoted: message }
        );
        return;
    }

    const primary = results[0];
    const cardText = formatAnimeCard(primary);

    if (primary.image) {
        try {
            const imgRes = await axios.get(primary.image, {
                responseType: 'arraybuffer',
                timeout: MEDIA_TIMEOUT_MS,
                headers: { 'User-Agent': 'Mozilla/5.0' }
            });
            const imgBuffer = Buffer.from(imgRes.data);
            await sock.sendMessage(
                chatId,
                {
                    image: imgBuffer,
                    caption: cardText
                },
                { quoted: message }
            );
            return;
        } catch (_) {}
    }

    await sock.sendMessage(
        chatId,
        { text: cardText },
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
        execFile('ffmpeg', args, { timeout: 15000 }, (err, _stdout, stderr) => {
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
        emojis: []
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
    const tmpDir = path.join(process.cwd(), 'temp');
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
            ? 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,fps=12'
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
            '-quality', isAnimated ? '55' : '75',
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
        if (text) lines.push(`Quote     : "${text}"`);
        if (character) lines.push(`Character : ${character}`);
        if (anime) lines.push(`Anime     : ${anime}`);
        return lines.join('\n');
    }
    return '';
}

async function sendAnimu(sock, chatId, message, type) {
    const endpoint = `${ANIMU_BASE}/${type}`;
    const res = await axios.get(endpoint, { timeout: HTTP_TIMEOUT_MS });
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
                    timeout: MEDIA_TIMEOUT_MS,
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
                console.error('[ANIME] Sticker conversion failed, falling back to image:', error?.message || error);
            }
        }

        await sock.sendMessage(
            chatId,
            {
                image: { url: link },
                caption: formatSimpleCard([
                    `Type : ${type}`,
                    `By   : ${getBrandTitle()}`
                ], 'ANIME MEDIA')
            },
            { quoted: message }
        );
        return;
    }

    const formattedQuote = formatQuoteText(data.quote);
    if (formattedQuote) {
        await sock.sendMessage(
            chatId,
            {
                text: formatSimpleCard([
                    formattedQuote,
                    '',
                    `By   : ${getBrandTitle()}`
                ], 'ANIME QUOTE')
            },
            { quoted: message }
        );
        return;
    }

    await sock.sendMessage(
        chatId,
        {
            text: formatSimpleCard([
                'Status : Fetch failed',
                'Reason : Empty response from anime media API'
            ], 'ANIME ERROR')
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
                const res = await axios.get(ANIMU_BASE, { timeout: 5000 });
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
                    text: formatSimpleCard([
                        `Usage : *${prefix}animu <type>*`,
                        `Types : ${typesList}`,
                        `By    : ${getBrandTitle()}`
                    ], 'ANIME MENU')
                },
                { quoted: message }
            );
            return;
        }

        await sendAnimu(sock, chatId, message, sub);
    } catch (err) {
        console.error('[ANIME] Error in anime command:', err?.message || err);
        try {
            const reason = String(err?.message || 'Request failed').slice(0, 100);
            await sock.sendMessage(
                chatId,
                {
                    text: formatSimpleCard([
                        'Status : Error',
                        `Reason : ${reason}`,
                        `By     : ${getBrandTitle()}`
                    ], 'ANIME ERROR')
                },
                { quoted: message }
            );
        } catch (_) {}
    }
}

module.exports = { animeCommand };
