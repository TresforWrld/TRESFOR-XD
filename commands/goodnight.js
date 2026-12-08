/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/goodnight.js
 * Description : Fetches goodnight messages with timeout protection, local
 *               fallback lines, and TRESFOR-XD banner formatting.
 * ============================================================================ */

const fetch = require('node-fetch');
const settings = require('../settings');

const GOODNIGHT_ENDPOINT = 'https://shizoapi.onrender.com/api/texts/lovenight';
const SHIZO_API_KEY = 'shizo';
const REQUEST_TIMEOUT_MS = 12000;

const FALLBACK_GOODNIGHT_LINES = [
    'Goodnight! May your sleep be peaceful, deep, and filled with sweet dreams.',
    'Rest easy tonight—tomorrow is a fresh start with new opportunities.',
    'Turn off the noise, close your eyes, and let tonight recharge your mind. Goodnight!',
    'Wishing you calm nights, cozy rest, and bright mornings ahead. Goodnight!',
    'Sleep tight and dream big—see you when the sun comes back up!'
];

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

        const msg =
            (typeof json?.result === 'string' && json.result.trim()) ||
            (typeof json?.message === 'string' && json.message.trim()) ||
            (typeof json?.data === 'string' && json.data.trim()) ||
            '';

        if (msg) return msg;
    } catch (err) {
        console.warn('[GOODNIGHT] API fallback triggered:', err?.message || err);
    } finally {
        if (timer) clearTimeout(timer);
    }

    return FALLBACK_GOODNIGHT_LINES[Math.floor(Math.random() * FALLBACK_GOODNIGHT_LINES.length)];
}

async function goodnightCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Fetch & Send Goodnight Banner ---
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
