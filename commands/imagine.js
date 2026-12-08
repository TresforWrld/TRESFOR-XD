/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/imagine.js
 * Description : Enhances image prompts and generates AI images in TRESFOR-XD
 *               banner style with timeout and buffer validation.
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');

const IMAGINE_ENDPOINT = 'https://shizoapi.onrender.com/api/ai/imagine';
const IMAGINE_API_KEY = 'shizo';
const REQUEST_TIMEOUT_MS = 60000;

function formatImagineBanner(lines, headerTag = '🎨 𝐀𝐈 𝐈𝐌𝐀𝐆𝐈𝐍𝐄') {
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

function extractImagePrompt(message) {
    const m = message?.message || {};
    const rawText = (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        ''
    ).trim();

    if (!rawText) return '';

    // Strip leading command token like ".imagine", "/imagine", "!imagine", or "imagine"
    const stripped = rawText.replace(/^[.!#/\\]?(?:imagine|img|gen)\b\s*/i, '').trim();
    return stripped;
}

function enhancePrompt(prompt) {
    const qualityEnhancers = [
        'high quality',
        'detailed',
        'masterpiece',
        'best quality',
        'ultra realistic',
        '4k',
        'highly detailed',
        'professional photography',
        'cinematic lighting',
        'sharp focus'
    ];

    const shuffled = [...qualityEnhancers].sort(() => Math.random() - 0.5);
    const numEnhancers = Math.floor(Math.random() * 2) + 3; // 3 to 4 enhancers
    const selectedEnhancers = shuffled.slice(0, numEnhancers);

    return `${prompt}, ${selectedEnhancers.join(', ')}`;
}

function isLikelyJsonBuffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length === 0) return true;
    const head = buf.slice(0, 64).toString('utf8').trimStart();
    return head.startsWith('{') || head.startsWith('[') || head.toLowerCase().startsWith('<!doctype') || head.toLowerCase().startsWith('<html');
}

async function imagineCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        const imagePrompt = extractImagePrompt(message);
        if (!imagePrompt) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatImagineBanner([
                        '⚠️ 𝐏𝐫𝐨𝐦𝐩𝐭 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐩𝐫𝐨𝐦𝐩𝐭 𝐟𝐨𝐫 𝐢𝐦𝐚𝐠𝐞 𝐠𝐞𝐧𝐞𝐫𝐚𝐭𝐢𝐨𝐧.',
                        '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐢𝐦𝐚𝐠𝐢𝐧𝐞 𝐚 𝐛𝐞𝐚𝐮𝐭𝐢𝐟𝐮𝐥 𝐬𝐮𝐧𝐬𝐞𝐭 𝐨𝐯𝐞𝐫 𝐦𝐨𝐮𝐧𝐭𝐚𝐢𝐧𝐬*'
                    ], '⚠️ 𝐈𝐌𝐀𝐆𝐈𝐍𝐄 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        await sock.sendMessage(
            chatId,
            {
                text: formatImagineBanner([
                    '🎨 𝐆𝐞𝐧𝐞𝐫𝐚𝐭𝐢𝐧𝐠 𝐘𝐨𝐮𝐫 𝐈𝐦𝐚𝐠𝐞...',
                    `𝐏𝐫𝐨𝐦𝐩𝐭 : "${imagePrompt}"`,
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐰𝐚𝐢𝐭 𝐚 𝐦𝐨𝐦𝐞𝐧𝐭.'
                ], '⏳ 𝐈𝐌𝐀𝐆𝐈𝐍𝐄 𝐏𝐑𝐎𝐂𝐄𝐒𝐒𝐈𝐍𝐆')
            },
            { quoted: message }
        );

        const enhancedPrompt = enhancePrompt(imagePrompt);
        const url = `${IMAGINE_ENDPOINT}?apikey=${encodeURIComponent(IMAGINE_API_KEY)}&query=${encodeURIComponent(enhancedPrompt)}`;

        const response = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout: REQUEST_TIMEOUT_MS,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });

        const imageBuffer = Buffer.from(response.data);
        if (isLikelyJsonBuffer(imageBuffer)) {
            throw new Error('API did not return a valid image buffer');
        }

        await sock.sendMessage(
            chatId,
            {
                image: imageBuffer,
                caption: formatImagineBanner([
                    `𝐏𝐫𝐨𝐦𝐩𝐭 : "${imagePrompt}"`,
                    `𝐁𝐲     : ${botName}`
                ], '🎨 𝐀𝐈 𝐈𝐌𝐀𝐆𝐈𝐍𝐄')
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[IMAGINE] Error in imagine command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatImagineBanner([
                        '❌ 𝐈𝐦𝐚𝐠𝐢𝐧𝐞 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐧𝐞𝐫𝐚𝐭𝐞 𝐢𝐦𝐚𝐠𝐞. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                    ], '⚠️ 𝐈𝐌𝐀𝐆𝐈𝐍𝐄 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[IMAGINE] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = imagineCommand;
