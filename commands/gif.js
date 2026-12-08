/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/gif.js
 * Description : Searches GIPHY for GIFs and sends them as videos in
 *               TRESFOR-XD banner style with timeout and API key guards.
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');

const GIPHY_SEARCH_URL = 'https://api.giphy.com/v1/gifs/search';
const REQUEST_TIMEOUT_MS = 15000;

function formatGifBanner(lines, headerTag = '🎞️ 𝐆𝐈𝐅 𝐒𝐄𝐀𝐑𝐂𝐇') {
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

function resolveQueryAndQuoted(queryOrMessage, maybeMessage) {
    // Support both gifCommand(sock, chatId, 'cats', message) and gifCommand(sock, chatId, message)
    if (queryOrMessage && typeof queryOrMessage === 'object' && queryOrMessage.message) {
        const m = queryOrMessage.message;
        const rawText = (
            m.conversation ||
            m.extendedTextMessage?.text ||
            m.imageMessage?.caption ||
            ''
        ).trim();
        const cleaned = rawText.replace(/^[.!#/\\]?(?:gif|giphy)\b\s*/i, '').trim();
        return { searchQuery: cleaned, quotedMsg: queryOrMessage };
    }

    const searchQuery = typeof queryOrMessage === 'string' ? queryOrMessage.trim() : '';
    const quotedMsg = maybeMessage && typeof maybeMessage === 'object' && maybeMessage.message
        ? maybeMessage
        : undefined;

    return { searchQuery, quotedMsg };
}

function pickGifMediaUrl(item) {
    const images = item?.images || {};
    return (
        images.downsized_medium?.mp4 ||
        images.original?.mp4 ||
        images.downsized_medium?.url ||
        images.downsized?.url ||
        images.original?.url ||
        ''
    ).trim();
}

async function gifCommand(sock, chatId, query, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId) return;

        const { searchQuery, quotedMsg } = resolveQueryAndQuoted(query, message);
        const sendOpts = quotedMsg?.key ? { quoted: quotedMsg } : undefined;

        if (!searchQuery) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatGifBanner([
                        '⚠️ 𝐒𝐞𝐚𝐫𝐜𝐡 𝐓𝐞𝐫𝐦 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐬𝐞𝐚𝐫𝐜𝐡 𝐭𝐞𝐫𝐦 𝐟𝐨𝐫 𝐭𝐡𝐞 𝐆𝐈𝐅.',
                        '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐠𝐢𝐟 𝐚𝐧𝐢𝐦𝐞 𝐜𝐚𝐭*'
                    ], '⚠️ 𝐆𝐈𝐅 𝐔𝐒𝐀𝐆𝐄')
                },
                sendOpts
            );
            return;
        }

        const apiKey = typeof settings?.giphyApiKey === 'string' ? settings.giphyApiKey.trim() : '';
        if (!apiKey) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatGifBanner([
                        '🔑 𝐀𝐏𝐈 𝐊𝐞𝐲 𝐌𝐢𝐬𝐬𝐢𝐧𝐠',
                        '𝐆𝐈𝐏𝐇𝐘 𝐀𝐏𝐈 𝐤𝐞𝐲 𝐢𝐬 𝐧𝐨𝐭 𝐜𝐨𝐧𝐟𝐢𝐠𝐮𝐫𝐞𝐝 𝐢𝐧 𝐬𝐞𝐭𝐭𝐢𝐧𝐠𝐬.𝐣𝐬.'
                    ], '⚠️ 𝐆𝐈𝐅 𝐂𝐎𝐍𝐅𝐈𝐆')
                },
                sendOpts
            );
            return;
        }

        // --- Fetch GIF From GIPHY ---
        const response = await axios.get(GIPHY_SEARCH_URL, {
            timeout: REQUEST_TIMEOUT_MS,
            params: {
                api_key: apiKey,
                q: searchQuery,
                limit: 1,
                rating: 'g'
            }
        });

        const firstItem = Array.isArray(response?.data?.data) ? response.data.data[0] : null;
        const gifUrl = pickGifMediaUrl(firstItem);

        if (gifUrl) {
            await sock.sendMessage(
                chatId,
                {
                    video: { url: gifUrl },
                    caption: formatGifBanner([
                        `𝐐𝐮𝐞𝐫𝐲 : "${searchQuery}"`,
                        `𝐁𝐲    : ${botName}`
                    ], '🎞️ 𝐆𝐈𝐅 𝐒𝐄𝐀𝐑𝐂𝐇')
                },
                sendOpts
            );
        } else {
            await sock.sendMessage(
                chatId,
                {
                    text: formatGifBanner([
                        '🔍 𝐍𝐨 𝐆𝐈𝐅𝐬 𝐅𝐨𝐮𝐧𝐝',
                        `𝐍𝐨 𝐆𝐈𝐅𝐬 𝐟𝐨𝐮𝐧𝐝 𝐟𝐨𝐫 "${searchQuery}".`
                    ], '⚠️ 𝐆𝐈𝐅 𝐑𝐄𝐒𝐔𝐋𝐓')
                },
                sendOpts
            );
        }
    } catch (error) {
        console.error('[GIF] Error fetching GIF:', error?.message || error);
        try {
            const { quotedMsg } = resolveQueryAndQuoted(query, message);
            await sock.sendMessage(
                chatId,
                {
                    text: formatGifBanner([
                        '❌ 𝐆𝐈𝐅 𝐄𝐫𝐫𝐨𝐫',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐟𝐞𝐭𝐜𝐡 𝐆𝐈𝐅. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                    ], '⚠️ 𝐆𝐈𝐅 𝐄𝐑𝐑𝐎𝐑')
                },
                quotedMsg?.key ? { quoted: quotedMsg } : undefined
            );
        } catch (sendErr) {
            console.error('[GIF] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = gifCommand;
