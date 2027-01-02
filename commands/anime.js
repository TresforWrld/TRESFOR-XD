/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/anime.js
 * Description : Finds exact anime matches via Jikan (with AniList fallback),
 *               delegates letter index queries to animeIndexCommand, provides
 *               random anime recommendations (animeRecCommand), attaches cover
 *               images or assests/anicademedia guide.jpg on assisting cards,
 *               and handles animu reaction stickers/images/quotes.
 * ============================================================================ */

const axios = require('axios');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const webp = require('node-webpmux');
const crypto = require('crypto');
const settings = require('../settings');
const { animeIndexCommand } = require('./animeIndex');
const { sendOptionMenu, getMessageText } = require('../lib/downloadOptions');

const ANIMEANI_HOME = 'https://animeani.web.app';
const ANIMEANI_BASE = 'https://animeani.web.app/anime';
const JIKAN_BASE = 'https://api.jikan.moe/v4';
const ANILIST_BASE = 'https://graphql.anilist.co';
const ANIMU_BASE = 'https://api.some-random-api.com/animu';

const CANDIDATE_MEDIA_DIRS = [
    path.join(process.cwd(), 'assests', 'anicademedia'),
    path.join(__dirname, '..', 'assests', 'anicademedia'),
    path.join(process.cwd(), 'assets', 'anicademedia'),
    path.join(__dirname, '..', 'assets', 'anicademedia')
];
const MEDIA_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

const HTTP_TIMEOUT_MS = 9000;
const MEDIA_TIMEOUT_MS = 12000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_RESULTS = 2;

const FALLBACK_ANIME_COVERS = [
    'https://cdn.myanimelist.net/images/anime/10/47347l.jpg',
    'https://cdn.myanimelist.net/images/anime/13/33465l.jpg',
    'https://img.magnific.com/free-photo/anime-moon-landscape_23-2151645871.jpg?semt=ais_hybrid&w=740&q=80'
];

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
    const enforced = global?.tresforBotInfo?.bot;
    if (enforced && String(enforced).trim()) {
        return String(enforced).trim();
    }
    return 'TRESFOR-XD';
}

function resolveSilentMentionJid(message) {
    const raw = message?.key?.participant || message?.key?.remoteJid || '';
    const trimmed = String(raw).trim();
    if (!trimmed) return '';
    return trimmed.includes('@') ? trimmed : `${trimmed}@s.whatsapp.net`;
}

function buildSilentMentionOptions(message, extraMentions = []) {
    const mentionJid = resolveSilentMentionJid(message);
    const merged = [...extraMentions.filter(Boolean), ...(mentionJid ? [mentionJid] : [])];
    const uniqueMentions = Array.from(new Set(merged));
    return uniqueMentions.length > 0 ? { mentions: uniqueMentions } : {};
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
        `⌬ Watch More: ${ANIMEANI_HOME}`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '━━━━━━━━━━━━━━━━━━━━',
        '#anime #subbed #animeani',
        '✩ Powered by ANIME ANICADE'
    ].join('\n');
}

/* --------------------- Local Media (guide.jpg) -------------------------- */

function readFileIfValid(filePath) {
    try {
        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
            const buf = fs.readFileSync(filePath);
            if (buf && buf.length > 0) return buf;
        }
    } catch (_) {}
    return null;
}

function getLocalMediaBuffer(baseName) {
    const cleanBase = String(baseName || '').trim();
    if (!cleanBase) return null;

    const baseVariants = [...new Set([cleanBase, cleanBase.toLowerCase(), cleanBase.toUpperCase()])];
    for (const dir of CANDIDATE_MEDIA_DIRS) {
        for (const base of baseVariants) {
            for (const ext of MEDIA_EXTENSIONS) {
                const buf = readFileIfValid(path.join(dir, `${base}${ext}`));
                if (buf) return buf;
            }
            const exactBuf = readFileIfValid(path.join(dir, base));
            if (exactBuf) return exactBuf;
        }
    }
    return null;
}

function getGuideMediaBuffer() {
    return getLocalMediaBuffer('guide');
}

async function sendGuideCard(sock, chatId, message, cardText, preferredBuffer = null) {
    const mentionOpts = buildSilentMentionOptions(message);
    const imgBuf = preferredBuffer || getGuideMediaBuffer() || await fetchCoverImageBuffer([]);
    if (imgBuf) {
        await sock.sendMessage(chatId, {
            image: imgBuf,
            caption: cardText,
            ...mentionOpts
        });
        return;
    }
    await sock.sendMessage(chatId, {
        text: cardText,
        ...mentionOpts
    });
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
    const cleanSlug = slugify(titleEnglish);
    return cleanSlug
        ? `${ANIMEANI_BASE}/${cleanSlug}-${malId}`
        : `${ANIMEANI_BASE}/${malId}`;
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
                    await sleep(600);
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
    const images = [
        item.images?.jpg?.large_image_url,
        item.images?.jpg?.image_url,
        item.images?.webp?.large_image_url,
        item.images?.webp?.image_url
    ].filter(Boolean);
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
        image: images[0] || '',
        images,
        url: buildAnimeaniUrl(englishTitle || romajiTitle, item.mal_id)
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
            const cover = m.coverImage?.extraLarge || m.coverImage?.large || '';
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
                image: cover,
                images: cover ? [cover] : [],
                url: buildAnimeaniUrl(englishTitle || romajiTitle, m.idMal)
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

/* ----------------------- Reliable Image Buffer Loader -------------------- */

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

async function ensureJpegBuffer(rawBuffer) {
    if (!Buffer.isBuffer(rawBuffer) || rawBuffer.length < 32) return null;

    const isJpeg = rawBuffer[0] === 0xff && rawBuffer[1] === 0xd8;
    const isPng =
        rawBuffer[0] === 0x89 &&
        rawBuffer[1] === 0x50 &&
        rawBuffer[2] === 0x4e &&
        rawBuffer[3] === 0x47;

    if (isJpeg || isPng) {
        return rawBuffer;
    }

    const tmpDir = path.join(process.cwd(), 'temp');
    if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
    }

    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inFile = path.join(tmpDir, `cover_in_${stamp}`);
    const outFile = path.join(tmpDir, `cover_out_${stamp}.jpg`);

    try {
        fs.writeFileSync(inFile, rawBuffer);
        await runFfmpeg(['-y', '-i', inFile, '-frames:v', '1', '-q:v', '3', outFile]);
        if (fs.existsSync(outFile)) {
            const outBuf = fs.readFileSync(outFile);
            if (outBuf.length > 32) return outBuf;
        }
        return rawBuffer;
    } catch (_) {
        return rawBuffer;
    } finally {
        try { fs.unlinkSync(inFile); } catch (_) {}
        try { fs.unlinkSync(outFile); } catch (_) {}
    }
}

async function fetchCoverImageBuffer(candidateUrls = []) {
    const urls = [...candidateUrls.filter(Boolean), ...FALLBACK_ANIME_COVERS];
    for (const url of urls) {
        try {
            const res = await axios.get(url, {
                responseType: 'arraybuffer',
                timeout: MEDIA_TIMEOUT_MS,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    'Accept': 'image/*,*/*;q=0.8',
                    'Referer': 'https://myanimelist.net/'
                }
            });
            const buf = Buffer.from(res.data);
            const normalized = await ensureJpegBuffer(buf);
            if (normalized) return normalized;
        } catch (_) {}
    }
    return null;
}

async function sendAnimeCardWithCover(sock, chatId, message, item, headerOverride = '') {
    const cardText = formatAnimeCard(item, headerOverride);
    const coverBuffer = await fetchCoverImageBuffer(item.images || [item.image]);
    const mentionOpts = buildSilentMentionOptions(message);

    if (coverBuffer) {
        await sock.sendMessage(chatId, {
            image: coverBuffer,
            caption: cardText,
            ...mentionOpts
        });
        return;
    }

    await sock.sendMessage(chatId, {
        text: cardText,
        ...mentionOpts
    });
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

function parseIndexLetter(query) {
    const clean = String(query || '').trim();
    if (!clean) return null;
    if (/^[a-zA-Z]$/.test(clean)) return clean.toUpperCase();
    if (clean === '#') return '#';
    return null;
}

/* --------------------------- Anime Card Format --------------------------- */

function formatAnimeCard(item, headerOverride = '') {
    const statusTag = item.status === 'FINISHED' ? '#completed' : '#ongoing';
    const headerTitle = headerOverride ? `${headerOverride}: ${item.title}` : item.title;
    // Keep URLs on standalone lines so WhatsApp & box wrappers don't split the link mid-slug
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ 🌸㊂ ${headerTitle}㊂🌸`,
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
        '⌬ Link:',
        item.url,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '⌬ Watch More:',
        ANIMEANI_HOME,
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
        await sendGuideCard(
            sock,
            chatId,
            message,
            formatSimpleCard([
                `Usage   : *${prefix}anime <title>*`,
                `Index   : *${prefix}anime <A-Z>*`,
                `Random  : *${prefix}animerec*`,
                `Example : ${prefix}anime solo leveling`,
                `Example : ${prefix}anime A`
            ], 'ANIME LINKS'),
            getGuideMediaBuffer()
        );
        return;
    }

    const indexLetter = parseIndexLetter(cleanQuery);
    if (indexLetter) {
        await animeIndexCommand(sock, chatId, message, indexLetter);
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
        await sendGuideCard(
            sock,
            chatId,
            message,
            formatSimpleCard([
                `Status  : No exact match found`,
                `Query   : *${cleanQuery}*`,
                `Tip     : Include season if needed (e.g. season 2)`
            ], 'ANIME NOT FOUND'),
            getGuideMediaBuffer()
        );
        return;
    }

    await sendAnimeCardWithCover(sock, chatId, message, results[0]);
}

/* ------------------------ Random Recommendation -------------------------- */

async function animeRecCommand(sock, chatId, message, rawArg = '') {
    try {
        if (!sock || !chatId || !message?.key) return;

        const arg = String(rawArg || '').trim();
        if (arg) {
            const prefix = settings?.prefix || '.';
            if (/^(genres?|list|all|help|menu)$/i.test(arg)) {
                await sendGenrePicker(sock, chatId, message);
                return;
            }
            const genre = resolveAnimeGenre(arg);
            if (!genre) {
                await sendGuideCard(sock, chatId, message, formatSimpleCard([
                    `Genre  : *${arg}* not found`,
                    `Genres : ${prefix}animerec genres`,
                    `Example: ${prefix}animerec action`
                ], 'ANIME REC'), getGuideMediaBuffer());
                return;
            }
            await sendGenreList(sock, chatId, message, genre);
            return;
        }

        const randomPage = Math.floor(Math.random() * 6) + 1;
        const data = await jikanGet('/top/anime', {
            page: randomPage,
            limit: 25,
            sfw: true
        });
        const list = Array.isArray(data?.data) ? data.data : [];

        if (list.length > 0) {
            const pick = list[Math.floor(Math.random() * list.length)];
            const mapped = toResult(pick);
            await sendAnimeCardWithCover(sock, chatId, message, mapped, 'ANIME REC');
            return;
        }

        const fallback = await searchAniListFallback('anime');
        if (fallback.length > 0) {
            const pick = fallback[Math.floor(Math.random() * fallback.length)];
            await sendAnimeCardWithCover(sock, chatId, message, pick, 'ANIME REC');
            return;
        }

        await sendGuideCard(
            sock,
            chatId,
            message,
            formatSimpleCard([
                'Status : Recommendation unavailable',
                'Reason : Could not fetch random anime right now'
            ], 'ANIME REC'),
            getGuideMediaBuffer()
        );
    } catch (err) {
        console.error('[ANIME] Error in animeRecCommand:', err?.message || err);
        try {
            await sendGuideCard(
                sock,
                chatId,
                message,
                formatSimpleCard([
                    'Status : Error',
                    `Reason : ${String(err?.message || 'Failed to pick anime').slice(0, 100)}`
                ], 'ANIME REC'),
                getGuideMediaBuffer()
            );
        } catch (_) {}
    }
}


/* ------------------------- Genre recommendations ------------------------- */

// Every anime genre: AniList genre name (primary, HD covers) + MAL/Jikan
// genre id (fallback). Aliases cover how people actually type them.
const GENRE_DEFS = [
    { key: 'action', label: 'Action', anilist: 'Action', jikanId: 1, aliases: [] },
    { key: 'adventure', label: 'Adventure', anilist: 'Adventure', jikanId: 2, aliases: [] },
    { key: 'avant-garde', label: 'Avant Garde', anilist: null, jikanId: 5, aliases: ['avantgarde', 'avant'] },
    { key: 'award-winning', label: 'Award Winning', anilist: null, jikanId: 46, aliases: ['award', 'awards'] },
    { key: 'comedy', label: 'Comedy', anilist: 'Comedy', jikanId: 4, aliases: ['funny'] },
    { key: 'drama', label: 'Drama', anilist: 'Drama', jikanId: 8, aliases: [] },
    { key: 'fantasy', label: 'Fantasy', anilist: 'Fantasy', jikanId: 10, aliases: ['isekai'] },
    { key: 'gourmet', label: 'Gourmet', anilist: null, jikanId: 47, aliases: ['food', 'cooking'] },
    { key: 'horror', label: 'Horror', anilist: 'Horror', jikanId: 14, aliases: ['scary'] },
    { key: 'mahou-shoujo', label: 'Mahou Shoujo', anilist: 'Mahou Shoujo', jikanId: null, aliases: ['mahou', 'magical-girl', 'magical'] },
    { key: 'mecha', label: 'Mecha', anilist: 'Mecha', jikanId: null, aliases: ['robots'] },
    { key: 'music', label: 'Music', anilist: 'Music', jikanId: null, aliases: [] },
    { key: 'mystery', label: 'Mystery', anilist: 'Mystery', jikanId: 7, aliases: [] },
    { key: 'psychological', label: 'Psychological', anilist: 'Psychological', jikanId: null, aliases: ['psych'] },
    { key: 'romance', label: 'Romance', anilist: 'Romance', jikanId: 22, aliases: ['love'] },
    { key: 'sci-fi', label: 'Sci-Fi', anilist: 'Sci-Fi', jikanId: 24, aliases: ['scifi', 'sci', 'science-fiction'] },
    { key: 'slice-of-life', label: 'Slice of Life', anilist: 'Slice of Life', jikanId: 36, aliases: ['slice', 'sol'] },
    { key: 'sports', label: 'Sports', anilist: 'Sports', jikanId: 30, aliases: ['sport'] },
    { key: 'supernatural', label: 'Supernatural', anilist: 'Supernatural', jikanId: 37, aliases: [] },
    { key: 'suspense', label: 'Suspense', anilist: null, jikanId: 41, aliases: [] },
    { key: 'thriller', label: 'Thriller', anilist: 'Thriller', jikanId: 41, aliases: [] }
];

function normalizeGenreInput(raw) {
    return String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function resolveAnimeGenre(raw) {
    const input = normalizeGenreInput(raw);
    if (!input) return null;
    return GENRE_DEFS.find((g) =>
        g.key === input ||
        normalizeGenreInput(g.label) === input ||
        g.aliases.includes(input)
    ) || null;
}

const genreCache = new Map();
const GENRE_CACHE_TTL_MS = 30 * 60 * 1000;
const recSessions = new Map();
const REC_SESSION_TTL_MS = 15 * 60 * 1000;
const REC_LIST_SIZE = 10;

function baseTitleKey(title) {
    return normalizeTitleForMatch(title)
        .replace(/\b(season|part|cour)\s*\d+\b/g, '')
        .replace(/\b(2nd|3rd|4th|5th|ii|iii|iv)\b/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function dedupeTopList(items, size = REC_LIST_SIZE) {
    const seenIds = new Set();
    const seenTitles = new Set();
    const out = [];
    for (const item of items || []) {
        if (!item?.malId || seenIds.has(item.malId)) continue;
        const titleKey = baseTitleKey(item.titleEnglish || item.title);
        if (titleKey && seenTitles.has(titleKey)) continue;
        seenIds.add(item.malId);
        if (titleKey) seenTitles.add(titleKey);
        out.push(item);
        if (out.length >= size) break;
    }
    return out;
}

async function fetchGenreTopAniList(genre) {
    if (!genre.anilist) return [];
    try {
        const gql = `
            query ($genre: String, $perPage: Int) {
                Page(page: 1, perPage: $perPage) {
                    media(genre_in: [$genre], type: ANIME, isAdult: false,
                          format_in: [TV, MOVIE, ONA], sort: SCORE_DESC) {
                        idMal
                        format
                        status
                        seasonYear
                        episodes
                        averageScore
                        genres
                        bannerImage
                        coverImage { large extraLarge }
                        title { english romaji }
                    }
                }
            }
        `;
        const res = await axios.post(
            ANILIST_BASE,
            { query: gql, variables: { genre: genre.anilist, perPage: 30 } },
            { timeout: HTTP_TIMEOUT_MS, headers: { 'Content-Type': 'application/json' } }
        );
        const mediaList = res.data?.data?.Page?.media;
        if (!Array.isArray(mediaList)) return [];
        return mediaList
            .filter((m) => m?.idMal)
            .map((m) => {
                const englishTitle = m.title?.english || '';
                const romajiTitle = m.title?.romaji || '';
                const cover = m.coverImage?.extraLarge || m.coverImage?.large || '';
                return {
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
                    image: cover,
                    images: [m.bannerImage, cover].filter(Boolean),
                    banner: m.bannerImage || '',
                    url: buildAnimeaniUrl(englishTitle || romajiTitle, m.idMal)
                };
            });
    } catch (_) {
        return [];
    }
}

async function fetchGenreTopJikan(genre) {
    if (!genre.jikanId) return [];
    const data = await jikanGet('/anime', {
        genres: genre.jikanId,
        order_by: 'score',
        sort: 'desc',
        sfw: true,
        limit: 25
    });
    const list = Array.isArray(data?.data) ? data.data : [];
    return list.filter((item) => item?.mal_id).map(toResult);
}

async function fetchGenreTop(genre) {
    const cached = genreCache.get(genre.key);
    if (cached && Date.now() - cached.savedAt < GENRE_CACHE_TTL_MS) return cached.items;

    let items = dedupeTopList(await fetchGenreTopAniList(genre));
    if (items.length < 3) {
        const jikanItems = dedupeTopList(await fetchGenreTopJikan(genre));
        if (jikanItems.length > items.length) items = jikanItems;
    }
    if (items.length > 0) genreCache.set(genre.key, { items, savedAt: Date.now() });
    return items;
}

function recSessionKey(chatId, senderId) {
    return `${String(chatId || '')}::${String(senderId || '').split('@')[0].split(':')[0]}`;
}

function saveRecSession(chatId, senderId, genre, entries) {
    recSessions.set(recSessionKey(chatId, senderId), {
        genre: genre?.key || '',
        entries,
        updatedAt: Date.now()
    });
}

function getRecSession(chatId, senderId) {
    const now = Date.now();
    for (const [key, session] of recSessions.entries()) {
        if (now - session.updatedAt > REC_SESSION_TTL_MS) recSessions.delete(key);
    }
    const own = recSessions.get(recSessionKey(chatId, senderId));
    if (own) return own;
    // Group taps: fall back to the latest list shown in this chat.
    let latest = null;
    for (const [key, session] of recSessions.entries()) {
        if (key.startsWith(`${String(chatId || '')}::`) &&
            (!latest || session.updatedAt > latest.updatedAt)) latest = session;
    }
    return latest;
}


// Same Unicode listing as commands/animeIndex.js formatIndexCard.
function formatRecListCard(genre, items, prefix = '.') {
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ 🌸㊂ ANIME REC [ ${genre.label.toUpperCase()} ]㊂🌸`,
        '┗━━━━━━━━━━━━━❥❥❥',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        ...items.map((item, idx) => `⊙ ${idx + 1}. ${item.title}`),
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '⌬ Tap the selector, or reply with number or anime name for link',
        `⌬ Next genre : ${prefix}animerec <genre>`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Watch More ~ ${ANIMEANI_HOME}`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '━━━━━━━━━━━━━━━━━━━━',
        `#animerec #${genre.key.replace(/-/g, '')} #anime #animeani`,
        '✩ Powered by ANIME ANICADE'
    ].join('\n');
}

function formatGenrePickerCard(prefix = '.') {
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        '┃ 🌸㊂ ANIME GENRES㊂🌸',
        '┗━━━━━━━━━━━━━❥❥❥',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        ...GENRE_DEFS.map((g, idx) => `⊙ ${idx + 1}. ${g.label}`),
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '⌬ Tap the selector to pick a genre',
        `⌬ Or type : ${prefix}animerec <genre>`,
        `⌬ Example : ${prefix}animerec action`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Watch More ~ ${ANIMEANI_HOME}`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '━━━━━━━━━━━━━━━━━━━━',
        '#animerec #genres #anime #animeani',
        '✩ Powered by ANIME ANICADE'
    ].join('\n');
}

async function sendGenreList(sock, chatId, message, genre) {
    const prefix = settings?.prefix || '.';
    const items = await fetchGenreTop(genre);
    if (!items.length) {
        await sendGuideCard(sock, chatId, message, formatSimpleCard([
            `Genre  : ${genre.label}`,
            'Status : Could not fetch top anime right now',
            `Try    : ${prefix}animerec genres`
        ], 'ANIME REC'), getGuideMediaBuffer());
        return;
    }

    const senderId = message.key.participant || message.key.remoteJid;
    saveRecSession(chatId, senderId, genre, items);

    // HD header: top pick's wide banner, else its extra-large cover.
    const top = items[0];
    const coverBuffer = await fetchCoverImageBuffer(
        [top.banner, top.image, ...(top.images || [])].filter(Boolean)
    );

    // Listed exactly like the anime index: same Unicode frame/lines.
    const body = formatRecListCard(genre, items, prefix);

    await sendOptionMenu(sock, chatId, {
        text: body,
        rawBody: true,
        hideOptionsList: true,
        buttonText: `Choose ${genre.label} anime`,
        image: coverBuffer || getGuideMediaBuffer(),
        quoted: message,
        options: items.map((item, i) => ({
            id: `animerec:${item.malId}`,
            title: `${i + 1}. ${item.title}`,
            description: `⭐ ${item.score} • ${item.year} • ${item.episodes} eps`
        }))
    });
}

async function sendGenrePicker(sock, chatId, message) {
    const prefix = settings?.prefix || '.';
    await sendOptionMenu(sock, chatId, {
        text: formatGenrePickerCard(prefix),
        rawBody: true,
        hideOptionsList: true,
        buttonText: 'Choose a genre',
        image: getGuideMediaBuffer(),
        quoted: message,
        options: GENRE_DEFS.map((g) => ({
            id: `genre:${g.key}`,
            title: g.label,
            description: `${prefix}animerec ${g.key}`
        }))
    });
}

async function handleAnimeRecReply(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return false;
    const text = getMessageText(message);
    if (!text || text.startsWith('.')) return false;
    const senderId = message.key.participant || message.key.remoteJid;

    const genreTap = text.match(/^genre:([a-z-]+)$/i);
    if (genreTap) {
        const genre = resolveAnimeGenre(genreTap[1]);
        if (!genre) return false;
        await sendGenreList(sock, chatId, message, genre);
        return true;
    }

    const pickTap = text.match(/^animerec:(\d{1,7})$/i);
    if (pickTap) {
        const malId = Number(pickTap[1]);
        const session = getRecSession(chatId, senderId);
        let item = session?.entries?.find((e) => e.malId === malId) || null;
        if (!item) item = await getAnimeById(malId);
        if (!item) {
            const fallback = await searchAniListFallback(String(malId));
            item = fallback.find((e) => e.malId === malId) || null;
        }
        if (!item) return false;
        await sendAnimeCardWithCover(sock, chatId, message, item, 'ANIME REC');
        return true;
    }

    // Typed number from the list (text-fallback menu) also resolves.
    const session = getRecSession(chatId, senderId);
    if (/^\d{1,2}$/.test(text) && session?.entries?.length) {
        const picked = session.entries[Number(text) - 1];
        if (!picked) return false;
        await sendAnimeCardWithCover(sock, chatId, message, picked, 'ANIME REC');
        return true;
    }

    // Replying with the anime name from the list also resolves.
    if (session?.entries?.length) {
        const needle = text.toLowerCase().trim();
        const matched = session.entries.find((e) => e.title.toLowerCase() === needle);
        if (matched) {
            await sendAnimeCardWithCover(sock, chatId, message, matched, 'ANIME REC');
            return true;
        }
    }
    return false;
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
    const mentionOpts = buildSilentMentionOptions(message);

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
                await sock.sendMessage(chatId, {
                    sticker: stickerBuf,
                    ...mentionOpts
                });
                return;
            } catch (error) {
                console.error('[ANIME] Sticker conversion failed, falling back to image:', error?.message || error);
            }
        }

        const imgBuf = await fetchCoverImageBuffer([link]);
        await sock.sendMessage(chatId, {
            image: imgBuf || { url: link },
            caption: formatSimpleCard([
                `Type : ${type}`,
                `By   : ${getBrandTitle()}`
            ], 'ANIME MEDIA'),
            ...mentionOpts
        });
        return;
    }

    const formattedQuote = formatQuoteText(data.quote);
    if (formattedQuote) {
        await sendGuideCard(
            sock,
            chatId,
            message,
            formatSimpleCard([
                formattedQuote,
                '',
                `By   : ${getBrandTitle()}`
            ], 'ANIME QUOTE'),
            getGuideMediaBuffer()
        );
        return;
    }

    await sendGuideCard(
        sock,
        chatId,
        message,
        formatSimpleCard([
            'Status : Fetch failed',
            'Reason : Empty response from anime media API'
        ], 'ANIME ERROR'),
        getGuideMediaBuffer()
    );
}

/* --------------------------- Main command handler ------------------------ */

async function animeCommand(sock, chatId, message, args) {
    const prefix = settings?.prefix || '.';
    const rawText = resolveRawText(message, args);
    const cleanedQuery = rawText.replace(/^[.!#/\\]?(?:animu|animeindex|anime)\b/i, '').trim();
    const subArg = resolveSubArg(message, args);
    const sub = normalizeType(subArg);

    try {
        if (!sock || !chatId || !message?.key) return;

        const isIndexCmd = /^[.!#/\\]?animeindex\b/i.test(rawText);
        if (isIndexCmd) {
            const letter = parseIndexLetter(cleanedQuery) || 'A';
            await animeIndexCommand(sock, chatId, message, letter);
            return;
        }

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

            await sendGuideCard(
                sock,
                chatId,
                message,
                formatSimpleCard([
                    `Usage : *${prefix}animu <type>*`,
                    `Types : ${typesList}`,
                    `By    : ${getBrandTitle()}`
                ], 'ANIME MENU'),
                getGuideMediaBuffer()
            );
            return;
        }

        await sendAnimu(sock, chatId, message, sub);
    } catch (err) {
        console.error('[ANIME] Error in anime command:', err?.message || err);
        try {
            const reason = String(err?.message || 'Request failed').slice(0, 100);
            await sendGuideCard(
                sock,
                chatId,
                message,
                formatSimpleCard([
                    'Status : Error',
                    `Reason : ${reason}`,
                    `By     : ${getBrandTitle()}`
                ], 'ANIME ERROR'),
                getGuideMediaBuffer()
            );
        } catch (_) {}
    }
}

module.exports = { animeCommand, animeRecCommand, handleAnimeRecReply, resolveAnimeGenre, GENRE_DEFS, dedupeTopList, formatRecListCard, formatGenrePickerCard };
