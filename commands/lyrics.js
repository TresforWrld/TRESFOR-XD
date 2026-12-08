/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/lyrics.js
 * Description : Fetches song lyrics with request timeouts, LRCLIB fallback,
 *               safe length trimming, and TRESFOR-XD banner formatting.
 * ============================================================================ */

const fetch = require('node-fetch');
const settings = require('../settings');

const MAX_BANNER_CHARS = 4096;
const REQUEST_TIMEOUT_MS = 12000;

function formatLyricsBanner(lines, headerTag = '🎤 𝐒𝐎𝐍𝐆 𝐋𝐘𝐑𝐈𝐂𝐒') {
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

function stripLrcTimestamps(syncedText = '') {
    return String(syncedText || '')
        .replace(/^\s*\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]\s*/gm, '')
        .trim();
}

function extractLyricsText(payload) {
    if (!payload) return '';

    // Handle LRCLIB search array responses
    if (Array.isArray(payload)) {
        for (const item of payload) {
            const found = extractLyricsText(item);
            if (found) return found;
        }
        return '';
    }

    if (typeof payload !== 'object') return '';

    const r = payload.result && typeof payload.result === 'object' ? payload.result : {};
    const d = payload.data && typeof payload.data === 'object' ? payload.data : {};

    const plainCandidate =
        payload.plainLyrics ||
        r.plainLyrics ||
        d.plainLyrics ||
        r.lyrics ||
        d.lyrics ||
        payload.lyrics ||
        (typeof payload.result === 'string' ? payload.result : '') ||
        (typeof payload.data === 'string' ? payload.data : '');

    if (typeof plainCandidate === 'string' && plainCandidate.trim()) {
        return plainCandidate.trim();
    }

    const syncedCandidate =
        payload.syncedLyrics ||
        r.syncedLyrics ||
        d.syncedLyrics ||
        '';

    if (typeof syncedCandidate === 'string' && syncedCandidate.trim()) {
        return stripLrcTimestamps(syncedCandidate);
    }

    return '';
}

async function fetchJsonWithTimeout(url, timeoutMs = REQUEST_TIMEOUT_MS) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
        const res = await fetch(url, {
            signal: controller ? controller.signal : undefined,
            headers: {
                'User-Agent': 'TRESFOR-XD (https://github.com/TresforWrld/TRESFOR-XD)',
                'Accept': 'application/json, text/plain, */*'
            }
        });

        const rawText = await res.text().catch(() => '');
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}${rawText ? `: ${rawText.slice(0, 120)}` : ''}`);
        }

        try {
            return JSON.parse(rawText);
        } catch (_) {
            throw new Error('Provider returned non-JSON response');
        }
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function fetchLyricsFromEndpoints(query) {
    const encoded = encodeURIComponent(query);
    const endpoints = [
        `https://lrclib.net/api/search?q=${encoded}`,
        `https://lyricsapi.fly.dev/api/lyrics?q=${encoded}`,
        `https://api.siputzx.my.id/api/s/lyrics?query=${encoded}`
    ];

    const errors = [];
    for (const url of endpoints) {
        try {
            const data = await fetchJsonWithTimeout(url);
            const found = extractLyricsText(data);
            if (found) {
                return found;
            }
        } catch (err) {
            const msg = err?.name === 'AbortError' ? 'Request timed out' : (err?.message || String(err));
            errors.push(msg);
            console.warn('[LYRICS] Endpoint failed:', url, '->', msg);
        }
    }

    if (errors.length === endpoints.length) {
        throw new Error(errors[0] || 'All lyrics providers failed');
    }

    return '';
}

async function lyricsCommand(sock, chatId, songTitle, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const cleanTitle = typeof songTitle === 'string' ? songTitle.trim() : '';

    try {
        if (!sock || !chatId) return;

        if (!cleanTitle) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatLyricsBanner([
                        '🔍 𝐌𝐢𝐬𝐬𝐢𝐧𝐠 𝐒𝐨𝐧𝐠 𝐍𝐚𝐦𝐞',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐞𝐧𝐭𝐞𝐫 𝐭𝐡𝐞 𝐬𝐨𝐧𝐠 𝐧𝐚𝐦𝐞 𝐭𝐨 𝐠𝐞𝐭 𝐭𝐡𝐞 𝐥𝐲𝐫𝐢𝐜𝐬.',
                        '𝐔𝐬𝐚𝐠𝐞 : *.𝐥𝐲𝐫𝐢𝐜𝐬 <𝐬𝐨𝐧𝐠 𝐧𝐚𝐦𝐞>*'
                    ], '⚠️ 𝐋𝐘𝐑𝐈𝐂𝐒 𝐔𝐒𝐀𝐆𝐄')
                },
                message ? { quoted: message } : undefined
            );
            return;
        }

        const lyrics = await fetchLyricsFromEndpoints(cleanTitle);

        if (!lyrics) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatLyricsBanner([
                        '❌ 𝐋𝐲𝐫𝐢𝐜𝐬 𝐍𝐨𝐭 𝐅𝐨𝐮𝐧𝐝',
                        `𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐟𝐢𝐧𝐝 𝐥𝐲𝐫𝐢𝐜𝐬 𝐟𝐨𝐫 : "${cleanTitle}"`,
                        `𝐁𝐲 : ${botName}`
                    ], '⚠️ 𝐋𝐘𝐑𝐈𝐂𝐒 𝐑𝐄𝐒𝐔𝐋𝐓')
                },
                message ? { quoted: message } : undefined
            );
            return;
        }

        const headerLines = [
            `𝐓𝐢𝐭𝐥𝐞 : ${cleanTitle}`,
            `𝐁𝐲    : ${botName}`,
            ''
        ];
        const baseBanner = formatLyricsBanner(headerLines, '🎤 𝐒𝐎𝐍𝐆 𝐋𝐘𝐑𝐈𝐂𝐒');
        const availableForLyrics = Math.max(200, MAX_BANNER_CHARS - baseBanner.length - 12);
        const trimmedLyrics = lyrics.length > availableForLyrics
            ? `${lyrics.slice(0, availableForLyrics - 3).trimEnd()}...`
            : lyrics;

        const finalText = formatLyricsBanner([
            `𝐓𝐢𝐭𝐥𝐞 : ${cleanTitle}`,
            trimmedLyrics,
            '',
            `𝐁𝐲    : ${botName}`
        ], '🎤 𝐒𝐎𝐍𝐆 𝐋𝐘𝐑𝐈𝐂𝐒');

        await sock.sendMessage(
            chatId,
            { text: finalText },
            message ? { quoted: message } : undefined
        );
    } catch (error) {
        const reason = error?.message || 'Unknown error';
        console.error('[LYRICS] Error in lyrics command:', reason);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatLyricsBanner([
                        '❌ 𝐋𝐲𝐫𝐢𝐜𝐬 𝐄𝐫𝐫𝐨𝐫',
                        `𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐟𝐞𝐭𝐜𝐡 𝐥𝐲𝐫𝐢𝐜𝐬 𝐟𝐨𝐫 "${cleanTitle || 'song'}".`,
                        `𝐑𝐞𝐚𝐬𝐨𝐧 : ${reason.slice(0, 120)}`
                    ], '⚠️ 𝐋𝐘𝐑𝐈𝐂𝐒 𝐄𝐑𝐑𝐎𝐑')
                },
                message ? { quoted: message } : undefined
            );
        } catch (sendErr) {
            console.error('[LYRICS] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { lyricsCommand };
