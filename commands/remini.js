/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/remini.js
 * Description : Enhances images from URLs, replied images, or image captions
 *               with multi-endpoint fallback and TRESFOR-XD banner formatting.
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
        'Accept': 'application/json, text/plain, */*'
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

function isValidUrl(string) {
    try {
        const parsed = new URL(String(string || '').trim());
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch (_) {
        return false;
    }
}

function isHtmlOrJsonError(buf) {
    if (!Buffer.isBuffer(buf) || buf.length === 0) return true;
    const head = buf.slice(0, 64).toString('utf8').trimStart().toLowerCase();
    return head.startsWith('<!doctype') || head.startsWith('<html');
}

function extractImageUrlFromPayload(payload) {
    if (!payload || typeof payload !== 'object') return '';
    const d = payload.data && typeof payload.data === 'object' ? payload.data : {};
    const r = payload.result && typeof payload.result === 'object' ? payload.result : {};

    const candidate =
        r.image_url ||
        r.url ||
        r.image ||
        d.image_url ||
        d.url ||
        d.image ||
        payload.image_url ||
        payload.url ||
        payload.image ||
        (typeof payload.result === 'string' ? payload.result : '') ||
        (typeof payload.data === 'string' ? payload.data : '');

    return typeof candidate === 'string' && isValidUrl(candidate.trim())
        ? candidate.trim()
        : '';
}

async function downloadStreamToBuffer(stream) {
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

// --- Extract Image URL from Quoted Image, Current Image, or Args ---
async function getQuotedOrOwnImageUrl(sock, message) {
    const quoted = message?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (quoted?.imageMessage) {
        const stream = await downloadContentFromMessage(quoted.imageMessage, 'image');
        const buffer = await downloadStreamToBuffer(stream);
        if (!buffer.length) return null;
        return await uploadImage(buffer);
    }

    if (message?.message?.imageMessage) {
        const stream = await downloadContentFromMessage(message.message.imageMessage, 'image');
        const buffer = await downloadStreamToBuffer(stream);
        if (!buffer.length) return null;
        return await uploadImage(buffer);
    }

    return null;
}

async function downloadBinaryImage(imageUrl) {
    const res = await axios.get(imageUrl, {
        responseType: 'arraybuffer',
        timeout: 45000,
        maxRedirects: 5,
        headers: {
            'User-Agent': AXIOS_DEFAULTS.headers['User-Agent'],
            'Accept': 'image/*,*/*;q=0.8'
        }
    });

    const buf = Buffer.isBuffer(res?.data) ? res.data : Buffer.from(res?.data || '');
    if (res.status !== 200 || buf.length < 256 || isHtmlOrJsonError(buf)) {
        throw new Error('Failed to download valid enhanced image bytes');
    }
    return buf;
}

async function callEnhanceProvider(endpointBuilder, targetUrl) {
    const apiUrl = endpointBuilder(targetUrl);
    const res = await axios.get(apiUrl, {
        ...AXIOS_DEFAULTS,
        responseType: 'arraybuffer'
    });

    const rawBuf = Buffer.isBuffer(res?.data) ? res.data : Buffer.from(res?.data || '');
    if (!rawBuf.length) {
        throw new Error('Empty response from enhance provider');
    }

    // Case 1: Provider returned raw image bytes directly
    const trimmedStart = rawBuf.slice(0, 16).toString('utf8').trimStart();
    if (!trimmedStart.startsWith('{') && !trimmedStart.startsWith('[') && !isHtmlOrJsonError(rawBuf) && rawBuf.length > 512) {
        return rawBuf;
    }

    // Case 2: Provider returned JSON containing an image URL
    let parsed = null;
    try {
        parsed = JSON.parse(rawBuf.toString('utf8'));
    } catch (_) {
        throw new Error('API returned invalid response');
    }

    if (parsed && (parsed.success === false || parsed.status === false)) {
        throw new Error(parsed.message || parsed.error || parsed.result?.message || 'Failed to enhance image');
    }

    const outUrl = extractImageUrlFromPayload(parsed);
    if (!outUrl) {
        throw new Error(parsed?.message || parsed?.result?.message || 'API returned invalid response');
    }

    return await downloadBinaryImage(outUrl);
}

async function enhanceWithFallback(imageUrl) {
    const providers = [
        (u) => `https://api.princetechn.com/api/tools/remini?apikey=prince_tech_api_azfsbshfb&url=${encodeURIComponent(u)}`,
        (u) => `https://api.siputzx.my.id/api/iloveimg/upscale?image=${encodeURIComponent(u)}`,
        (u) => `https://api.siputzx.my.id/api/ai/remini?url=${encodeURIComponent(u)}`
    ];

    let lastError = null;
    for (const provider of providers) {
        try {
            return await callEnhanceProvider(provider, imageUrl);
        } catch (err) {
            lastError = err;
            console.warn('[REMINI] Provider attempt failed:', err?.message || err);
        }
    }

    throw lastError || new Error('All enhance providers failed');
}

// --- Main Remini Command ---
async function reminiCommand(sock, chatId, message, args = []) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        let imageUrl = null;
        const safeArgs = Array.isArray(args) ? args : [];

        if (safeArgs.length > 0) {
            const url = safeArgs.join(' ').trim();
            if (isValidUrl(url)) {
                imageUrl = url;
            } else {
                await sock.sendMessage(chatId, {
                    text: formatReminiBanner([
                        '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐔𝐑𝐋',
                        '𝐔𝐬𝐚𝐠𝐞 : *.𝐫𝐞𝐦𝐢𝐧𝐢 <𝐡𝐭𝐭𝐩𝐬://𝐞𝐱𝐚𝐦𝐩𝐥𝐞.𝐜𝐨𝐦/𝐢𝐦𝐚𝐠𝐞.𝐣𝐩𝐠>*'
                    ], '⚠️ 𝐄𝐍𝐇𝐀𝐍𝐂𝐄 𝐔𝐒𝐀𝐆𝐄')
                }, { quoted: message });
                return;
            }
        } else {
            imageUrl = await getQuotedOrOwnImageUrl(sock, message);

            if (!imageUrl) {
                await sock.sendMessage(chatId, {
                    text: formatReminiBanner([
                        '📸 𝐑𝐞𝐦𝐢𝐧𝐢 𝐀𝐈 𝐄𝐧𝐡𝐚𝐧𝐜𝐞𝐦𝐞𝐧𝐭',
                        '• *.𝐫𝐞𝐦𝐢𝐧𝐢 <𝐢𝐦𝐚𝐠𝐞_𝐮𝐫𝐥>*',
                        '• 𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐰𝐢𝐭𝐡 *.𝐫𝐞𝐦𝐢𝐧𝐢*',
                        '• 𝐒𝐞𝐧𝐝 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐰𝐢𝐭𝐡 *.𝐫𝐞𝐦𝐢𝐧𝐢*'
                    ], '✨ 𝐈𝐌𝐀𝐆𝐄 𝐄𝐍𝐇𝐀𝐍𝐂𝐄𝐑')
                }, { quoted: message });
                return;
            }
        }

        let enhancedBuffer = null;
        try {
            enhancedBuffer = await enhanceWithFallback(imageUrl);
        } catch (firstErr) {
            // If a direct URL failed (e.g. host hotlink/timeout), try downloading & re-uploading once
            if (safeArgs.length > 0) {
                try {
                    const sourceBuf = await downloadBinaryImage(imageUrl);
                    const reuploadedUrl = await uploadImage(sourceBuf);
                    if (reuploadedUrl && reuploadedUrl !== imageUrl) {
                        enhancedBuffer = await enhanceWithFallback(reuploadedUrl);
                    } else {
                        throw firstErr;
                    }
                } catch (_) {
                    throw firstErr;
                }
            } else {
                throw firstErr;
            }
        }

        await sock.sendMessage(chatId, {
            image: enhancedBuffer,
            caption: formatReminiBanner([
                '✨ 𝐈𝐦𝐚𝐠𝐞 𝐄𝐧𝐡𝐚𝐧𝐜𝐞𝐝',
                `𝐄𝐧𝐡𝐚𝐧𝐜𝐞𝐝 𝐛𝐲 : ${botName}`
            ], '✨ 𝐄𝐍𝐇𝐀𝐍𝐂𝐄 𝐂𝐎𝐌𝐏𝐋𝐄𝐓𝐄')
        }, { quoted: message });
    } catch (error) {
        console.error('[REMINI] Error:', error?.message || error);

        const errorLines = ['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐄𝐧𝐡𝐚𝐧𝐜𝐞 𝐈𝐦𝐚𝐠𝐞'];
        if (error?.response?.status === 429) {
            errorLines.push('𝐑𝐚𝐭𝐞 𝐥𝐢𝐦𝐢𝐭 𝐞𝐱𝐜𝐞𝐞𝐝𝐞𝐝. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.');
        } else if (error?.response?.status === 400) {
            errorLines.push('𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐢𝐦𝐚𝐠𝐞 𝐔𝐑𝐋 𝐨𝐫 𝐟𝐨𝐫𝐦𝐚𝐭.');
        } else if (error?.response?.status === 500) {
            errorLines.push('𝐒𝐞𝐫𝐯𝐞𝐫 𝐞𝐫𝐫𝐨𝐫. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.');
        } else if (error?.code === 'ECONNABORTED') {
            errorLines.push('𝐑𝐞𝐪𝐮𝐞𝐬𝐭 𝐭𝐢𝐦𝐞𝐝 𝐨𝐮𝐭. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧.');
        } else if (error?.message && (error.message.includes('ENOTFOUND') || error.message.includes('ECONNREFUSED'))) {
            errorLines.push('𝐍𝐞𝐭𝐰𝐨𝐫𝐤 𝐞𝐫𝐫𝐨𝐫. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐜𝐡𝐞𝐜𝐤 𝐲𝐨𝐮𝐫 𝐜𝐨𝐧𝐧𝐞𝐜𝐭𝐢𝐨𝐧.');
        } else if (error?.message && error.message.includes('Error processing image')) {
            errorLines.push('𝐈𝐦𝐚𝐠𝐞 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐟𝐚𝐢𝐥𝐞𝐝. 𝐓𝐫𝐲 𝐚 𝐝𝐢𝐟𝐟𝐞𝐫𝐞𝐧𝐭 𝐢𝐦𝐚𝐠𝐞.');
        } else {
            errorLines.push('𝐏𝐫𝐨𝐯𝐢𝐝𝐞𝐫 𝐜𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐩𝐫𝐨𝐜𝐞𝐬𝐬 𝐭𝐡𝐢𝐬 𝐢𝐦𝐚𝐠𝐞.');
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
