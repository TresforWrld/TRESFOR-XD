/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/fact.js
 * Description : Fetches and sends English-only random facts with timeout
 *               protection, English fallback facts, and TRESFOR-XD banner
 *               formatting.
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');

const FACT_ENDPOINT = 'https://uselessfacts.jsph.pl/random.json';
const REQUEST_TIMEOUT_MS = 12000;

const ENGLISH_FALLBACK_FACTS = [
    'Honey never spoils; archaeologits have found pots of honey in ancient Egyptian tombs that are over 3,000 years old and still edible.',
    'Octopuses have three hearts, nine brains, and blue blood.',
    'A day on Venus is longer than a year on Venus because it rotates so slowly on its axis.',
    'Bananas are berries, whereas strawberries are not.',
    'Wombat droppings are cube-shaped, which helps keep them from rolling away.',
    'Sea otters hold hands while sleeping so they do not drift apart in the water.'
];

let lastFallbackIndex = -1;

function formatFactBanner(lines, headerTag = '🧠 𝐑𝐀𝐍𝐃𝐎𝐌 𝐅𝐀𝐂𝐓') {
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

    // Reject non-Latin scripts (such as Devanagari, Arabic, CJK, Cyrillic)
    if (/[^\u0000-\u024F\s—–'"’“”.,!?()/:;&@#+\-*=0-9%]/.test(cleaned)) {
        return false;
    }

    const words = cleaned.toLowerCase().match(/[a-z']+/g) || [];
    if (words.length === 0) return false;

    const commonEnglishWords = new Set([
        'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'in', 'on', 'with',
        'is', 'are', 'was', 'were', 'be', 'been', 'have', 'has', 'had', 'can',
        'could', 'will', 'would', 'it', 'its', 'they', 'their', 'that', 'this',
        'from', 'by', 'as', 'at', 'more', 'than', 'one', 'two', 'three', 'world'
    ]);

    const hits = words.filter((w) => commonEnglishWords.has(w)).length;
    return hits >= 2 || (words.length <= 5 && hits >= 1);
}

function pickEnglishFallbackFact() {
    let idx = Math.floor(Math.random() * ENGLISH_FALLBACK_FACTS.length);
    if (ENGLISH_FALLBACK_FACTS.length > 1 && idx === lastFallbackIndex) {
        idx = (idx + 1 + Math.floor(Math.random() * (ENGLISH_FALLBACK_FACTS.length - 1))) % ENGLISH_FALLBACK_FACTS.length;
    }
    lastFallbackIndex = idx;
    return ENGLISH_FALLBACK_FACTS[idx];
}

// --- Fetch English-Only Random Fact ---
async function fetchEnglishFactText() {
    try {
        const response = await axios.get(FACT_ENDPOINT, {
            timeout: REQUEST_TIMEOUT_MS,
            params: { language: 'en' },
            headers: {
                Accept: 'application/json',
                'User-Agent': 'TRESFOR-XD'
            }
        });

        const candidate = typeof response?.data?.text === 'string' ? response.data.text.trim() : '';
        if (candidate && isStrictEnglish(candidate)) {
            return candidate;
        }
    } catch (err) {
        console.warn('[FACT] API fallback triggered:', err?.message || err);
    }

    return pickEnglishFallbackFact();
}

module.exports = async function (sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Fetch & Send English Fact Banner ---
        const fact = await fetchEnglishFactText();
        const factLines = fact
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);

        await sock.sendMessage(
            chatId,
            {
                text: formatFactBanner([
                    ...factLines,
                    '',
                    `𝐁𝐲 : ${botName}`
                ], '🧠 𝐑𝐀𝐍𝐃𝐎𝐌 𝐅𝐀𝐂𝐓')
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[FACT] Error fetching fact:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatFactBanner([
                        '❌ 𝐅𝐚𝐜𝐭 𝐄𝐫𝐫𝐨𝐫',
                        '𝐒𝐨𝐫𝐫𝐲, 𝐈 𝐜𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐟𝐞𝐭𝐜𝐡 𝐚 𝐟𝐚𝐜𝐭 𝐫𝐢𝐠𝐡𝐭 𝐧𝐨𝐰.'
                    ], '⚠️ 𝐅𝐀𝐂𝐓 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[FACT] Error reply failed:', sendErr?.message || sendErr);
        }
    }
};
