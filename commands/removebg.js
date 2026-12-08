/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/remini.js
 * Description : Enhances and upscales images from URLs, replied images, or
 *               image captions with fallback support in TRESFOR-XD style.
 * ============================================================================ */

const axios = require('axios');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { uploadImage } = require('../lib/uploadImage');
const settings = require('../settings');

const AXIOS_DEFAULTS = {
    timeout: 60000,
    maxRedirects: 5,
    headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': '*/*'
    }
};

function formatReminiBanner(lines, headerTag = '✨ 𝐈𝐌𝐀𝐆𝐄 𝐄𝐍𝐇𝐀𝐍𝐂𝐄𝐑') {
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

function isValidHttpUrl(str) {
    try {
        const u = new URL(String(str || '').trim());
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch (_) {
        return false;
    }
}

function isHtmlOrJsonText(buf) {
    if (!Buffer.isBuffer(buf) || buf.length === 0) return true;
    const head = buf.slice(0, 64).toString('utf8').trimStart().toLowerCase();
    return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('{') || head.startsWith('[');
}

function extractResultUrl(payload) {
    if (!payload || typeof payload !== 'object') return '';
    const d = payload.data && typeof payload.data === 'object' ? payload.data : payload;
    const r = payload.result && typeof payload.result === 'object' ? payload.result : {};
    const candidate =
        payload.url ||
        payload.image ||
        payload.output ||
        payload.download ||
        d.url ||
        d.image ||
        d.output ||
        d.download ||
        r.url ||
        r.image ||
        r.output ||
        (typeof payload.result === 'string' ? payload.result : '');
    return typeof candidate === 'string' ? candidate.trim() : '';
}

async function downloadStreamToBuffer(stream) {
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

// --- Extract Image URL from Quoted Image, Current Image, or URL Argument ---
async function resolveInputImageUrl(sock, message, args = []) {
    const safeArgs = Array.isArray(args) ? args : [];
    const argUrl = safeArgs.join(' ').trim();

    if (argUrl) {
        if (!isValidHttpUrl(argUrl)) {
            return { error: 'invalid_url' };
        }
        return { url: argUrl };
    }

    const quoted = message?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (quoted?.imageMessage) {
        const stream = await downloadContentFromMessage(quoted.imageMessage, 'image');
        const buf = await downloadStreamToBuffer(stream);
        if (!buf.length) return { error: 'empty_media' };
        const uploaded = await uploadImage(buf);
        return uploaded ? { url: uploaded } : { error: 'upload_failed' };
    }

    if (message?.message?.imageMessage) {
        const stream = await downloadContentFromMessage(message.message.imageMessage, 'image');
        const buf = await downloadStreamToBuffer(stream);
        if (!buf.length) return { error: 'empty_media' };
        const uploaded = await uploadImage(buf);
        return uploaded ? { url: uploaded } : { error: 'upload_failed' };
    }

    return { error: 'missing_input' };
}

async function fetchEnhancedBufferFromEndpoint(templateUrl, imageUrl) {
    const endpoint = templateUrl.replace('{url}', encodeURIComponent(imageUrl));
    const res = await axios.get(endpoint, {
        ...AXIOS_DEFAULTS,
        responseType: 'arraybuffer'
    });

    const rawBuf = Buffer.isBuffer(res?.data) ? res.data : Buffer.from(res?.data || '');
    if (rawBuf.length > 512 && !isHtmlOrJsonText(rawBuf)) {
        return rawBuf;
    }

    try {
        const json = JSON.parse(rawBuf.toString('utf8'));
        const resultUrl = extractResultUrl(json);
        if (resultUrl && isValidHttpUrl(resultUrl)) {
            const imgRes = await axios.get(resultUrl, {
                ...AXIOS_DEFAULTS,
                responseType: 'arraybuffer'
            });
            const imgBuf = Buffer.isBuffer(imgRes?.data) ? imgRes.data : Buffer.from(imgRes?.data || '');
            if (imgBuf.length > 512 && !isHtmlOrJsonText(imgBuf)) {
                return imgBuf;
            }
        }
    } catch (_) {
        // Not JSON or no valid result URL
    }

    throw new Error(`Endpoint returned no valid image buffer: ${endpoint}`);
}

async function enhanceImageBuffer(imageUrl) {
    const endpoints = [
        'https://api.siputzx.my.id/api/iloveimg/upscale?image={url}',
        'https://api.siputzx.my.id/api/ai/remini?url={url}'
    ];

    let lastErr;
    for (const tpl of endpoints) {
        try {
            return await fetchEnhancedBufferFromEndpoint(tpl, imageUrl);
        } catch (err) {
            lastErr = err;
            console.warn('[REMINI] Endpoint attempt failed:', err?.message || err);
        }
    }

    throw lastErr || new Error('All enhance endpoints failed');
}

async function reminiCommand(sock, chatId, message, args = []) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        const resolved = await resolveInputImageUrl(sock, message, args);

        if (resolved.error === 'invalid_url') {
            await sock.sendMessage(chatId, {
                text: formatReminiBanner([
                    '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐔𝐑𝐋',
                    '𝐔𝐬𝐚𝐠𝐞 : *.𝐫𝐞𝐦𝐢𝐧𝐢 <𝐡𝐭𝐭𝐩𝐬://𝐞𝐱𝐚𝐦𝐩𝐥𝐞.𝐜𝐨𝐦/𝐢𝐦𝐚𝐠𝐞.𝐣𝐩𝐠>*'
                ], '⚠️ 𝐄𝐍𝐇𝐀𝐍𝐂𝐄 𝐔𝐒𝐀𝐆𝐄')
            }, { quoted: message });
            return;
        }

        if (resolved.error === 'missing_input') {
            await sock.sendMessage(chatId, {
                text: formatReminiBanner([
                    '✨ 𝐈𝐦𝐚𝐠𝐞 𝐄𝐧𝐡𝐚𝐧𝐜𝐞𝐫',
                    '• *.𝐫𝐞𝐦𝐢𝐧𝐢 <𝐢𝐦𝐚𝐠𝐞_𝐮𝐫𝐥>*',
                    '• 𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐰𝐢𝐭𝐡 *.𝐫𝐞𝐦𝐢𝐧𝐢*',
                    '• 𝐒𝐞𝐧𝐝 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐰𝐢𝐭𝐡 *.𝐫𝐞𝐦𝐢𝐧𝐢*'
                ], '✨ 𝐈𝐌𝐀𝐆𝐄 𝐄𝐍𝐇𝐀𝐍𝐂𝐄𝐑')
            }, { quoted: message });
            return;
        }

        if (resolved.error) {
            throw new Error(`Could not prepare image (${resolved.error})`);
        }

        const enhancedBuf = await enhanceImageBuffer(resolved.url);

        await sock.sendMessage(chatId, {
            image: enhancedBuf,
            caption: formatReminiBanner([
                '✨ 𝐈𝐦𝐚𝐠𝐞 𝐄𝐧𝐡𝐚𝐧𝐜𝐞𝐝',
                `𝐏𝐫𝐨𝐜𝐞𝐬𝐬𝐞𝐝 𝐛𝐲 : ${botName}`
            ], '✨ 𝐄𝐍𝐇𝐀𝐍𝐂𝐄 𝐂𝐎𝐌𝐏𝐋𝐄𝐓𝐄')
        }, { quoted: message });
    } catch (error) {
        console.error('[REMINI] Error:', error?.message || error);

        const errorLines = ['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐄𝐧𝐡𝐚𝐧𝐜𝐞 𝐈𝐦𝐚𝐠𝐞'];
        if (error?.response?.status === 429) {
            errorLines.push('𝐑𝐚𝐭𝐞 𝐥𝐢𝐦𝐢𝐭 𝐞𝐱𝐜𝐞𝐞𝐝𝐞𝐝. 𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.');
        } else if (error?.code === 'ECONNABORTED') {
            errorLines.push('𝐑𝐞𝐪𝐮𝐞𝐬𝐭 𝐭𝐢𝐦𝐞𝐝 𝐨𝐮𝐭. 𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧.');
        } else {
            errorLines.push('𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐞𝐧𝐡𝐚𝐧𝐜𝐞 𝐭𝐡𝐢𝐬 𝐢𝐦𝐚𝐠𝐞 𝐫𝐢𝐠𝐡𝐭 𝐧𝐨𝐰.');
        }

        try {
            await sock.sendMessage(chatId, {
                text: formatReminiBanner(errorLines, '⚠️ 𝐄𝐍𝐇𝐀𝐍𝐂𝐄 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
        } catch (sendErr) {
            console.error('[REMINI] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { reminiCommand };
