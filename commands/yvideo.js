/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/yvideo.js
 * Description : Searches YouTube by video name and downloads the video via
 *               Knightbot API.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const yts = require('yt-search');
const { fetchBuffer } = require('../lib/myfunc');
const settings = require('../settings');

const KNIGHTBOT_API_BASE = process.env.KNIGHTBOT_API_URL || 'https://api.knightbot.icu';
const KNIGHTBOT_API_KEY = process.env.KNIGHTBOT_API_KEY || settings?.knightbotApiKey || '';

function createTempFilePath(ext = 'mp4') {
    const tempDir = process.env.TMPDIR || path.join(process.cwd(), 'temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    return path.join(tempDir, `yvideo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`);
}

async function fetchKnightbotVideoUrl(youtubeUrl, title) {
    const endpoints = [
        `${KNIGHTBOT_API_BASE}/api/ytmp4`,
        `${KNIGHTBOT_API_BASE}/api/download/ytmp4`,
        `${KNIGHTBOT_API_BASE}/download/ytmp4`
    ];

    for (const url of endpoints) {
        try {
            const res = await axios.get(url, {
                params: {
                    url: youtubeUrl,
                    link: youtubeUrl,
                    query: title,
                    ...(KNIGHTBOT_API_KEY ? { apikey: KNIGHTBOT_API_KEY, key: KNIGHTBOT_API_KEY } : {})
                },
                timeout: 45000
            });

            const data = res?.data || {};
            const downloadUrl =
                data?.result?.url ||
                data?.result?.download_url ||
                data?.result?.link ||
                data?.result?.video ||
                data?.url ||
                data?.download_url ||
                data?.link ||
                '';

            if (typeof downloadUrl === 'string' && /^https?:\/\//i.test(downloadUrl)) {
                return {
                    downloadUrl,
                    resolvedTitle: data?.result?.title || data?.title || title
                };
            }
        } catch (_) {}
    }

    throw new Error('Knightbot API did not return a valid video download URL.');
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

        await sock.sendMessage(
            chatId,
            { text: `🔍 Searching & fetching video: *${query}*...` },
            { quoted: message }
        );

        let videoUrl = query;
        let videoTitle = query;
        let durationText = '';
        let authorName = '';

        if (!/^https?:\/\//i.test(query)) {
            const search = await yts(query);
            const firstVideo = search?.videos?.[0];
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

        const { downloadUrl, resolvedTitle } = await fetchKnightbotVideoUrl(videoUrl, videoTitle);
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
                video: fs.readFileSync(tempPath),
                mimetype: 'video/mp4',
                caption
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[YVIDEO] Download error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: '❌ Failed to download YouTube video via Knightbot API.' },
            { quoted: message }
        );
    } finally {
        if (fs.existsSync(tempPath)) {
            fs.unlink(tempPath, () => {});
        }
    }
}

module.exports = yvideoCommand;
