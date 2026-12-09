/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/waifuApi.js
 * Description : Fetches anime waifu images directly from public APIs with
 *               automatic fallback and buffer verification.
 * ============================================================================ */

const axios = require('axios');

const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'application/json, image/*, */*'
};

function pickCategory(query = '') {
    const q = String(query || '').toLowerCase();
    if (q.includes('neko') || q.includes('cat')) return 'neko';
    if (q.includes('kitsune') || q.includes('fox')) return 'kitsune';
    if (q.includes('shinobu')) return 'shinobu';
    if (q.includes('megumin')) return 'megumin';
    return 'waifu';
}

async function fetchImageBuffer(url) {
    if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
        throw new Error('Invalid URL');
    }
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 25000,
        maxRedirects: 5,
        headers: HEADERS
    });
    const buffer = Buffer.from(res.data || '');
    const contentType = String(res.headers?.['content-type'] || '').toLowerCase();
    if (buffer.length < 1024 || contentType.includes('text/html') || contentType.includes('application/json')) {
        throw new Error('Invalid image payload');
    }
    return buffer;
}

async function tryNekosBest(cat) {
    const endpoint = ['waifu', 'neko', 'kitsune'].includes(cat) ? cat : 'waifu';
    const res = await axios.get(`https://nekos.best/api/v2/${endpoint}`, {
        params: { amount: 1 },
        timeout: 15000,
        headers: HEADERS
    });
    const item = res?.data?.results?.[0];
    if (!item?.url) throw new Error('nekos.best empty');
    const buffer = await fetchImageBuffer(item.url);
    return {
        buffer,
        url: item.url,
        source: 'nekos.best',
        artist: item.artist_name || item.anime_name || 'Anime Art'
    };
}

async function tryWaifuPics(cat) {
    const endpoint = ['waifu', 'neko', 'shinobu', 'megumin'].includes(cat) ? cat : 'waifu';
    const res = await axios.get(`https://api.waifu.pics/sfw/${endpoint}`, {
        timeout: 15000,
        headers: HEADERS
    });
    const url = res?.data?.url;
    if (!url) throw new Error('waifu.pics empty');
    const buffer = await fetchImageBuffer(url);
    return {
        buffer,
        url,
        source: 'waifu.pics',
        artist: 'Anime Art'
    };
}

async function tryWaifuIm(query = '') {
    const params = { is_nsfw: 'false', limit: 1 };
    const cleanTag = String(query || '').trim().toLowerCase().split(/\s+/)[0];
    if (cleanTag && /^[a-z0-9_-]{2,20}$/.test(cleanTag)) {
        params.included_tags = cleanTag;
    }
    const res = await axios.get('https://api.waifu.im/search', {
        params,
        timeout: 15000,
        headers: HEADERS
    });
    const img = res?.data?.images?.[0];
    if (!img?.url) throw new Error('waifu.im empty');
    const buffer = await fetchImageBuffer(img.url);
    return {
        buffer,
        url: img.url,
        source: 'waifu.im',
        artist: img.artist?.name || 'Anime Art'
    };
}

async function tryWaifuBest() {
    const res = await axios.get('https://waifu.best/images', {
        params: { IsNsfw: 'False', PageSize: 1 },
        timeout: 15000,
        headers: HEADERS
    });
    const item = res?.data?.items?.[0];
    if (!item?.url) throw new Error('waifu.best empty');
    const buffer = await fetchImageBuffer(item.url);
    return {
        buffer,
        url: item.url,
        source: 'waifu.best',
        artist: item.author || 'Anime Art'
    };
}

async function fetchWaifuFromApis(query = '') {
    const cat = pickCategory(query);
    const providers = [
        () => tryNekosBest(cat),
        () => tryWaifuPics(cat),
        () => tryWaifuIm(query),
        () => tryWaifuBest()
    ];

    let lastError;
    for (const run of providers) {
        try {
            return await run();
        } catch (err) {
            lastError = err;
        }
    }
    throw lastError || new Error('All APIs failed');
}

module.exports = {
    fetchWaifuFromApis
};
