/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/wallpaper.js
 * Description : Fetches anime wallpapers across multiple APIs with fallback
 *               and returns styled image captions via lib/uiFormat.
 * ============================================================================ */

const axios = require('axios');
const { formatCard, formatError } = require('../lib/uiFormat');

const UA_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'application/json, image/*, */*'
};

const FALLBACK_WALLPAPER_IMAGES = [
    'https://img.magnific.com/free-photo/anime-moon-landscape_23-2151645871.jpg?semt=ais_hybrid&w=740&q=80',
    'https://cdn.myanimelist.net/images/anime/10/47347l.jpg',
    'https://cdn.myanimelist.net/images/anime/13/33465l.jpg'
];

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

function extractQuery(message) {
    const m = message?.message || {};
    const raw = (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
    const parts = raw.split(/\s+/);
    return parts.slice(1).join(' ').trim();
}

async function downloadImageBuffer(url, minBytes = 2048) {
    if (!url || typeof url !== 'string' || !url.startsWith('http')) {
        throw new Error('Invalid image URL');
    }
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 35000,
        maxRedirects: 5,
        headers: UA_HEADERS
    });
    const buf = Buffer.from(res.data || '');
    const ct = String(res.headers?.['content-type'] || '').toLowerCase();
    if (buf.length < minBytes || ct.includes('text/html') || ct.includes('application/json')) {
        throw new Error('Response is not a valid image');
    }
    return buf;
}

async function fetchFallbackWallpaperBuffer() {
    for (const url of FALLBACK_WALLPAPER_IMAGES) {
        try {
            const buffer = await downloadImageBuffer(url, 512);
            return {
                buffer,
                source: 'animeani fallback',
                resolution: 'HD'
            };
        } catch (_) {}
    }
    return null;
}

function mapCategoryForApis(query = '') {
    const q = query.toLowerCase();
    if (q.includes('neko') || q.includes('cat')) return 'neko';
    if (q.includes('shinobu')) return 'shinobu';
    if (q.includes('megumin')) return 'megumin';
    if (q.includes('awoo')) return 'awoo';
    return 'waifu';
}

async function fetchFromNekosBest(query = '') {
    const cat = mapCategoryForApis(query);
    const res = await axios.get(`https://nekos.best/api/v2/${cat}`, {
        timeout: 20000,
        headers: UA_HEADERS
    });
    const item = res?.data?.results?.[0];
    if (!item?.url) throw new Error('nekos.best returned no image');
    const buffer = await downloadImageBuffer(item.url);
    const w = item?.dimensions?.width;
    const h = item?.dimensions?.height;
    return {
        buffer,
        source: 'nekos.best',
        resolution: w && h ? `${w}x${h}` : 'HD'
    };
}

async function fetchFromWaifuPics(query = '') {
    const cat = mapCategoryForApis(query);
    const safeCat = ['waifu', 'neko', 'shinobu', 'megumin', 'awoo'].includes(cat) ? cat : 'waifu';
    const res = await axios.get(`https://api.waifu.pics/sfw/${safeCat}`, {
        timeout: 20000,
        headers: UA_HEADERS
    });
    const url = res?.data?.url;
    if (!url) throw new Error('waifu.pics returned no image');
    const buffer = await downloadImageBuffer(url);
    return {
        buffer,
        source: 'waifu.pics',
        resolution: 'HD'
    };
}

async function fetchFromWaifuIm(query = '') {
    const params = {
        is_nsfw: 'false',
        limit: 5
    };
    if (query) {
        params.included_tags = query.toLowerCase().split(/\s+/)[0];
    }
    const res = await axios.get('https://api.waifu.im/search', {
        params,
        timeout: 20000,
        headers: UA_HEADERS
    });
    const images = Array.isArray(res?.data?.images) ? res.data.images : [];
    if (!images.length) throw new Error('waifu.im returned no image');
    const chosen = images[Math.floor(Math.random() * images.length)];
    const buffer = await downloadImageBuffer(chosen.url);
    return {
        buffer,
        source: 'waifu.im',
        resolution: chosen.width && chosen.height ? `${chosen.width}x${chosen.height}` : 'HD'
    };
}

async function fetchFromWallhaven(query = '') {
    const q = query ? `anime ${query}` : 'anime wallpaper';
    const res = await axios.get('https://wallhaven.cc/api/v1/search', {
        params: {
            q,
            categories: '010',
            purity: '100',
            sorting: 'random',
            atleast: '1280x720'
        },
        timeout: 20000,
        headers: UA_HEADERS
    });
    const list = Array.isArray(res?.data?.data) ? res.data.data : [];
    if (!list.length) throw new Error('wallhaven returned no results');
    const chosen = list[Math.floor(Math.random() * Math.min(list.length, 8))];
    const url = chosen?.path || chosen?.thumbs?.large;
    const buffer = await downloadImageBuffer(url);
    return {
        buffer,
        source: 'wallhaven',
        resolution: chosen?.resolution || 'HD'
    };
}

async function resolveWallpaper(query = '') {
    const providers = [
        () => fetchFromNekosBest(query),
        () => fetchFromWaifuPics(query),
        () => fetchFromWaifuIm(query),
        () => fetchFromWallhaven(query)
    ];

    let lastErr;
    for (const provider of providers) {
        try {
            return await provider();
        } catch (err) {
            lastErr = err;
        }
    }

    const fallback = await fetchFallbackWallpaperBuffer();
    if (fallback) return fallback;

    throw lastErr || new Error('All anime wallpaper providers failed');
}

async function wallpaperCommand(sock, chatId, message) {
    const mentionOpts = buildSilentMentionOptions(message);

    try {
        if (!sock || !chatId || !message?.key) return;
        const query = extractQuery(message);
        const wp = await resolveWallpaper(query);

        const baseCard = formatCard('🖼️ 𝐀𝐍𝐈𝐌𝐄 𝐖𝐀𝐋𝐋𝐏𝐀𝐏𝐄𝐑', [
            `Theme      : ${query || 'Random Anime'}`,
            `Resolution : ${wp.resolution}`,
            `Provider   : ${wp.source}`
        ]);
        const caption = `${baseCard}\n✩ Powered by ANIME ANICADE`;

        await sock.sendMessage(chatId, {
            image: wp.buffer,
            caption,
            ...mentionOpts
        });
    } catch (err) {
        console.error('[WALLPAPER] Error:', err?.message || err);
        const errText = formatError(
            '⚠️ 𝐖𝐀𝐋𝐋𝐏𝐀𝐏𝐄𝐑 𝐄𝐑𝐑𝐎𝐑',
            'Could not load an anime wallpaper right now. Try another keyword or run *.wallpaper* again.'
        );
        await sock.sendMessage(chatId, {
            text: `${errText}\n✩ Powered by ANIME ANICADE`,
            ...mentionOpts
        });
    }
}

module.exports = wallpaperCommand;
