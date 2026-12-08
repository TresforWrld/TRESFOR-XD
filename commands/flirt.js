/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/flirt.js
 * Description : Fetches and sends English-only flirt messages with timeout
 *               protection, English fallback lines, and TRESFOR-XD banner
 *               formatting.
 * ============================================================================ */

const fetch = require('node-fetch');
const settings = require('../settings');

const FLIRT_ENDPOINT = 'https://shizoapi.onrender.com/api/texts/flirt';
const SHIZO_API_KEY = 'shizo';
const REQUEST_TIMEOUT_MS = 12000;

const ENGLISH_FLIRT_LINES = [
    'Are you a magician? Because whenever I look at you, everyone else disappears.',
    'Do you have a map? I just got lost in your eyes.',
    'Is your name Wi-Fi? Because I am really feeling a strong connection.',
    'Are you a camera? Every time I look at you, I cannot help but smile.',
    'Do you believe in love at first sight—or should I walk by again?',
    'If beauty were a crime, you would be serving a life sentence.',
    'Are you made of copper and tellurium? Because you are Cu-Te.',
    'Even on my busiest day, seeing your message instantly brightens my mood.'
];

const NON_ENGLISH_WORDS = new Set([
    'tum', 'tu', 'tera', 'teri', 'mere', 'meri', 'mera', 'main', 'mai', 'hum',
    'hai', 'hain', 'tha', 'thi', 'the', 'kya', 'kyun', 'kyu', 'kaise', 'kaisi',
    'kaisa', 'dil', 'jaan', 'pyaar', 'ishq', 'mohabbat', 'aankhein', 'aankhen',
    'raat', 'din', 'sath', 'saath', 'bhi', 'ko', 'ka', 'ki', 'ke', 'se', 'mein',
    'aur', 'nahi', 'nhi', 'mat', 'karo', 'karna', 'acha', 'achha', 'batao',
    'jaaneman', 'jaanu', 'pagal', 'deewana', 'deewani', 'chahat', 'waqt', 'zindagi'
]);

const COMMON_ENGLISH_WORDS = new Set([
    'you', 'your', 'yours', 'me', 'my', 'mine', 'i', 'im', 'love', 'like',
    'smile', 'eyes', 'heart', 'date', 'time', 'day', 'night', 'look', 'see',
    'feel', 'miss', 'want', 'need', 'can', 'could', 'would', 'will', 'are',
    'is', 'am', 'be', 'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'in',
    'on', 'with', 'at', 'as', 'if', 'so', 'just', 'only', 'every', 'always'
]);

let lastFallbackIndex = -1;

function formatFlirtBanner(lines, headerTag = '💘 𝐅𝐋𝐈𝐑𝐓') {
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

function isStrictEnglish(text) {
    const cleaned = String(text || '').trim();
    if (!cleaned) return false;

    // Reject non-Latin scripts (Devanagari, Arabic, CJK, Cyrillic, etc.)
    if (/[^\u0000-\u024F\s—–'"’“”.,!?()/:;&@#+\-*=0-9]/.test(cleaned)) {
        return false;
    }

    const words = cleaned.toLowerCase().match(/[a-z']+/g) || [];
    if (words.length === 0) return false;

    const normalizedWords = words.map((w) => w.replace(/'+/g, ''));
    if (normalizedWords.some((w) => NON_ENGLISH_WORDS.has(w))) {
        return false;
    }

    const englishHits = normalizedWords.filter((w) => COMMON_ENGLISH_WORDS.has(w)).length;
    return englishHits >= 2 || (normalizedWords.length <= 5 && englishHits >= 1);
}

function pickEnglishFallback() {
    let idx = Math.floor(Math.random() * ENGLISH_FLIRT_LINES.length);
    if (ENGLISH_FLIRT_LINES.length > 1 && idx === lastFallbackIndex) {
        idx = (idx + 1 + Math.floor(Math.random() * (ENGLISH_FLIRT_LINES.length - 1))) % ENGLISH_FLIRT_LINES.length;
    }
    lastFallbackIndex = idx;
    return ENGLISH_FLIRT_LINES[idx];
}

// --- Fetch English-Only Flirt Line ---
async function fetchEnglishFlirtText() {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

    try {
        const url = `${FLIRT_ENDPOINT}?apikey=${encodeURIComponent(SHIZO_API_KEY)}`;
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
            throw new Error('Invalid JSON from flirt API');
        }

        const candidate =
            (typeof json?.result === 'string' && json.result.trim()) ||
            (typeof json?.message === 'string' && json.message.trim()) ||
            (typeof json?.data === 'string' && json.data.trim()) ||
            '';

        if (candidate && isStrictEnglish(candidate)) {
            return candidate;
        }
    } catch (err) {
        console.warn('[FLIRT] English fallback triggered:', err?.message || err);
    } finally {
        if (timer) clearTimeout(timer);
    }

    return pickEnglishFallback();
}

async function flirtCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Fetch & Send English Flirt Banner ---
        const flirtMessage = await fetchEnglishFlirtText();
        const messageLines = flirtMessage
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);

        await sock.sendMessage(
            chatId,
            {
                text: formatFlirtBanner([
                    ...messageLines,
                    '',
                    `𝐁𝐲 : ${botName}`
                ], '💘 𝐅𝐋𝐈𝐑𝐓')
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[FLIRT] Error in flirt command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatFlirtBanner([
                        '❌ 𝐅𝐥𝐢𝐫𝐭 𝐄𝐫𝐫𝐨𝐫',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐭 𝐟𝐥𝐢𝐫𝐭 𝐦𝐞𝐬𝐬𝐚𝐠𝐞. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫!'
                    ], '⚠️ 𝐅𝐋𝐈𝐑𝐓 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[FLIRT] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { flirtCommand };
