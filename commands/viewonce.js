/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/viewonce.js
 * Description : Unlocks and resends quoted WhatsApp view-once images, videos,
 *               and voice notes with disk caching (6h TTL).
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

const CACHE_DIR = path.join(process.cwd(), 'data', 'viewonce_cache');
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_MEDIA_BYTES = 64 * 1024 * 1024;

function formatBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function unwrapContent(content) {
    let current = content;
    let viewOnce = false;

    for (let i = 0; i < 15 && current && typeof current === 'object'; i++) {
        if (current.ephemeralMessage?.message) {
            current = current.ephemeralMessage.message;
        } else if (current.viewOnceMessage?.message) {
            viewOnce = true;
            current = current.viewOnceMessage.message;
        } else if (current.viewOnceMessageV2?.message) {
            viewOnce = true;
            current = current.viewOnceMessageV2.message;
        } else if (current.viewOnceMessageV2Extension?.message) {
            viewOnce = true;
            current = current.viewOnceMessageV2Extension.message;
        } else if (current.viewOnceMessageV3?.message) {
            viewOnce = true;
            current = current.viewOnceMessageV3.message;
        } else if (current.deviceSentMessage?.message) {
            current = current.deviceSentMessage.message;
        } else if (current.documentWithCaptionMessage?.message) {
            current = current.documentWithCaptionMessage.message;
        } else {
            break;
        }
    }

    return { content: current || null, viewOnce };
}

function normalizeMediaKey(mediaKey) {
    if (!mediaKey) return null;
    if (Buffer.isBuffer(mediaKey)) return mediaKey;
    if (mediaKey instanceof Uint8Array) return Buffer.from(mediaKey);
    if (typeof mediaKey === 'string') {
        const buf = Buffer.from(mediaKey, 'base64');
        return buf.length ? buf : null;
    }
    if (typeof mediaKey === 'object') {
        if (Array.isArray(mediaKey.data)) return Buffer.from(mediaKey.data);
        const numericKeys = Object.keys(mediaKey)
            .filter((k) => /^\d+$/.test(k))
            .sort((a, b) => Number(a) - Number(b));
        if (numericKeys.length > 0) {
            return Buffer.from(numericKeys.map((k) => Number(mediaKey[k])));
        }
    }
    return null;
}

function sanitizeMediaMsg(rawMsg) {
    if (!rawMsg || typeof rawMsg !== 'object') return null;
    const normalizedKey = normalizeMediaKey(rawMsg.mediaKey);
    return {
        ...rawMsg,
        ...(normalizedKey ? { mediaKey: normalizedKey } : {})
    };
}

function getMedia(content) {
    if (!content || typeof content !== 'object') return null;
    if (content.imageMessage) return { type: 'image', msg: sanitizeMediaMsg(content.imageMessage) };
    if (content.videoMessage) return { type: 'video', msg: sanitizeMediaMsg(content.videoMessage) };
    if (content.audioMessage) return { type: 'audio', msg: sanitizeMediaMsg(content.audioMessage) };
    return null;
}

function isViewOnceMedia(media, wrapped) {
    if (!media?.msg) return false;
    return Boolean(
        wrapped ||
        media.msg.viewOnce ||
        media.msg.contextInfo?.isViewOnce ||
        media.msg.isViewOnce
    );
}

function getReplyContext(message) {
    const { content } = unwrapContent(message?.message);
    if (!content) return null;
    if (content.extendedTextMessage?.contextInfo?.quotedMessage) {
        return content.extendedTextMessage.contextInfo;
    }
    for (const value of Object.values(content)) {
        if (value && typeof value === 'object' && value.contextInfo?.quotedMessage) {
            return value.contextInfo;
        }
    }
    return null;
}

function safeId(id) {
    return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

function cachePaths(id) {
    const clean = safeId(id);
    if (!clean) return null;
    return {
        bin: path.join(CACHE_DIR, `${clean}.bin`),
        meta: path.join(CACHE_DIR, `${clean}.json`)
    };
}

function saveToDiskCache(id, item) {
    const p = cachePaths(id);
    if (!p || !item?.buffer?.length) return;
    if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(p.bin, item.buffer);
    fs.writeFileSync(
        p.meta,
        JSON.stringify({
            type: item.type,
            mimetype: item.mimetype || null,
            caption: item.caption || '',
            ptt: Boolean(item.ptt),
            savedAt: Date.now()
        })
    );
}

function loadCached(id) {
    try {
        const p = cachePaths(id);
        if (!p || !fs.existsSync(p.meta) || !fs.existsSync(p.bin)) return null;
        const meta = JSON.parse(fs.readFileSync(p.meta, 'utf8'));
        if (!meta.savedAt || Date.now() - meta.savedAt > CACHE_TTL_MS) return null;
        const buffer = fs.readFileSync(p.bin);
        if (!buffer || !buffer.length) return null;
        return { ...meta, buffer };
    } catch (_) {
        return null;
    }
}

async function streamToBuffer(stream) {
    const chunks = [];
    let total = 0;
    for await (const chunk of stream) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buf.length;
        if (total > MAX_MEDIA_BYTES) throw new Error('Media too large');
        chunks.push(buf);
    }
    const buffer = Buffer.concat(chunks);
    if (!buffer.length) throw new Error('Downloaded media stream was empty');
    return buffer;
}

async function downloadMedia(media) {
    const cleanMsg = sanitizeMediaMsg(media?.msg);
    if (!cleanMsg) throw new Error('Missing media message');
    const stream = await downloadContentFromMessage(cleanMsg, media.type);
    return streamToBuffer(stream);
}

async function cacheViewOnce(message) {
    try {
        const id = message?.key?.id;
        const root = message?.message;
        if (!id || !root) return false;

        const { content, viewOnce } = unwrapContent(root);
        const media = getMedia(content);
        const isVO = Boolean(
            viewOnce ||
            media?.msg?.viewOnce ||
            media?.msg?.contextInfo?.isViewOnce ||
            media?.msg?.isViewOnce
        );
        if (!media || !isVO) return false;

        const p = cachePaths(id);
        if (!p) return false;
        if (loadCached(id)) return true;

        const buffer = await downloadMedia(media);
        saveToDiskCache(id, {
            type: media.type,
            mimetype: media.msg.mimetype || null,
            caption: media.msg.caption || '',
            ptt: Boolean(media.msg.ptt),
            buffer
        });
        return true;
    } catch (_) {
        return false;
    }
}

async function sendUnlocked(sock, chatId, message, item) {
    const { type, buffer, mimetype, caption, ptt } = item;
    if (type === 'image') {
        await sock.sendMessage(
            chatId,
            {
                image: buffer,
                mimetype: mimetype || 'image/jpeg',
                caption: formatBanner([
                    '𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐈𝐦𝐚𝐠𝐞 𝐔𝐧𝐥𝐨𝐜𝐤𝐞𝐝',
                    ...(caption ? [`𝐂𝐚𝐩𝐭𝐢𝐨𝐧 : ${caption}`] : [])
                ])
            },
            { quoted: message }
        );
    } else if (type === 'video') {
        await sock.sendMessage(
            chatId,
            {
                video: buffer,
                mimetype: mimetype || 'video/mp4',
                caption: formatBanner([
                    '𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐕𝐢𝐝𝐞𝐨 𝐔𝐧𝐥𝐨𝐜𝐤𝐞𝐝',
                    ...(caption ? [`𝐂𝐚𝐩𝐭𝐢𝐨𝐧 : ${caption}`] : [])
                ])
            },
            { quoted: message }
        );
    } else if (type === 'audio') {
        await sock.sendMessage(
            chatId,
            {
                audio: buffer,
                mimetype: mimetype || 'audio/ogg; codecs=opus',
                ptt: Boolean(ptt)
            },
            { quoted: message }
        );
    }
}

async function viewonceCommand(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return;

    try {
        const ctx = getReplyContext(message);
        if (!ctx?.quotedMessage) {
            await sock.sendMessage(
                chatId,
                { text: formatBanner(['❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐢𝐦𝐚𝐠𝐞, 𝐯𝐢𝐝𝐞𝐨, 𝐨𝐫 𝐚𝐮𝐝𝐢𝐨.']) },
                { quoted: message }
            );
            return;
        }

        const targetId = ctx.stanzaId;
        const cached = targetId ? loadCached(targetId) : null;
        if (cached) {
            await sendUnlocked(sock, chatId, message, cached);
            return;
        }

        const { content, viewOnce } = unwrapContent(ctx.quotedMessage);
        const media = getMedia(content);
        if (!media || !isViewOnceMedia(media, viewOnce)) {
            await sock.sendMessage(
                chatId,
                { text: formatBanner(['❌ 𝐓𝐡𝐚𝐭 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐢𝐬 𝐧𝐨𝐭 𝐚 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐢𝐦𝐚𝐠𝐞, 𝐯𝐢𝐝𝐞𝐨, 𝐨𝐫 𝐚𝐮𝐝𝐢𝐨.']) },
                { quoted: message }
            );
            return;
        }

        const buffer = await downloadMedia(media);
        const item = {
            type: media.type,
            buffer,
            mimetype: media.msg.mimetype || null,
            caption: media.msg.caption || '',
            ptt: Boolean(media.msg.ptt)
        };
        if (targetId) saveToDiskCache(targetId, item);
        await sendUnlocked(sock, chatId, message, item);
    } catch (error) {
        console.error('[VIEWONCE] Error:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                { text: formatBanner(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐮𝐧𝐥𝐨𝐜𝐤 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐦𝐞𝐝𝐢𝐚.']) },
                { quoted: message }
            );
        } catch (_) {}
    }
}

module.exports = viewonceCommand;
module.exports.cacheViewOnce = cacheViewOnce;
