/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/meme.js
 * Description : Fetches Cheems memes and sends them in TRESFOR-XD banner
 *               style with quick follow-up command hints (.meme / .joke).
 * ============================================================================ */

const fetch = require('node-fetch');
const settings = require('../settings');

const MEME_ENDPOINT = 'https://shizoapi.onrender.com/api/memes/cheems?apikey=shizo';

function formatMemeBanner(lines, headerTag = '🎭 𝐂𝐇𝐄𝐄𝐌𝐒 𝐌𝐄𝐌𝐄') {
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

async function memeCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Fetch Cheems Meme Image ---
        const response = await fetch(MEME_ENDPOINT, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const contentType = String(response.headers.get('content-type') || '').toLowerCase();
        if (!contentType.includes('image')) {
            throw new Error('Invalid response type from API');
        }

        const imageBuffer = await response.buffer();
        if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
            throw new Error('Empty meme image buffer');
        }

        // --- Send Meme Banner ---
        await sock.sendMessage(
            chatId,
            {
                image: imageBuffer,
                caption: formatMemeBanner([
                    '𝐇𝐞𝐫𝐞\'𝐬 𝐲𝐨𝐮𝐫 𝐜𝐡𝐞𝐞𝐦𝐬 𝐦𝐞𝐦𝐞! 🐕',
                    '𝐍𝐞𝐱𝐭 : *.𝐦𝐞𝐦𝐞* 𝐨𝐫 *.𝐣𝐨𝐤𝐞*',
                    `𝐁𝐲   : ${botName}`
                ], '🎭 𝐂𝐇𝐄𝐄𝐌𝐒 𝐌𝐄𝐌𝐄')
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[MEME] Error in meme command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatMemeBanner([
                        '❌ 𝐌𝐞𝐦𝐞 𝐄𝐫𝐫𝐨𝐫',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐟𝐞𝐭𝐜𝐡 𝐦𝐞𝐦𝐞. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                    ], '⚠️ 𝐌𝐄𝐌𝐄 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[MEME] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = memeCommand;
