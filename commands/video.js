/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/video.js
 * Description : Searches YouTube and downloads MP4 video using multi-provider
 *               fallback with clean timeout and error handling.
 * ============================================================================ */

const axios = require('axios');
const yts = require('yt-search');
const { formatCard, formatError } = require('../lib/uiFormat');

async function resolveVideoDownloadUrl(youtubeUrl) {
    const encoded = encodeURIComponent(youtubeUrl);

    // Provider 1: Cobalt API
    try {
        const res = await axios.post(
            'https://api.cobalt.tools/',
            { url: youtubeUrl, videoQuality: '720' },
            {
                timeout: 15000,
                headers: {
                    'Accept': 'application/json',
                    'Content-Type': 'application/json'
                }
            }
        );
        if (res?.data?.url) return res.data.url;
    } catch (_) {}

    // Provider 2: Siputzx / Vreden-style public endpoints
    const fallbackEndpoints = [
        `https://api.siputzx.my.id/api/d/ytmp4?url=${encoded}`,
        `https://api.vreden.my.id/api/ytmp4?url=${encoded}`
    ];

    for (const endpoint of fallbackEndpoints) {
        try {
            const res = await axios.get(endpoint, { timeout: 15000 });
            const dlUrl =
                res?.data?.data?.dl ||
                res?.data?.data?.download ||
                res?.data?.data?.url ||
                res?.data?.result?.download ||
                res?.data?.result?.url ||
                res?.data?.url;
            if (dlUrl && typeof dlUrl === 'string') return dlUrl;
        } catch (_) {}
    }

    return null;
}

async function videoCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const rawText = (
            message.message?.conversation ||
            message.message?.extendedTextMessage?.text ||
            ''
        ).trim();

        const query = rawText.replace(/^\.(?:video|ytmp4)\b/i, '').trim();
        if (!query) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('🎥 𝐕𝐈𝐃𝐄𝐎 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑', [
                        'Usage   : *.video <title or YouTube link>*',
                        'Example : *.video Suzume trailer*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        let targetUrl = query;
        let videoMeta = null;

        if (!/^https?:\/\//i.test(query)) {
            const search = await yts(query);
            const first = search?.videos?.[0];
            if (!first) {
                await sock.sendMessage(
                    chatId,
                    { text: formatError('🔍 𝐍𝐎 𝐕𝐈𝐃𝐄𝐎 𝐅𝐎𝐔𝐍𝐃', `No YouTube results for "${query}".`) },
                    { quoted: message }
                );
                return;
            }
            targetUrl = first.url;
            videoMeta = first;
        }

        const statusMsg = await sock.sendMessage(
            chatId,
            {
                text: formatCard('⏳ 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐈𝐍𝐆 𝐕𝐈𝐃𝐄𝐎', [
                    `Title : ${videoMeta?.title || targetUrl}`,
                    'State : Fetching video stream...'
                ], { includeFooterEmoji: false })
            },
            { quoted: message }
        );

        const downloadUrl = await resolveVideoDownloadUrl(targetUrl);
        if (!downloadUrl) {
            if (statusMsg?.key) {
                await sock.sendMessage(chatId, {
                    text: formatError('❌ 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃 𝐅𝐀𝐈𝐋𝐄𝐃', 'Video download servers are currently busy or blocking this link. Try another query.'),
                    edit: statusMsg.key
                });
            }
            return;
        }

        const safeTitle = (videoMeta?.title || 'video').replace(/[\\/:*?"<>|]/g, '').slice(0, 60);

        await sock.sendMessage(
            chatId,
            {
                video: { url: downloadUrl },
                mimetype: 'video/mp4',
                fileName: `${safeTitle}.mp4`,
                caption: videoMeta?.title ? `🎬 *${videoMeta.title}*` : undefined
            },
            { quoted: message }
        );

        if (statusMsg?.key) {
            await sock.sendMessage(chatId, {
                text: formatCard('✅ 𝐕𝐈𝐃𝐄𝐎 𝐒𝐄𝐍𝐓', [
                    `Title : ${videoMeta?.title || safeTitle}`
                ], { includeFooterEmoji: false }),
                edit: statusMsg.key
            });
        }
    } catch (err) {
        console.error('[VIDEO] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐕𝐈𝐃𝐄𝐎 𝐄𝐑𝐑𝐎𝐑', 'Failed to download video. Please try again later.') },
            { quoted: message }
        );
    }
}

module.exports = videoCommand;
