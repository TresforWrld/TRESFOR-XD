// yt-dlp audio fallback (play.js requires this; it was missing).
const { ytdlpDownload } = require('./mediaKit');

async function getAudio(video) {
    const url = typeof video === 'string' ? video : video?.url;
    if (!url) throw new Error('yt-dlp: no video url');
    const r = await ytdlpDownload(url, { audio: true, maxMb: 60 });
    return { buffer: r.buffer, contentType: 'audio/mpeg', title: r.title, source: 'yt-dlp' };
}

module.exports = { getAudio };
