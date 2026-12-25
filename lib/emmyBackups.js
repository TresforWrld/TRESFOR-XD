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


// Emmy AIO returns result.medias[] of direct googlevideo streams.
// result.url is just the watch page — never use it as a download.
function pickAioMedia(payload, kind) {
    const medias = payload?.result?.medias || payload?.data?.medias || payload?.medias || [];
    const list = (Array.isArray(medias) ? medias : []).filter((m) => m && /^https?:\/\//i.test(String(m.url || '')));
    if (kind === 'audio') {
        const aud = list.filter((m) => String(m.type || '').toLowerCase() === 'audio' || /^audio\//i.test(String(m.mimeType || '')));
        aud.sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
        return aud.find((m) => /mp4a|m4a/i.test(String(m.mimeType || m.ext || ''))) || aud[0] || null;
    }
    // Video: only muxed (video+audio) streams play with sound in WhatsApp.
    const muxed = list.filter((m) => m.audioQuality && Number(m.height) > 0 && /avc1/i.test(String(m.mimeType || '')));
    muxed.sort((a, b) => Math.abs((Number(a.height)||0)-480) - Math.abs((Number(b.height)||0)-480));
    return muxed[0] || null;
}
async function fetchAio(youtubeUrl) {
    const res = await axios.get(`${EMMY_BASE}/api/aio-rapidapi`, {
        params: { url: youtubeUrl }, timeout: 45000, headers: { 'User-Agent': UA }
    });
    if (res?.data?.status === false) throw new Error(res.data.error || 'Emmy AIO failed');
    return res.data;
}
async function emmyYoutubeAudio({ youtubeUrl, title }) {
    const data = await fetchAio(youtubeUrl);
    const media = pickAioMedia(data, 'audio');
    if (!media) throw new Error('Emmy AIO: no audio stream');
    return { downloadUrl: media.url, title: data?.result?.title || title };
}
async function emmyYoutubeVideo({ youtubeUrl, title }) {
    const data = await fetchAio(youtubeUrl);
    const media = pickAioMedia(data, 'video');
    if (!media) throw new Error('Emmy AIO: no muxed video stream');
    return { downloadUrl: media.url, title: data?.result?.title || title };
}
module.exports = { emmyAppleMusic, emmySoundCloud, emmySoundCloudStream, emmyYoutubeAudio, emmyYoutubeVideo, pickAioMedia };

