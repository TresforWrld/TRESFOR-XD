/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/animeIndex.js
 * Description : Lists anime starting with a given letter (A-Z) or numbers (#)
 *               using local media in assests/anicademedia (<letter>.jpg,
 *               #.jpg, guide.jpg) and resolves follow-up replies by number
 *               or anime title to return the Anime Anicade link card.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const settings = require('../settings');

const ANIMEANI_HOME = 'https://animeani.web.app';
const ANIMEANI_BASE = 'https://animeani.web.app/anime';
const JIKAN_BASE = 'https://api.jikan.moe/v4';
const ANILIST_BASE = 'https://graphql.anilist.co';

const CANDIDATE_MEDIA_DIRS = [
    path.join(process.cwd(), 'assests', 'anicademedia'),
    path.join(__dirname, '..', 'assests', 'anicademedia'),
    path.join(process.cwd(), 'assets', 'anicademedia'),
    path.join(__dirname, '..', 'assets', 'anicademedia')
];

const MEDIA_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

const HTTP_TIMEOUT_MS = 9000;
const INDEX_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 15 * 60 * 1000;
const MAX_INDEX_ITEMS = 12;

const indexCache = new Map();
const indexSessions = new Map();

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
    const safeTitle = titleEnglish || 'anime';
    return `${ANIMEANI_BASE}/${slugify(safeTitle)}-${malId}`;
}

function resolveMediaDirectory() {
    for (const dir of CANDIDATE_MEDIA_DIRS) {
        try {
            if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
                return dir;
            }
        } catch (_) {}
    }
    return CANDIDATE_MEDIA_DIRS[0];
}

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

    const dirsToCheck = [
        resolveMediaDirectory(),
        ...CANDIDATE_MEDIA_DIRS
    ];
    const uniqueDirs = [...new Set(dirsToCheck)];
    const baseVariants = [...new Set([cleanBase, cleanBase.toLowerCase(), cleanBase.toUpperCase()])];

    for (const dir of uniqueDirs) {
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

function getGuideImageBuffer() {
    const buf = getLocalMediaBuffer('guide');
    if (!buf) {
        console.warn('[ANIME-INDEX] guide image not found in:', CANDIDATE_MEDIA_DIRS);
    }
    return buf;
}

function getLetterImageBuffer(letter) {
    const clean = String(letter || '').trim();
    if (!clean) return getGuideImageBuffer();

    const targetBase = clean === '#' ? '#' : clean.toLowerCase();
    const buf = getLocalMediaBuffer(targetBase);
    if (!buf) {
        console.warn(`[ANIME-INDEX] Letter image for "${clean}" not found in:`, CANDIDATE_MEDIA_DIRS);
        return getGuideImageBuffer();
    }
    return buf;
}

function parseLetterInput(rawInput) {
    const clean = String(rawInput || '').trim();
    if (!clean) return null;
    if (/^[a-zA-Z]$/.test(clean)) return clean.toUpperCase();
    if (clean === '#') return '#';
    return null;
}

function startsWithIndexKey(title, key) {
    const normalized = String(title || '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/^[^A-Za-z0-9]+/, '')
        .trim();
    if (!normalized) return false;
    if (key === '#') {
        return /^[0-9]/.test(normalized);
    }
    return normalized[0].toUpperCase() === key;
}

function formatIndexCard(letter, entries, prefix = '.') {
    const nameLines = entries.map((entry, idx) => `⊙ ${idx + 1}. ${entry.title}`);
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ 🌸㊂ ANIME INDEX [ ${letter} ]㊂🌸`,
        '┗━━━━━━━━━━━━━❥❥❥',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        ...nameLines,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Reply with number or anime name for link`,
        `⌬ Next index : ${prefix}index <A-Z or #>`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Watch More ~ ${ANIMEANI_HOME}`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '━━━━━━━━━━━━━━━━━━━━',
        `#animeindex #letter${letter === '#' ? 'num' : letter.toLowerCase()} #anime #animeani`,
        '✩ Powered by ANIME ANICADE'
    ].join('\n');
}

function formatGuideCard(titleTag, rows) {
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ 🌸㊂ ${titleTag}㊂🌸`,
        '┗━━━━━━━━━━━━━❥❥❥',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        ...rows.map((r) => `⊙ ${r}`),
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Watch More ~ ${ANIMEANI_HOME}`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '━━━━━━━━━━━━━━━━━━━━',
        '#animeindex #guide #anime #animeani',
        '✩ Powered by ANIME ANICADE'
    ].join('\n');
}

function formatAnimeLinkCard(item) {
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ 🌸㊂ ${item.title}㊂🌸`,
        '┗━━━━━━━━━━━━━❥❥❥',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '⊙ Source     : ANIME ANICADE',
        `⊙ Status     : ${item.status || 'N/A'}`,
        `⊙ Episode    : ${item.episodes ?? 'N/A'}`,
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
        '#anime #subbed #animeani',
        '✩ Powered by ANIME ANICADE'
    ].join('\n');
}

function appendMatchingEntry(targetList, seenTitles, letter, romaji, english, malId, status, episodes) {
    const cleanRomaji = String(romaji || '').trim();
    const cleanEnglish = String(english || '').trim();
    const fallbackTitle = cleanEnglish || cleanRomaji;
    if (!fallbackTitle || !malId) return;

    const englishMatches = startsWithIndexKey(cleanEnglish, letter);
    const romajiMatches = startsWithIndexKey(cleanRomaji, letter);
    const fallbackMatches = startsWithIndexKey(fallbackTitle, letter);

    if (!englishMatches && !romajiMatches && !fallbackMatches) return;

    const chosenTitle = englishMatches
        ? cleanEnglish
        : (romajiMatches ? cleanRomaji : fallbackTitle);

    const dedupeKey = chosenTitle.toLowerCase();
    if (seenTitles.has(dedupeKey)) return;
    seenTitles.add(dedupeKey);

    targetList.push({
        malId,
        title: chosenTitle,
        status: status || 'N/A',
        episodes: episodes ?? 'N/A',
        url: buildAnimeaniUrl(chosenTitle, malId)
    });
}

async function fetchIndexEntries(letter) {
    const cached = indexCache.get(letter);
    if (cached && Date.now() - cached.savedAt < INDEX_TTL_MS) {
        return cached.items;
    }

    const mapped = [];
    const seenTitles = new Set();

    for (const page of [1, 2]) {
        if (mapped.length >= MAX_INDEX_ITEMS) break;
        try {
            const params = letter === '#'
                ? { page, limit: 25, sfw: true, order_by: 'popularity', sort: 'asc' }
                : { page, letter: letter.toLowerCase(), limit: 25, sfw: true, order_by: 'popularity', sort: 'asc' };

            const res = await axios.get(`${JIKAN_BASE}/anime`, {
                params,
                timeout: HTTP_TIMEOUT_MS,
                headers: { 'User-Agent': 'TRESFOR-XD/1.0' }
            });

            const list = Array.isArray(res?.data?.data) ? res.data.data : [];
            if (list.length === 0) break;

            for (const item of list) {
                const statusLabel = item.airing
                    ? 'AIRING'
                    : (item.status ? String(item.status).toUpperCase() : 'FINISHED');
                appendMatchingEntry(
                    mapped,
                    seenTitles,
                    letter,
                    item.title,
                    item.title_english,
                    item.mal_id,
                    statusLabel,
                    item.episodes
                );
                if (mapped.length >= MAX_INDEX_ITEMS) break;
            }
        } catch (_) {}
    }

    if (mapped.length < 8) {
        try {
            const gql = `
                query ($perPage: Int) {
                    Page(page: 1, perPage: $perPage) {
                        media(type: ANIME, isAdult: false, sort: POPULARITY_DESC) {
                            idMal
                            status
                            episodes
                            title { english romaji }
                        }
                    }
                }
            `;
            const res = await axios.post(
                ANILIST_BASE,
                { query: gql, variables: { perPage: 50 } },
                { timeout: HTTP_TIMEOUT_MS, headers: { 'Content-Type': 'application/json' } }
            );
            const list = res?.data?.data?.Page?.media || [];
            for (const m of list) {
                appendMatchingEntry(
                    mapped,
                    seenTitles,
                    letter,
                    m.title?.romaji,
                    m.title?.english,
                    m.idMal,
                    m.status ? String(m.status).toUpperCase() : 'N/A',
                    m.episodes
                );
                if (mapped.length >= MAX_INDEX_ITEMS) break;
            }
        } catch (_) {}
    }

    if (mapped.length > 0) {
        indexCache.set(letter, { items: mapped, savedAt: Date.now() });
    }
    return mapped;
}

function getSessionKey(chatId, senderId) {
    const cleanChat = String(chatId || '').trim();
    const cleanSender = String(senderId || '').split('@')[0].split(':')[0];
    return `${cleanChat}::${cleanSender}`;
}

function saveIndexSession(chatId, senderId, letter, entries) {
    const key = getSessionKey(chatId, senderId);
    indexSessions.set(key, {
        letter,
        entries,
        updatedAt: Date.now()
    });
}

function getActiveIndexSession(chatId) {
    const cleanChat = String(chatId || '').trim();
    const now = Date.now();
    let latest = null;

    for (const [key, session] of indexSessions.entries()) {
        if (now - session.updatedAt > SESSION_TTL_MS) {
            indexSessions.delete(key);
            continue;
        }
        if (key.startsWith(`${cleanChat}::`)) {
            if (!latest || session.updatedAt > latest.updatedAt) {
                latest = session;
            }
        }
    }
    return latest;
}

async function sendWithImage(sock, chatId, message, text, imageBuffer) {
    const mentionOpts = buildSilentMentionOptions(message);
    if (imageBuffer) {
        await sock.sendMessage(chatId, {
            image: imageBuffer,
            caption: text,
            ...mentionOpts
        });
        return;
    }
    await sock.sendMessage(chatId, {
        text,
        ...mentionOpts
    });
}

async function animeIndexCommand(sock, chatId, message, rawArg = '') {
    if (!sock || !chatId || !message?.key) return;

    const prefix = settings?.prefix || '.';
    const senderId = message.key.participant || message.key.remoteJid;
    const letter = parseLetterInput(rawArg);

    if (!letter) {
        const guideCard = formatGuideCard('INDEX GUIDE', [
            `Usage   : ${prefix}index <A-Z or #>`,
            `Example : ${prefix}index A`,
            `Numbers : ${prefix}index #`,
            'Reply   : Send number or anime name for link'
        ]);
        await sendWithImage(sock, chatId, message, guideCard, getGuideImageBuffer());
        return;
    }

    const entries = await fetchIndexEntries(letter);
    if (!entries.length) {
        const errCard = formatGuideCard('INDEX EMPTY', [
            `Letter  : ${letter}`,
            'Status  : No anime titles found right now',
            `Try     : ${prefix}index A or ${prefix}index #`
        ]);
        await sendWithImage(sock, chatId, message, errCard, getGuideImageBuffer());
        return;
    }

    saveIndexSession(chatId, senderId, letter, entries);
    const indexCard = formatIndexCard(letter, entries, prefix);
    await sendWithImage(sock, chatId, message, indexCard, getLetterImageBuffer(letter));
}

function extractReplyText(message) {
    const m = message?.message || {};
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
}

async function handleAnimeIndexReply(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return false;

    const replyText = extractReplyText(message);
    if (!replyText || replyText.startsWith('.')) return false;

    const session = getActiveIndexSession(chatId);
    if (!session || !Array.isArray(session.entries) || session.entries.length === 0) {
        return false;
    }

    const ctxInfo = message.message?.extendedTextMessage?.contextInfo;
    const quotedText = String(
        ctxInfo?.quotedMessage?.conversation ||
        ctxInfo?.quotedMessage?.extendedTextMessage?.text ||
        ctxInfo?.quotedMessage?.imageMessage?.caption ||
        ''
    );
    const isReplyingToIndexCard = quotedText.includes('ANIME INDEX [');

    let matched = null;

    if (/^\d{1,2}$/.test(replyText)) {
        const idx = parseInt(replyText, 10) - 1;
        if (idx >= 0 && idx < session.entries.length) {
            matched = session.entries[idx];
        } else if (isReplyingToIndexCard) {
            const errCard = formatGuideCard('INVALID NUMBER', [
                `Picked  : ${replyText}`,
                `Range   : 1 to ${session.entries.length}`,
                'Tip     : Reply with a valid number or anime name'
            ]);
            await sendWithImage(sock, chatId, message, errCard, getGuideImageBuffer());
            return true;
        }
    }

    if (!matched) {
        const needle = replyText.toLowerCase().trim();
        matched = session.entries.find((item) => item.title.toLowerCase() === needle) ||
            session.entries.find((item) => item.title.toLowerCase().includes(needle));
    }

    if (!matched) {
        if (isReplyingToIndexCard) {
            const errCard = formatGuideCard('NOT IN INDEX', [
                `Query   : ${replyText}`,
                `Index   : ${session.letter}`,
                'Tip     : Reply with the list number or exact anime name'
            ]);
            await sendWithImage(sock, chatId, message, errCard, getGuideImageBuffer());
            return true;
        }
        return false;
    }

    const linkCard = formatAnimeLinkCard(matched);
    await sendWithImage(sock, chatId, message, linkCard, getLetterImageBuffer(session.letter));
    return true;
}

module.exports = {
    animeIndexCommand,
    handleAnimeIndexReply
};
