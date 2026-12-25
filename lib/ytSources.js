// Independent YouTube download sources verified live 2026-12-25.
// Each returns { downloadUrl, title } — caller downloads + validates bytes
// (some dead APIs return HTML ad pages; validation rejects those).
const axios = require('axios');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

// Adeel YTMP3: server-side conversion, direct MP3 (audio/mpeg, Range OK).
async function adeelAudio({ youtubeUrl, title }) {
    const res = await axios.get('https://ytdl.adeelbaloch.dev/api/audio', {
        params: { url: youtubeUrl }, timeout: 60000, headers: { 'User-Agent': UA }
    });
    const d = res?.data || {};
    if (!d.success || !/^https?:\/\//i.test(String(d.direct || ''))) throw new Error(d.error || 'Adeel: no direct link');
    // Signed link is single-use: download plain/sequential right away,
    // parallel Range requests invalidate it (404).
    const dl = await axios.get(d.direct, {
        responseType: 'arraybuffer', timeout: 120000,
        maxContentLength: 80 * 1024 * 1024, maxBodyLength: 80 * 1024 * 1024,
        headers: { 'User-Agent': UA }
    });
    const buffer = Buffer.from(dl.data);
    if (buffer.length < 50000) throw new Error('Adeel: file too small');
    return { downloadUrl: d.direct, buffer, contentType: String(dl.headers?.['content-type'] || 'audio/mpeg'), title: d.title || title };
}

// Adeel video: proxied googlevideo stream (works even when direct 403s).
async function adeelVideo({ youtubeUrl, title, timeout = 15000, signal }) {
    const res = await axios.get('https://ytdl.adeelbaloch.dev/api/video', {
        params: { url: youtubeUrl, quality: '360' }, timeout, signal, headers: { 'User-Agent': UA }
    });
    const d = res?.data || {};
    if (!d.success || !/^https?:\/\//i.test(String(d.download_url || ''))) throw new Error(d.error || 'Adeel video: no link');
    return { downloadUrl: d.download_url, title: d.title || title };
}

// ABZTECH (savetube backend): direct CDN MP3.
async function abzAudio({ youtubeUrl, title }) {
    const res = await axios.get('https://api-abztech.apps.mistral.run/download/ytmp3', {
        params: { url: youtubeUrl }, timeout: 60000, headers: { 'User-Agent': UA }
    });
    const d = res?.data || {};
    const url = d.downloadUrl || d.url || d.download?.url;
    if (d.status === false || !/^https?:\/\//i.test(String(url || ''))) throw new Error('ABZ: no download link');
    return { downloadUrl: url, title: d.title || title };
}

// ytdl-neww: server-side 360p muxed MP4 via its own CDN proxy — panel IP
// never touches googlevideo (which 403s datacenter IPs). Live 2026-12-25:
// resolve ~10s, 11.1MB h264/aac download ~7s for a 4:23 video.
async function newwVideo({ youtubeUrl, title, timeout = 20000, signal }) {
    const res = await axios.get('https://ytdl-neww.vercel.app/api/v2/ytmp4', {
        params: { url: youtubeUrl, quality: '360' }, timeout, signal, headers: { 'User-Agent': UA }
    });
    const d = res?.data || {};
    const url = d.downloadUrl || d.download_url || d.url;
    if (d.success === false || !/^https?:\/\//i.test(String(url || ''))) throw new Error(d.error || 'ytdl-neww: no link');
    return { downloadUrl: url, title: d.title || title };
}

module.exports = { adeelAudio, adeelVideo, abzAudio, newwVideo };
