/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/instagram.js
 * Description : Downloads Instagram posts, reels, and media via Knightbot API
 *               (with ruhend-scraper fallback) in TRESFOR-XD banner style.
 * ============================================================================ */

const axios = require('axios');
const { extractUrl } = require('../lib/downloadOptions');
const { igdl } = require('ruhend-scraper');
const settings = require('../settings');

const processedMessages = new Set();

const INSTAGRAM_URL_REGEX =
    /https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am)\/(?:p|reel|reels|tv|share)\/[^\s)>\]"']+/i;

function formatIgBanner(lines, headerTag = '📸 𝐈𝐍𝐒𝐓𝐀𝐆𝐑𝐀𝐌 𝐃𝐋') {
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function extractMessageText(message) {
    const m = message?.message || {};
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
}

function extractUniqueMedia(mediaData) {
    const uniqueMedia = [];
    const seenUrls = new Set();

    for (const media of mediaData || []) {
        const url = typeof media === 'string' ? media.trim() : String(media?.url || '').trim();
        if (!url || seenUrls.has(url)) continue;
        seenUrls.add(url);
        uniqueMedia.push({
            url,
            type: typeof media === 'object' ? media?.type : undefined
        });
    }

    return uniqueMedia;
}

function isValidMediaUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return /^https?:\/\//i.test(url.trim()) && (
        url.includes('cdninstagram.com') ||
        url.includes('fbcdn.net') ||
        url.includes('instagram.com') ||
        url.includes('http')
    );
}

function parseKnightbotIgResponse(payload) {
    if (!payload) return [];
    const candidates = [
        payload.result,
        payload.data,
        payload.media,
        payload.url ? [payload.url] : null,
        payload.result?.data,
        payload.result?.media,
        payload.data?.data,
        payload.data?.media
    ];

    for (const group of candidates) {
        if (Array.isArray(group) && group.length > 0) {
            return group;
        }
    }

    if (typeof payload.result === 'string' && payload.result.startsWith('http')) {
        return [{ url: payload.result }];
    }

    return [];
}

async function fetchInstagramMedia(igUrl) {
    const endpoints = [
        `https://knightbot-api.vercel.app/api/igdl?url=${encodeURIComponent(igUrl)}`,
        `https://knightbot-api.vercel.app/api/download/igdl?url=${encodeURIComponent(igUrl)}`
    ];

    for (const endpoint of endpoints) {
        try {
            const res = await axios.get(endpoint, {
                timeout: 45000,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            });
            const items = parseKnightbotIgResponse(res?.data);
            if (items.length > 0) {
                return items;
            }
        } catch (apiErr) {
            console.warn('[IG] Knightbot API attempt failed:', endpoint, '->', apiErr?.message || apiErr);
        }
    }

    // Fallback to ruhend-scraper if Knightbot API returns nothing
    const scraped = await igdl(igUrl);
    return Array.isArray(scraped?.data) ? scraped.data : [];
}

async function instagramCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        const msgId = message.key.id;
        if (msgId) {
            if (processedMessages.has(msgId)) return;
            processedMessages.add(msgId);
            const timer = setTimeout(() => processedMessages.delete(msgId), 5 * 60 * 1000);
            if (typeof timer.unref === 'function') timer.unref();
        }

        const text = extractMessageText(message);
        const igUrlDirect = extractUrl(message, /(?:instagram\.com|instagr\.am)/i);
        if (!text && !igUrlDirect) {
            await sock.sendMessage(chatId, {
                text: formatIgBanner([
                    '⚠️ 𝐋𝐢𝐧𝐤 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚𝐧 𝐈𝐧𝐬𝐭𝐚𝐠𝐫𝐚𝐦 𝐩𝐨𝐬𝐭, 𝐫𝐞𝐞𝐥, 𝐨𝐫 𝐯𝐢𝐝𝐞𝐨 𝐥𝐢𝐧𝐤.',
                    '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐢𝐠 https://www.instagram.com/reel/...*'
                ], '⚠️ 𝐈𝐆 𝐔𝐒𝐀𝐆𝐄')
            }, { quoted: message });
            return;
        }

        const match = text.match(INSTAGRAM_URL_REGEX);
        const igUrl = igUrlDirect || (match ? match[0] : '');

        if (!igUrl) {
            await sock.sendMessage(chatId, {
                text: formatIgBanner([
                    '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐈𝐆 𝐋𝐢𝐧𝐤',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐯𝐚𝐥𝐢𝐝 𝐈𝐧𝐬𝐭𝐚𝐠𝐫𝐚𝐦 𝐩𝐨𝐬𝐭, 𝐫𝐞𝐞𝐥, 𝐨𝐫 𝐯𝐢𝐝𝐞𝐨 𝐥𝐢𝐧𝐤.'
                ], '⚠️ 𝐈𝐆 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
            return;
        }

        await sock.sendMessage(chatId, {
            react: { text: '🔄', key: message.key }
        });

        const rawMedia = await fetchInstagramMedia(igUrl);
        const uniqueMedia = extractUniqueMedia(rawMedia).filter((m) => isValidMediaUrl(m.url));
        const mediaToDownload = uniqueMedia.slice(0, 20);

        if (mediaToDownload.length === 0) {
            await sock.sendMessage(chatId, {
                text: formatIgBanner([
                    '❌ 𝐍𝐨 𝐌𝐞𝐝𝐢𝐚 𝐅𝐨𝐮𝐧𝐝',
                    '𝐓𝐡𝐞 𝐩𝐨𝐬𝐭 𝐦𝐚𝐲 𝐛𝐞 𝐩𝐫𝐢𝐯𝐚𝐭𝐞, 𝐫𝐞𝐦𝐨𝐯𝐞𝐝, 𝐨𝐫 𝐮𝐧𝐬𝐮𝐩𝐩𝐨𝐫𝐭𝐞𝐝.'
                ], '⚠️ 𝐈𝐆 𝐑𝐄𝐒𝐔𝐋𝐓')
            }, { quoted: message });
            return;
        }

        let sentCount = 0;

        for (let i = 0; i < mediaToDownload.length; i++) {
            const media = mediaToDownload[i];
            const mediaUrl = media.url;

            try {
                const isVideo =
                    /\.(mp4|mov|avi|mkv|webm)(?:[?#].*)?$/i.test(mediaUrl) ||
                    media.type === 'video' ||
                    /\/(?:reel|reels|tv)\//i.test(igUrl);

                const caption = mediaToDownload.length > 1
                    ? `📸 ${i + 1}/${mediaToDownload.length}`
                    : '';

                if (isVideo) {
                    await sock.sendMessage(chatId, {
                        video: { url: mediaUrl },
                        mimetype: 'video/mp4',
                        ...(caption ? { caption } : {})
                    }, { quoted: message });
                } else {
                    await sock.sendMessage(chatId, {
                        image: { url: mediaUrl },
                        ...(caption ? { caption } : {})
                    }, { quoted: message });
                }

                sentCount++;

                if (i < mediaToDownload.length - 1) {
                    await new Promise((resolve) => setTimeout(resolve, 1000));
                }
            } catch (mediaError) {
                console.error(`[IG] Error sending media ${i + 1}:`, mediaError?.message || mediaError);
            }
        }

        if (sentCount === 0) {
            await sock.sendMessage(chatId, {
                text: formatIgBanner([
                    '❌ 𝐒𝐞𝐧𝐝 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐝𝐞𝐥𝐢𝐯𝐞𝐫 𝐭𝐡𝐞 𝐈𝐧𝐬𝐭𝐚𝐠𝐫𝐚𝐦 𝐦𝐞𝐝𝐢𝐚 𝐟𝐢𝐥𝐞𝐬.'
                ], '⚠️ 𝐈𝐆 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
        }
    } catch (error) {
        console.error('[IG] Error in Instagram command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatIgBanner([
                    '❌ 𝐈𝐆 𝐄𝐫𝐫𝐨𝐫',
                    '𝐀𝐧 𝐞𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝 𝐰𝐡𝐢𝐥𝐞 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐭𝐡𝐞 𝐈𝐧𝐬𝐭𝐚𝐠𝐫𝐚𝐦 𝐥𝐢𝐧𝐤.'
                ], '⚠️ 𝐈𝐆 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
        } catch (sendErr) {
            console.error('[IG] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = instagramCommand;
