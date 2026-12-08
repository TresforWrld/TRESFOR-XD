/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/goodnight.js
 * Description : Fetches and sends English-only goodnight messages with timeout
 *               protection, English fallback lines, and TRESFOR-XD banner
 *               formatting.
 * ============================================================================ */

const fetch = require('node-fetch');
const settings = require('../settings');

const GOODNIGHT_ENDPOINT = 'https://shizoapi.onrender.com/api/texts/lovenight';
const SHIZO_API_KEY = 'shizo';
const REQUEST_TIMEOUT_MS = 12000;

const ENGLISH_GOODNIGHT_LINES = [
    'Goodnight! May your sleep be peaceful, deep, and filled with sweet dreams.',
    'Rest easy tonight—tomorrow is a fresh start with new opportunities.',
    'Turn off the noise, close your eyes, and let tonight recharge your mind. Goodnight!',
    'Wishing you calm nights, cozy rest, and bright mornings ahead. Goodnight!',
    'Sleep tight and dream big—see you when the sun comes back up!',
    'May the night bring you quiet peace, warm comfort, and refreshing rest. Goodnight!',
    'Let go of today’s stress, enjoy a restful night, and wake up ready to shine. Goodnight!'
];

let lastFallbackIndex = -1;

function formatGoodnightBanner(lines, headerTag = '🌙 𝐆𝐎𝐎𝐃𝐍𝐈𝐆𝐇𝐓') {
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

function isLikelyEnglish(text) {
    const cleaned = String(text || '').trim();
    if (!cleaned) return false;

    // Reject non-Latin scripts (such as Hindi/Devanagari, Arabic, CJK, Cyrillic)
    if (/[^\u0000-\u024F\s—–'"’“”.,!?()/:;&@#+\-*=0-9]/.test(cleaned)) {
        return false;
    }

    const words = cleaned.toLowerCase().match(/[a-z']+/g) || [];
    if (words.length === 0) return false;

    const commonEnglishWords = new Set([
        'good', 'night', 'goodnight', 'sleep', 'dream', 'dreams', 'sweet',
        'rest', 'peace', 'peaceful', 'quiet', 'nighttime', 'stars', 'moon',
        'sky', 'love', 'heart', 'you', 'your', 'my', 'me', 'i', 'the', 'a',
        'an', 'and', 'to', 'for', 'of', 'in', 'on', 'with', 'be', 'is', 'are',
        'may', 'will', 'wishing', 'close', 'eyes', 'morning', 'tomorrow', 'tonight'
    ]);

    const englishHits = words.filter((w) => commonEnglishWords.has(w)).length;
    return englishHits >= 2 || (words.length <= 5 && englishHits >= 1);
}

function pickEnglishFallback() {
    let idx = Math.floor(Math.random() * ENGLISH_GOODNIGHT_LINES.length);
    if (ENGLISH_GOODNIGHT_LINES.length > 1 && idx === lastFallbackIndex) {
        idx = (idx + 1 + Math.floor(Math.random() * (ENGLISH_GOODNIGHT_LINES.length - 1))) % ENGLISH_GOODNIGHT_LINES.length;
    }
    lastFallbackIndex = idx;
    return ENGLISH_GOODNIGHT_LINES[idx];
}

// --- Fetch English Goodnight Message ---
async function fetchGoodnightText() {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

    try {
        const url = `${GOODNIGHT_ENDPOINT}?apikey=${encodeURIComponent(SHIZO_API_KEY)}`;
        const res = await fetch(url, {
            signal: controller ? controller.signal : undefined,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });

        const rawText = await res.text().catch(() => '');
        if (!res.ok) {
            throw new Error(rawText || `HTTP ${res.status}`);
        }

        let json;
        try {
            json = JSON.parse(rawText);
        } catch (_) {
            throw new Error('Invalid JSON from goodnight API');
        }

        const candidate =
            (typeof json?.result === 'string' && json.result.trim()) ||
            (typeof json?.message === 'string' && json.message.trim()) ||
            (typeof json?.data === 'string' && json.data.trim()) ||
            '';

        if (candidate && isLikelyEnglish(candidate)) {
            return candidate;
        }
    } catch (err) {
        console.warn('[GOODNIGHT] API fallback triggered:', err?.message || err);
    } finally {
        if (timer) clearTimeout(timer);
    }

    return pickEnglishFallback();
}

async function goodnightCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Fetch & Send English Goodnight Banner ---
        const goodnightMessage = await fetchGoodnightText();
        const messageLines = goodnightMessage
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);

        await sock.sendMessage(
            chatId,
            {
                text: formatGoodnightBanner([
                    ...messageLines,
                    '',
                    `𝐁𝐲 : ${botName}`
                ], '🌙 𝐆𝐎𝐎𝐃𝐍𝐈𝐆𝐇𝐓')
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[GOODNIGHT] Error in goodnight command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatGoodnightBanner([
                        '❌ 𝐆𝐨𝐨𝐝𝐧𝐢𝐠𝐡𝐭 𝐄𝐫𝐫𝐨𝐫',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐭 𝐠𝐨𝐨𝐝𝐧𝐢𝐠𝐡𝐭 𝐦𝐞𝐬𝐬𝐚𝐠𝐞. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫!'
                    ], '⚠️ 𝐆𝐎𝐎𝐃𝐍𝐈𝐆𝐇𝐓 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[GOODNIGHT] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { goodnightCommand };
