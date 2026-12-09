/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/dare.js
 * Description : Fetches and sends English-only dare prompts with timeout
 *               protection, an expanded 106-item English fallback dare pool,
 *               and TRESFOR-XD banner formatting.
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
    'Compliment the person who sent the message right before yours in one honest sentence.',
    'Send the 7th photo in your camera roll right now.',
    'Speak only in questions for the next 5 minutes in this chat.',
    'Send a voice note whispering a dramatic movie trailer intro.',
    'Change your WhatsApp status/about to "Loading personality..." for the rest of today.',
    'Type your next two messages in ALL CAPS.',
    'Type your next two messages in all lowercase with zero punctuation.',
    'Send a funny meme or sticker that describes your mood right now.',
    'Give a dramatic 3-sentence weather report for where you are right now.',
    'Reply to the last message in the chat as if you are a sports commentator.',
    'Send the oldest photo currently sitting in your gallery.',
    'End your next four messages with the word "over".',
    'Send a voice note singing the chorus of your favorite song.',
    'Share an unpopular food opinion and defend it for 30 seconds.',
    'Let someone in the chat choose your next WhatsApp about/bio line.',
    'Type a message backward (e.g., "hello" -> "olleh").',
    'Send a voice note pretending you just discovered how to use a smartphone.',
    'Pick one emoji and use it at the end of every message for the next 10 minutes.',
    'Tell the chat the most recent thing you searched for.',
    'Send a screenshot of your current battery percentage.',
    'Act like a strict teacher grading the last message sent in the chat.',
    'Send a voice note doing your best robot impression.',
    'Write a 4-line poem about snacks or food.',
    'Send the 12th photo in your gallery without looking first.',
    'Apologize to your phone battery for how hard it works today.',
    'Send a voice note saying "Pineapple belongs on pizza" even if you disagree.',
    'Describe your day so far using only 5 words.',
    'Send a GIF that matches your current energy level.',
    'Pretend you are a news anchor breaking urgent news about this group chat.',
    'Send a voice note laughing like a villain from a cartoon.',
    'Share a fun fact you know off the top of your head.',
    'Let the group pick a nickname for you for the next 15 minutes.',
    'Type your next message with a space between every letter (like "h e l l o").',
    'Send a photo of your current desk, table, or floor.',
    'Send a voice note giving motivational advice like a gym coach.',
    'Name three songs you would put on a road-trip playlist.',
    'Reply to the next person who messages as if you are a royal butler.',
    'Send the 3rd screenshot in your gallery.',
    'Send a voice note counting from 1 to 10 in an excited voice.',
    'Share one skill you wish you had instantly.',
    'Type a message without using the letter "e".',
    'Send a voice note saying "I forgot what I was going to say" in a dramatic tone.',
    'Pick a movie title that best describes your current week.',
    'Send a photo of the nearest mug, cup, or water bottle to you.',
    'Give the group a 10-second pep talk.',
    'Send a voice note reading the last message in the chat like a dramatic poem.',
    'Share your favorite childhood game or cartoon.',
    'Type your next message using only emojis (at least 5 emojis).',
    'Send a voice note pretending you are calling customer support.',
    'Tell the chat what you would buy first if you won a free shopping spree.',
    'Send the 15th photo in your gallery.',
    'Act like a tour guide showing visitors around your room.',
    'Send a voice note saying "Plot twist!" in three different voices.',
    'Share one thing that always makes you smile.',
    'Write a short 3-line review of this group chat.',
    'Send a voice note pretending you are stuck in slow-motion.',
    'Pick one person in the chat and give them a movie character title.',
    'Send a photo of your shoes or socks right now.',
    'Send a voice note wishing everyone a great time in your radio DJ voice.',
    'Share your go-to comfort meal.',
    'Type your next message starting every word with the same letter if possible.',
    'Send a voice note pretending you just saw a shooting star.',
    'Tell the chat the last book, show, or series episode you finished.',
    'Send the 9th photo in your gallery.',
    'Give a 2-sentence pitch for a fictional video game.',
    'Send a voice note saying "Mission accomplished" like a secret agent.',
    'Share one habit you are trying to build this month.',
    'Reply to the next message with pure enthusiasm and exclamation marks.',
    'Send a photo of the sky or window view near you right now.',
    'Send a voice note doing a sports play-by-play of someone typing.',
    'Name a superpower you would pick if you could only use it once a day.',
    'Type a message with every other word in UPPERCASE.',
    'Send a voice note saying "Good vibes only in this chat" like an announcer.',
    'Share your favorite season of the year and why.',
    'Send the 5th image in your downloads or recent media.',
    'Act like a medieval knight greeting the group chat.',
    'Send a voice note pretending you are whispering a top-secret clue.',
    'Tell the chat one thing you are looking forward to this week.',
    'Write a dramatic 2-line caption for drinking a glass of water.',
    'Send a voice note saying "Stay legendary" in your deepest voice.',
    'Pick a theme song for yourself entering a room.',
    'Send a photo of your favorite snack or treat.',
    'Give a polite 1-sentence compliment to two different members in the chat.',
    'Send a voice note pretending you are an excited gamer winning a match.',
    'Share the first word that comes to mind when you hear "midnight".',
    'Type your next two messages ending with a question mark even if it is a statement.',
    'Send a voice note saying "Time for a quick break!" cheerfully.',
    'Tell the chat what app you open most often besides WhatsApp.',
    'Send the 10th photo in your gallery.',
    'Act like a polite museum guide explaining a random object near you.',
    'Send a voice note saying "See you at the top" like a coach.',
    'Share your favorite quote or saying.',
    'Write a 3-line story about a brave little cat.',
    'Send a voice note giving a cheerful sign-off to the chat.',
    'Tell the chat your favorite ice cream or dessert flavor.',
    'Send the 2nd photo in your camera roll.',
    'Act like a friendly weather forecaster predicting sunshine ahead.',
    'Send a voice note saying "Keep shining" in an upbeat voice.',
    'Share one place you would love to visit someday.',
    'Write a 2-line haiku-style message about coding or gaming.',
    'Send a voice note saying "That is all for tonight!" like a TV host.'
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
