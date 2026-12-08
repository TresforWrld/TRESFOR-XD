/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/removebg.js
 * Description : Removes backgrounds from images via URL, replied image, or
 *               image caption and responds in TRESFOR-XD banner style.
 * ============================================================================ */

const axios = require('axios');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { uploadImage } = require('../lib/uploadImage');
const settings = require('../settings');

function formatRemoveBgBanner(lines, headerTag = '✂️ 𝐁𝐀𝐂𝐊𝐆𝐑𝐎𝐔𝐍𝐃 𝐑𝐄𝐌𝐎𝐕𝐄𝐑') {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function isValidUrl(string) {
    try {
        const parsed = new URL(String(string || '').trim());
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch (_) {
        return false;
    }
}

async function downloadStreamToBuffer(stream) {
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

// --- Media Extraction Helper ---
async function getQuotedOrOwnImageUrl(sock, message) {
    // 1) Quoted image (highest priority)
    const quoted = message?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (quoted?.imageMessage) {
        const stream = await downloadContentFromMessage(quoted.imageMessage, 'image');
        const buffer = await downloadStreamToBuffer(stream);
        if (!buffer.length) return null;
        return await uploadImage(buffer);
    }

    // 2) Image in the current message
    if (message?.message?.imageMessage) {
        const stream = await downloadContentFromMessage(message.message.imageMessage, 'image');
        const buffer = await downloadStreamToBuffer(stream);
        if (!buffer.length) return null;
        return await uploadImage(buffer);
    }

    return null;
}

module.exports = {
    name: 'removebg',
    alias: ['rmbg', 'nobg'],
    category: 'general',
    desc: 'Remove background from images',
    async exec(sock, message, args = []) {
        const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const chatId = message?.key?.remoteJid;

        try {
            if (!sock || !chatId) return;

            let imageUrl = null;
            const safeArgs = Array.isArray(args) ? args : [];

            // --- Resolve Image URL from Argument or Message ---
            if (safeArgs.length > 0) {
                const url = safeArgs.join(' ').trim();
                if (isValidUrl(url)) {
                    imageUrl = url;
                } else {
                    await sock.sendMessage(chatId, {
                        text: formatRemoveBgBanner([
                            '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐔𝐑𝐋',
                            '𝐔𝐬𝐚𝐠𝐞 : *.𝐫𝐞𝐦𝐨𝐯𝐞𝐛𝐠 <𝐡𝐭𝐭𝐩𝐬://𝐞𝐱𝐚𝐦𝐩𝐥𝐞.𝐜𝐨𝐦/𝐢𝐦𝐚𝐠𝐞.𝐣𝐩𝐠>*'
                        ], '⚠️ 𝐑𝐌𝐁𝐆 𝐔𝐒𝐀𝐆𝐄')
                    }, { quoted: message });
                    return;
                }
            } else {
                imageUrl = await getQuotedOrOwnImageUrl(sock, message);

                if (!imageUrl) {
                    await sock.sendMessage(chatId, {
                        text: formatRemoveBgBanner([
                            '📸 𝐑𝐞𝐦𝐨𝐯𝐞 𝐁𝐚𝐜𝐤𝐠𝐫𝐨𝐮𝐧𝐝',
                            '• *.𝐫𝐞𝐦𝐨𝐯𝐞𝐛𝐠 <𝐢𝐦𝐚𝐠𝐞_𝐮𝐫𝐥>*',
                            '• 𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐰𝐢𝐭𝐡 *.𝐫𝐞𝐦𝐨𝐯𝐞𝐛𝐠*',
                            '• 𝐒𝐞𝐧𝐝 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐰𝐢𝐭𝐡 *.𝐫𝐞𝐦𝐨𝐯𝐞𝐛𝐠*'
                        ], '✂️ 𝐁𝐀𝐂𝐊𝐆𝐑𝐎𝐔𝐍𝐃 𝐑𝐄𝐌𝐎𝐕𝐄𝐑')
                    }, { quoted: message });
                    return;
                }
            }

            // --- Process Image via Background Removal API ---
            const apiUrl = `https://api.siputzx.my.id/api/iloveimg/removebg?image=${encodeURIComponent(imageUrl)}`;

            const response = await axios.get(apiUrl, {
                responseType: 'arraybuffer',
                timeout: 30000,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            });

            const outBuffer = Buffer.isBuffer(response?.data) ? response.data : Buffer.from(response?.data || '');
            const headText = outBuffer.slice(0, 64).toString('utf8').trimStart().toLowerCase();
            const isHtml = headText.startsWith('<!doctype') || headText.startsWith('<html');

            if (response.status === 200 && outBuffer.length > 256 && !isHtml) {
                await sock.sendMessage(chatId, {
                    image: outBuffer,
                    caption: formatRemoveBgBanner([
                        '✨ 𝐁𝐚𝐜𝐤𝐠𝐫𝐨𝐮𝐧𝐝 𝐑𝐞𝐦𝐨𝐯𝐞𝐝',
                        `𝐏𝐫𝐨𝐜𝐞𝐬𝐬𝐞𝐝 𝐛𝐲 : ${botName}`
                    ], '✨ 𝐑𝐌𝐁𝐆 𝐂𝐎𝐌𝐏𝐋𝐄𝐓𝐄')
                }, { quoted: message });
            } else {
                throw new Error('Failed to process image');
            }
        } catch (error) {
            console.error('[RMBG] Error:', error?.message || error);

            const errorLines = ['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐑𝐞𝐦𝐨𝐯𝐞 𝐁𝐚𝐜𝐤𝐠𝐫𝐨𝐮𝐧𝐝'];
            if (error?.response?.status === 429) {
                errorLines.push('𝐑𝐚𝐭𝐞 𝐥𝐢𝐦𝐢𝐭 𝐞𝐱𝐜𝐞𝐞𝐝𝐞𝐝. 𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.');
            } else if (error?.response?.status === 400) {
                errorLines.push('𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐢𝐦𝐚𝐠𝐞 𝐔𝐑𝐋 𝐨𝐫 𝐟𝐨𝐫𝐦𝐚𝐭.');
            } else if (error?.response?.status === 500) {
                errorLines.push('𝐒𝐞𝐫𝐯𝐞𝐫 𝐞𝐫𝐫𝐨𝐫. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.');
            } else if (error?.code === 'ECONNABORTED') {
                errorLines.push('𝐑𝐞𝐪𝐮𝐞𝐬𝐭 𝐭𝐢𝐦𝐞𝐝 𝐨𝐮𝐭. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧.');
            } else if (error?.message && (error.message.includes('ENOTFOUND') || error.message.includes('ECONNREFUSED'))) {
                errorLines.push('𝐍𝐞𝐭𝐰𝐨𝐫𝐤 𝐞𝐫𝐫𝐨𝐫. 𝐂𝐡𝐞𝐜𝐤 𝐲𝐨𝐮𝐫 𝐜𝐨𝐧𝐧𝐞𝐜𝐭𝐢𝐨𝐧.');
            } else {
                errorLines.push('𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐩𝐫𝐨𝐜𝐞𝐬𝐬 𝐭𝐡𝐞 𝐢𝐦𝐚𝐠𝐞.');
            }

            try {
                await sock.sendMessage(chatId, {
                    text: formatRemoveBgBanner(errorLines, '⚠️ 𝐑𝐌𝐁𝐆 𝐄𝐑𝐑𝐎𝐑')
                }, { quoted: message });
            } catch (sendErr) {
                console.error('[RMBG] Error reply failed:', sendErr?.message || sendErr);
            }
        }
    }
};
