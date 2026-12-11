/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/anime.js
 * Description : Finds exact anime matches via Jikan (with AniList fallback),
 *               lists anime by starting letter (ANIME INDEX), provides random
 *               anime recommendations (animeRecCommand), attaches cover images
 *               or assests/anicademedia guide.jpg on assisting cards, and
 *               handles animu reaction stickers/images/quotes.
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

/* --------------------- Local Media (guide.jpg / letters) ----------------- */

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

function getLetterMediaBuffer(letter) {
    const clean = String(letter || '').trim();
    if (!clean) return getGuideMediaBuffer();
    const targetBase = clean === '#' ? '#' : clean.toLowerCase();
    return getLocalMediaBuffer(targetBase) || getGuideMediaBuffer();
}

async function sendGuideCard(sock, chatId, message, cardText, preferredBuffer = null) {
    const imgBuf = preferredBuffer || getGuideMediaBuffer() || await fetchCoverImageBuffer([]);
    if (imgBuf) {
        await sock.sendMessage(
            chatId,
            { image: imgBuf, caption: cardText },
            { quoted: message }
        );
        return;
    }
    await sock.sendMessage(chatId, { text: cardText }, { quoted: message });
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

    if (coverBuffer) {
        await sock.sendMessage(
            chatId,
            {
                image: coverBuffer,
                caption: cardText
            },
            { quoted: message }
        );
        return;
    }

    await sock.sendMessage(
        chatId,
        { text: cardText },
        { quoted: message }
    );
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

function startsWithLetter(title, letter) {
    const clean = String(title || '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/^[^A-Za-z0-9]+/, '')
        .trim();
    if (!clean) return false;
    if (letter === '#') {
        return /^[0-9]/.test(clean);
    }
    return clean[0].toUpperCase() === letter;
}

/* --------------------------- Anime Index Flow -------------------------- */

async function getAnimeByLetter(letter) {
    const cacheKey = `index:${letter}`;
    const cached = getCachedLookup(cacheKey);
    if (cached) return cached;

    const params = letter === '#'
        ? { limit: 20, sfw: true, order_by: 'popularity', sort: 'asc' }
        : { letter: letter.toLowerCase(), limit: 20, sfw: true, order_by: 'popularity', sort: 'asc' };

    const data = await jikanGet('/anime', params);
    const list = Array.isArray(data?.data) ? data.data : [];

    const titles = list
        .map((item) => toResult(item))
        .filter((item) => startsWithLetter(item.title, letter));

    const seen = new Set();
    const unique = [];
    for (const entry of titles) {
        const key = entry.title.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(entry);
        if (unique.length >= 10) break;
    }

    if (unique.length > 0) {
        setCachedLookup(cacheKey, unique);
    }
    return unique;
}

function formatAnimeIndexCard(letter, entries, prefix) {
    const listLines = entries.map((item, idx) => `${idx + 1}. ${item.title}`);

    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ 🌸㊂ ANIME INDEX [ ${letter} ]㊂🌸`,
        '┗━━━━━━━━━━━━━❥❥❥',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        ...listLines.map((line) => `⊙ ${line}`),
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Tip        : ${prefix}anime <title>`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Watch More ~ ${ANIMEANI_HOME}`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '━━━━━━━━━━━━━━━━━━━━',
        `#animeindex #letter${letter === '#' ? 'num' : letter.toLowerCase()} #anime #animeani`,
        '✩ Powered by ANIME ANICADE'
    ].join('\n');
}

async function handleAnimeIndex(sock, chatId, message, letter, prefix) {
    const entries = await getAnimeByLetter(letter);
    if (!entries || entries.length === 0) {
        await sendGuideCard(
            sock,
            chatId,
            message,
            formatSimpleCard([
                `Letter  : ${letter}`,
                `Status  : No entries found`,
                `Tip     : Try another letter (e.g. ${prefix}anime A)`
            ], `ANIME INDEX [ ${letter} ]`),
            getGuideMediaBuffer()
        );
        return;
    }

    const cardText = formatAnimeIndexCard(letter, entries, prefix);
    const letterBuffer = getLetterMediaBuffer(letter) || await fetchCoverImageBuffer(entries[0]?.images || []);

    if (letterBuffer) {
        await sock.sendMessage(
            chatId,
            {
                image: letterBuffer,
                caption: cardText
            },
            { quoted: message }
        );
        return;
    }

    await sock.sendMessage(
        chatId,
        { text: cardText },
        { quoted: message }
    );
}

/* --------------------------- Anime Card Format --------------------------- */

function formatAnimeCard(item, headerOverride = '') {
    const statusTag = item.status === 'FINISHED' ? '#completed' : '#ongoing';
    const headerTitle = headerOverride ? `${headerOverride}: ${item.title}` : item.title;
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
        await handleAnimeIndex(sock, chatId, message, indexLetter, prefix);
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

async function animeRecCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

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

        const imgBuf = await fetchCoverImageBuffer([link]);
        await sock.sendMessage(
            chatId,
            {
                image: imgBuf || { url: link },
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
            await handleAnimeIndex(sock, chatId, message, letter, prefix);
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

module.exports = { animeCommand, animeRecCommand };
