const axios = require('axios');

const EMMY_BASE = (process.env.EMMY_API_BASE || 'https://apis.emmyhenztech.name.ng').replace(/\/+$/, '');
const SC_CLIENT_ID = process.env.SOUNDCLOUD_CLIENT_ID || '';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

const GOOD_KEY = /download|mp3|audio|stream|dl|link|url|response/i;
const BAD_KEY = /thumb|image|img|cover|artwork|avatar|poster|waveform/i;

function collectUrls(node, keyPath = '', out = []) {
    if (typeof node === 'string') {
        if (/^https?:\/\//i.test(node.trim())) out.push({ url: node.trim(), key: keyPath });
    } else if (Array.isArray(node)) {
        node.forEach((v, i) => collectUrls(v, `${keyPath}[${i}]`, out));
    } else if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) collectUrls(v, `${keyPath}.${k}`, out);
    }
    return out;
}

function extractAudio(payload, fallbackTitle) {
    const urls = collectUrls(payload).filter(
        (u) => !BAD_KEY.test(u.key) && !/\.(jpe?g|png|webp|gif)(\?|$)/i.test(u.url)
    );
    const best = urls.find((u) => GOOD_KEY.test(u.key)) || urls[0];

    const d = payload?.data || {};
    const r = payload?.result || {};
    const title = r.title || d.title || payload?.title || r.name || d.name || fallbackTitle;
    return { downloadUrl: best?.url || '', title: String(title || fallbackTitle) };
}

function cleanQuery(title) {
    return String(title || '')
        .replace(/[\(\[][^\)\]]*(official|video|audio|lyrics?|visualizer|hd|4k)[^\)\]]*[\)\]]/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}

async function findAppleMusicUrl(title) {
    const res = await axios.get('https://itunes.apple.com/search', {
        params: { term: cleanQuery(title), entity: 'song', limit: 1 },
        timeout: 20000,
        headers: { 'User-Agent': UA }
    });
    const hit = res?.data?.results?.[0];
    if (!hit?.trackViewUrl) throw new Error('Apple Music: no matching track found');
    return hit.trackViewUrl;
}

async function findSoundCloudUrl(title) {
    if (!SC_CLIENT_ID) throw new Error('SoundCloud search needs SOUNDCLOUD_CLIENT_ID');
    const res = await axios.get('https://api-v2.soundcloud.com/search/tracks', {
        params: { q: cleanQuery(title), client_id: SC_CLIENT_ID, limit: 1 },
        timeout: 20000,
        headers: { 'User-Agent': UA }
    });
    const hit = res?.data?.collection?.[0];
    if (!hit?.permalink_url) throw new Error('SoundCloud: no matching track found');
    return hit.permalink_url;
}

async function callEmmy(endpoint, trackUrl, fallbackTitle) {
    const res = await axios.get(`${EMMY_BASE}${endpoint}`, {
        params: { url: trackUrl },
        timeout: 60000,
        headers: { 'User-Agent': UA }
    });
    const parsed = extractAudio(res?.data, fallbackTitle);
    if (!parsed.downloadUrl) throw new Error(`${endpoint} returned no download URL`);
    return parsed;
}

// Each takes { youtubeUrl, title } and resolves { downloadUrl, title }
async function emmyAppleMusic({ title }) {
    const link = await findAppleMusicUrl(title);
    return callEmmy('/api/aplmate-download', link, title);
}

async function emmySoundCloud({ youtubeUrl, title }) {
    // If the user pasted a SoundCloud link, use it directly
    const link = /soundcloud\.com/i.test(youtubeUrl || '') ? youtubeUrl : await findSoundCloudUrl(title);
    return callEmmy('/api/soundcloud-download', link, title);
}

// Stream endpoint as a last resort
async function emmySoundCloudStream({ youtubeUrl, title }) {
    const link = /soundcloud\.com/i.test(youtubeUrl || '') ? youtubeUrl : await findSoundCloudUrl(title);
    return callEmmy('/api/soundcloud-stream', link, title);
}

module.exports = { emmyAppleMusic, emmySoundCloud, emmySoundCloudStream };
