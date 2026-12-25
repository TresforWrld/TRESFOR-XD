/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/yvideo.js
 * Description : Searches YouTube by video name or URL and downloads the MP4
 *               video via Emmy API YouTube downloaders (with Knightbot fallback).
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const yts = require('yt-search');
const { fetchBuffer } = require('../lib/myfunc');
const settings = require('../settings');
const { emmyYoutubeVideo } = require('../lib/emmyBackups');

const EMMY_API_BASE = 'https://apis.emmyhenztech.name.ng/api';
const KNIGHTBOT_API_BASE = process.env.KNIGHTBOT_API_URL || 'https://api.knightbot.icu';
const KNIGHTBOT_API_KEY = process.env.KNIGHTBOT_API_KEY || settings?.knightbotApiKey || '';

function createTempFilePath(ext = 'mp4') {
    const tempDir = process.env.TMPDIR || path.join(process.cwd(), 'temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    return path.join(tempDir, `yvideo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`);
}

function extractVideoLink(data, depth = 0) {
    if (!data || depth > 5) return '';

    if (typeof data === 'string') {
        const trimmed = data.trim();
        if (/^https?:\/\//i.test(trimmed) && !/youtube\.com\/(watch|shorts)|youtu\.be\//i.test(trimmed)) return trimmed;
        return '';
    }

    if (Array.isArray(data)) {
        for (const item of data) {
            const found = extractVideoLink(item, depth + 1);
            if (found) return found;
        }
        return '';
    }

    if (typeof data === 'object') {
        const preferredKeys = [
            'mp4',
            'video',
            'video_url',
            'videoUrl',
            'download_url',
            'downloadUrl',
            'dl_url',
            'download',
            'link',
            'url'
        ];

        for (const key of preferredKeys) {
            if (data[key] != null) {
                const found = extractVideoLink(data[key], depth + 1);
                if (found) return found;
            }
        }

        for (const val of Object.values(data)) {
            if (val && typeof val === 'object') {
                const found = extractVideoLink(val, depth + 1);
                if (found) return found;
            }
        }
    }

    return '';
}

async function fetchYouTubeVideoUrl(youtubeUrl, title) {
    try {
        const r = await require('../lib/ytSources').emmyToolkitVideo({ youtubeUrl, title });
        if (r?.downloadUrl) return { downloadUrl: r.downloadUrl, resolvedTitle: r.title || title };
    } catch (_) {}
    try {
        const r = await require('../lib/ytSources').newwVideo({ youtubeUrl, title });
        if (r?.downloadUrl) return { downloadUrl: r.downloadUrl, resolvedTitle: r.title || title };
    } catch (_) {}
    try {
        const r = await require('../lib/ytSources').adeelVideo({ youtubeUrl, title });
        if (r?.downloadUrl) return { downloadUrl: r.downloadUrl, resolvedTitle: r.title || title };
    } catch (_) {}
    try {
        const r = await emmyYoutubeVideo({ youtubeUrl, title });
        if (r?.downloadUrl) return { downloadUrl: r.downloadUrl, resolvedTitle: r.title || title };
    } catch (_) {}
    const candidates = [
        {
            url: `${EMMY_API_BASE}/savetube`,
            params: { url: youtubeUrl, type: 'mp4', format: 'mp4', quality: '360' }
        },
        {
            url: `${EMMY_API_BASE}/ytshortdown`,
            params: { url: youtubeUrl, type: 'mp4', format: 'mp4', quality: '360' }
        },
        {
            url: `${EMMY_API_BASE}/clipto`,
            params: { url: youtubeUrl, type: 'video' }
        },
        {
            url: `${EMMY_API_BASE}/ssvid`,
            params: { url: youtubeUrl }
        },
        {
            url: `${EMMY_API_BASE}/ytdl-rapidapi`,
            params: { url: youtubeUrl }
        },
        {
            url: `${KNIGHTBOT_API_BASE}/api/ytmp4`,
            params: {
                url: youtubeUrl,
                link: youtubeUrl,
                query: title,
                ...(KNIGHTBOT_API_KEY ? { apikey: KNIGHTBOT_API_KEY, key: KNIGHTBOT_API_KEY } : {})
            }
        },
        {
            url: `${KNIGHTBOT_API_BASE}/api/download/ytmp4`,
            params: {
                url: youtubeUrl,
                link: youtubeUrl,
                query: title,
                ...(KNIGHTBOT_API_KEY ? { apikey: KNIGHTBOT_API_KEY, key: KNIGHTBOT_API_KEY } : {})
            }
        },
        {
            url: `${KNIGHTBOT_API_BASE}/download/ytmp4`,
            params: {
                url: youtubeUrl,
                link: youtubeUrl,
                query: title,
                ...(KNIGHTBOT_API_KEY ? { apikey: KNIGHTBOT_API_KEY, key: KNIGHTBOT_API_KEY } : {})
            }
        }
    ];

    for (const candidate of candidates) {
        try {
            const res = await axios.get(candidate.url, {
                params: candidate.params,
                timeout: 45000
            });

            const data = res?.data || {};
            if (data?.success === false || data?.status === false) continue;

            const payload = data?.result ?? data?.data ?? data;
            const downloadUrl = extractVideoLink(payload) || extractVideoLink(data);

            if (typeof downloadUrl === 'string' && /^https?:\/\//i.test(downloadUrl)) {
                return {
                    downloadUrl,
                    resolvedTitle: payload?.title || data?.title || title
                };
            }
        } catch (_) {}
    }

    throw new Error('Emmy API and fallback endpoints did not return a valid video download URL.');
}

async function yvideoCommand(sock, chatId, message, queryText = '') {
    const tempPath = createTempFilePath('mp4');
    try {
        if (!sock || !chatId || !message?.key) return;

        const query = String(queryText || '').trim();
        if (!query) {
            await sock.sendMessage(
                chatId,
                { text: '❌ Please enter a video name.\nExample: *.yvideo anime fight amv*' },
                { quoted: message }
            );
            return;
        }

        try { await sock.sendMessage(chatId, { react: { text: '⏳', key: message.key } }); } catch (_) {}

        let videoUrl = query;
        let videoTitle = query;
        let durationText = '';
        let authorName = '';

        if (!/^https?:\/\//i.test(query)) {
            const wantsLyrics = /\blyrics?\b/i.test(query);
            const search = await yts(wantsLyrics || /\b(video|official)\b/i.test(query) ? query : `${query} official video`);
            const ranked = [...(search?.videos || [])].sort((a, b) => {
                const score = (v) => {
                    const t = String(v?.title || '').toLowerCase();
                    let sc = 0;
                    if (!wantsLyrics && /\blyrics?\b/.test(t)) sc -= 25;
                    if (!wantsLyrics && /\b(official audio|visualizer|karaoke|cover)\b/.test(t)) sc -= 12;
                    if (/\b(official (music )?video|music video)\b/.test(t)) sc += 15;
                    if (/\bofficial\b/.test(t)) sc += 5;
                    return sc;
                };
                return score(b) - score(a);
            });
            const firstVideo = ranked[0];
            if (!firstVideo?.url) {
                await sock.sendMessage(
                    chatId,
                    { text: `❌ No YouTube video found for: *${query}*` },
                    { quoted: message }
                );
                return;
            }
            videoUrl = firstVideo.url;
            videoTitle = firstVideo.title || query;
            durationText = firstVideo.timestamp || '';
            authorName = firstVideo.author?.name || '';
        }

        const { downloadUrl, resolvedTitle } = await fetchYouTubeVideoUrl(videoUrl, videoTitle);
        const videoBuffer = await fetchBuffer(downloadUrl);

        if (!videoBuffer || !Buffer.isBuffer(videoBuffer) || videoBuffer.length === 0) {
            throw new Error('Downloaded video buffer is empty.');
        }

        fs.writeFileSync(tempPath, videoBuffer);

        const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const caption = [
            `🎬 *${resolvedTitle}*`,
            authorName ? `👤 Channel: ${authorName}` : '',
            durationText ? `⏱️ Duration: ${durationText}` : '',
            `⚡ Powered by ${brand}`
        ].filter(Boolean).join('\n');

        await sock.sendMessage(
            chatId,
            {
                video: videoBuffer,
                mimetype: 'video/mp4',
                caption
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[YVIDEO] Download error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: '❌ Failed to download YouTube video via Emmy API.' },
            { quoted: message }
        );
    } finally {
        if (fs.existsSync(tempPath)) {
            fs.unlink(tempPath, () => {});
        }
    }
}

module.exports = yvideoCommand;
