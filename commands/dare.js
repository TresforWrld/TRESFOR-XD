/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/dare.js
 * Description : Fetches and sends English-only dare prompts with timeout
 *               protection, English fallback dares, and TRESFOR-XD banner
 *               formatting.
 * ============================================================================ */

const fetch = require('node-fetch');
const settings = require('../settings');

const DARE_ENDPOINT = 'https://shizoapi.onrender.com/api/texts/dare';
const SHIZO_API_KEY = 'shizo';
const REQUEST_TIMEOUT_MS = 12000;

const ENGLISH_FALLBACK_DARES = [
    'Send your most recently taken photo in the chat with zero explanation.',
    'Change your WhatsApp profile picture to a funny emoji or cartoon for the next hour.',
    'Send a voice note saying "I am the official hype manager of this chat" in your most serious voice.',
    'Let the group pick a single word that you must include in your next three messages.',
    'Type your next message using only your non-dominant hand.',
    'Compliment the person who sent the message right before yours in one honest sentence.'
];

const NON_ENGLISH_WORDS = new Set([
    'tum', 'tu', 'tera', 'teri', 'mere', 'meri', 'mera', 'main', 'mai', 'hum',
    'hai', 'hain', 'tha', 'thi', 'the', 'kya', 'kyun', 'kyu', 'kaise', 'kaisi',
    'kaisa', 'batao', 'karo', 'karna', 'mat', 'nahi', 'nhi', 'aur', 'se', 'ko'
]);

const COMMON_ENGLISH_WORDS = new Set([
    'send', 'your', 'you', 'the', 'a', 'an', 'to', 'for', 'in', 'on', 'with',
    'of', 'and', 'or', 'is', 'are', 'be', 'do', 'say', 'tell', 'show', 'post',
    'share', 'message', 'chat', 'photo', 'voice', 'next', 'group', 'name'
]);

let lastDareIndex = -1;

function formatDareBanner(lines, headerTag = '🔥 𝐃𝐀𝐑𝐄') {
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

    const normalized = words.map((w) => w.replace(/'+/g, ''));
    if (normalized.some((w) => NON_ENGLISH_WORDS.has(w))) {
        return false;
    }

    const hits = normalized.filter((w) => COMMON_ENGLISH_WORDS.has(w)).length;
    return hits >= 2 || (normalized.length <= 5 && hits >= 1);
}

function pickEnglishFallbackDare() {
    let idx = Math.floor(Math.random() * ENGLISH_FALLBACK_DARES.length);
    if (ENGLISH_FALLBACK_DARES.length > 1 && idx === lastDareIndex) {
        idx = (idx + 1 + Math.floor(Math.random() * (ENGLISH_FALLBACK_DARES.length - 1))) % ENGLISH_FALLBACK_DARES.length;
    }
    lastDareIndex = idx;
    return ENGLISH_FALLBACK_DARES[idx];
}

// --- Fetch English-Only Dare Prompt ---
async function fetchEnglishDareText() {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

    try {
        const url = `${DARE_ENDPOINT}?apikey=${encodeURIComponent(SHIZO_API_KEY)}`;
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
            throw new Error('Invalid JSON from dare API');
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
        console.warn('[DARE] English fallback triggered:', err?.message || err);
    } finally {
        if (timer) clearTimeout(timer);
    }

    return pickEnglishFallbackDare();
}

async function dareCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Fetch & Send English Dare Banner ---
        const dareMessage = await fetchEnglishDareText();
        const dareLines = dareMessage
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);

        await sock.sendMessage(
            chatId,
            {
                text: formatDareBanner([
                    ...dareLines,
                    '',
                    `𝐁𝐲 : ${botName}`
                ], '🔥 𝐃𝐀𝐑𝐄')
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[DARE] Error in dare command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatDareBanner([
                        '❌ 𝐃𝐚𝐫𝐞 𝐄𝐫𝐫𝐨𝐫',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐭 𝐝𝐚𝐫𝐞. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫!'
                    ], '⚠️ 𝐃𝐀𝐑𝐄 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[DARE] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { dareCommand };
