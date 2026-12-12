/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/stickerpack.js
 * Description : Fetches all stickers from a Sticker.ly pack link or pack code
 *               via Emmy API (/api/stickerly-pack) and sends them to WhatsApp.
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');

const EMMY_STICKERLY_PACK_URL = 'https://apis.emmyhenztech.name.ng/api/stickerly-pack';
const API_TIMEOUT_MS = 25000;
const STICKER_TIMEOUT_MS = 20000;
const MAX_STICKERS_PER_SEND = 25;
const SEND_DELAY_MS = 650;

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatPackBanner(lines, headerTag = '🎨 𝐒𝐓𝐈𝐂𝐊𝐄𝐑.𝐋𝐘 𝐏𝐀𝐂𝐊') {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function extractPackInput(message, args) {
    if (Array.isArray(args) && args.length > 0) {
        const joined = args.join(' ').trim();
        if (joined) return joined;
    }
    if (typeof args === 'string' && args.trim()) {
        return args.trim();
    }

    const m = message?.message || {};
    const text =
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        '';

    const parts = String(text).trim().split(/\s+/).filter(Boolean);
    return parts.slice(1).join(' ').trim();
}

function collectStickerUrls(payload, depth = 0, out = []) {
    if (!payload || depth > 6) return out;

    if (typeof payload === 'string') {
        const clean = payload.trim();
        if (
            /^https?:\/\//i.test(clean) &&
            (/\.(webp|png|jpg|jpeg|gif)(\?|$)/i.test(clean) || clean.includes('stickerly'))
        ) {
            out.push(clean);
        }
        return out;
    }

    if (Array.isArray(payload)) {
        for (const item of payload) {
            collectStickerUrls(item, depth + 1, out);
        }
        return out;
    }

    if (typeof payload === 'object') {
        const stickerKeys = [
            'stickers',
            'items',
            'files',
            'webp',
            'url',
            'imageUrl',
            'image_url',
            'stickerUrl',
            'sticker_url',
            'preview'
        ];

        for (const key of stickerKeys) {
            if (payload[key] != null) {
                collectStickerUrls(payload[key], depth + 1, out);
            }
        }

        if (out.length === 0) {
            for (const val of Object.values(payload)) {
                if (val && typeof val === 'object') {
                    collectStickerUrls(val, depth + 1, out);
                }
            }
        }
    }

    return out;
}

async function fetchStickerPackData(packInput) {
    const res = await axios.get(EMMY_STICKERLY_PACK_URL, {
        params: { pack: packInput },
        timeout: API_TIMEOUT_MS,
        headers: {
            'User-Agent': 'TRESFOR-XD/1.0',
            'Accept': 'application/json, */*'
        }
    });

    const data = res?.data;
    if (!data || data.status === false || data.success === false) {
        throw new Error(data?.message || 'Sticker.ly pack lookup returned an unsuccessful status.');
    }

    const root = data.result ?? data.data ?? data;
    const rawUrls = collectStickerUrls(root);
    const uniqueUrls = Array.from(new Set(rawUrls));

    const packTitle =
        root?.name ||
        root?.title ||
        root?.packName ||
        root?.pack_name ||
        packInput;

    const authorName =
        root?.author?.name ||
        (typeof root?.author === 'string' ? root.author : '') ||
        'Unknown';

    return {
        packTitle,
        authorName,
        stickerUrls: uniqueUrls
    };
}

async function downloadStickerBuffer(stickerUrl) {
    const res = await axios.get(stickerUrl, {
        responseType: 'arraybuffer',
        timeout: STICKER_TIMEOUT_MS,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Accept': 'image/webp,image/*,*/*'
        }
    });

    const buf = Buffer.isBuffer(res?.data) ? res.data : Buffer.from(res?.data || []);
    if (!buf || buf.length < 128) {
        throw new Error('Downloaded sticker buffer is empty or too small.');
    }
    return buf;
}

async function stickerPackCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const packInput = extractPackInput(message, args);
        if (!packInput) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatPackBanner([
                        '⚠️ 𝐏𝐚𝐜𝐤 𝐋𝐢𝐧𝐤 𝐨𝐫 𝐂𝐨𝐝𝐞 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                        '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐬𝐭𝐢𝐜𝐤𝐞𝐫𝐩𝐚𝐜𝐤 8MZ5AY*',
                        '𝐎𝐫 : *.𝐬𝐭𝐢𝐜𝐤𝐞𝐫𝐩𝐚𝐜𝐤 𝐡𝐭𝐭𝐩𝐬://𝐬𝐭𝐢𝐜𝐤𝐞𝐫.𝐥𝐲/𝐬/8𝐌𝐙5𝐀𝐘*'
                    ], '⚠️ 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        await sock.sendMessage(
            chatId,
            {
                text: formatPackBanner([
                    '⏳ 𝐅𝐞𝐭𝐜𝐡𝐢𝐧𝐠 𝐒𝐭𝐢𝐜𝐤𝐞𝐫.𝐥𝐲 𝐏𝐚𝐜𝐤...',
                    `𝐏𝐚𝐜𝐤 : ${packInput}`
                ], '🎨 𝐒𝐓𝐈𝐂𝐊𝐄𝐑.𝐋𝐘 𝐏𝐀𝐂𝐊')
            },
            { quoted: message }
        );

        const packInfo = await fetchStickerPackData(packInput);
        if (!packInfo.stickerUrls.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatPackBanner([
                        '❌ 𝐍𝐨 𝐒𝐭𝐢𝐜𝐤𝐞𝐫𝐬 𝐅𝐨𝐮𝐧𝐝',
                        `𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐞𝐱𝐭𝐫𝐚𝐜𝐭 𝐬𝐭𝐢𝐜𝐤𝐞𝐫𝐬 𝐟𝐫𝐨𝐦 "${packInput}".`
                    ], '⚠️ 𝐒𝐓𝐈𝐂𝐊𝐄𝐑.𝐋𝐘 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
            return;
        }

        const toSend = packInfo.stickerUrls.slice(0, MAX_STICKERS_PER_SEND);

        await sock.sendMessage(
            chatId,
            {
                text: formatPackBanner([
                    `📦 𝐏𝐚𝐜𝐤 : ${packInfo.packTitle}`,
                    `👤 𝐀𝐮𝐭𝐡𝐨𝐫 : ${packInfo.authorName}`,
                    `🎭 𝐒𝐞𝐧𝐝𝐢𝐧𝐠 : ${toSend.length} / ${packInfo.stickerUrls.length} 𝐬𝐭𝐢𝐜𝐤𝐞𝐫𝐬`
                ], '🎨 𝐒𝐓𝐈𝐂𝐊𝐄𝐑.𝐋𝐘 𝐏𝐀𝐂𝐊')
            },
            { quoted: message }
        );

        let sentCount = 0;
        for (const url of toSend) {
            try {
                const stickerBuf = await downloadStickerBuffer(url);
                await sock.sendMessage(chatId, { sticker: stickerBuf });
                sentCount += 1;
                if (sentCount < toSend.length) {
                    await sleep(SEND_DELAY_MS);
                }
            } catch (itemErr) {
                console.warn('[STICKERPACK] Skipped sticker:', url, itemErr?.message || itemErr);
            }
        }

        if (sentCount === 0) {
            throw new Error('Failed to download any sticker media from pack.');
        }
    } catch (err) {
        console.error('[STICKERPACK] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            {
                text: formatPackBanner([
                    '❌ 𝐒𝐭𝐢𝐜𝐤𝐞𝐫 𝐏𝐚𝐜𝐤 𝐅𝐚𝐢𝐥𝐞𝐝',
                    err?.message || '𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐒𝐭𝐢𝐜𝐤𝐞𝐫.𝐥𝐲 𝐩𝐚𝐜𝐤.'
                ], '⚠️ 𝐒𝐓𝐈𝐂𝐊𝐄𝐑.𝐋𝐘 𝐄𝐑𝐑𝐎𝐑')
            },
            { quoted: message }
        );
    }
}

module.exports = stickerPackCommand;
