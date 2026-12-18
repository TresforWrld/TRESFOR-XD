/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/viewonce.js
 * Description : Caches view-once images, videos, and voice notes/audio as they
 *               arrive and unlocks/resends them when triggered with .vv.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

let cfg = {};
try {
    cfg = require('../config.js') || {};
} catch (_) {
    try {
        cfg = require('../settings') || {};
    } catch (_) {
        cfg = {};
    }
}

let formatCard = (title, lines = []) => `*${title}*\n${lines.join('\n')}`;
let formatError = (title, desc) => `*${title}*\n${desc}`;
try {
    const ui = require('../lib/uiFormat');
    if (typeof ui.formatCard === 'function') formatCard = ui.formatCard;
    if (typeof ui.formatError === 'function') formatError = ui.formatError;
} catch (_) {}

const CACHE_DIR = path.join(process.cwd(), 'temp', 'viewonce_cache');
if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

// Map<messageId, { buffer: Buffer, mediaType: 'image'|'video'|'audio', caption: string, ptt: boolean, mimetype: string, savedAt: number }>
const memoryCache = new Map();
const MAX_MEMORY_ITEMS = 150;
const TTL_MS = 24 * 60 * 60 * 1000;

function unwrapViewOnceContent(msgContent) {
    if (!msgContent || typeof msgContent !== 'object') return null;

    const inner =
        msgContent?.viewOnceMessage?.message ||
        msgContent?.viewOnceMessageV2?.message ||
        msgContent?.viewOnceMessageV2Extension?.message ||
        null;

    if (!inner || typeof inner !== 'object') return null;

    if (inner.imageMessage) {
        return {
            mediaType: 'image',
            mediaMsg: inner.imageMessage,
            caption: inner.imageMessage.caption || '',
            mimetype: inner.imageMessage.mimetype || 'image/jpeg',
            ptt: false
        };
    }

    if (inner.videoMessage) {
        return {
            mediaType: 'video',
            mediaMsg: inner.videoMessage,
            caption: inner.videoMessage.caption || '',
            mimetype: inner.videoMessage.mimetype || 'video/mp4',
            ptt: false
        };
    }

    if (inner.audioMessage) {
        return {
            mediaType: 'audio',
            mediaMsg: inner.audioMessage,
            caption: '',
            mimetype: inner.audioMessage.mimetype || 'audio/ogg; codecs=opus',
            ptt: Boolean(inner.audioMessage.ptt)
        };
    }

    return null;
}

function getQuotedMessageObject(message) {
    const ctx =
        message?.message?.extendedTextMessage?.contextInfo ||
        message?.message?.imageMessage?.contextInfo ||
        message?.message?.videoMessage?.contextInfo ||
        message?.message?.audioMessage?.contextInfo ||
        null;

    return {
        stanzaId: ctx?.stanzaId || null,
        quotedMessage: ctx?.quotedMessage || null
    };
}

async function downloadBufferFromMedia(mediaMsg, mediaType, sock) {
    const stream = await downloadContentFromMessage(mediaMsg, mediaType);
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    if (buffer.length > 0) return buffer;

    if (sock && typeof sock.downloadMediaMessage === 'function') {
        const fallbackBuf = await sock.downloadMediaMessage(
            { message: { [`${mediaType}Message`]: mediaMsg } },
            'buffer'
        );
        if (Buffer.isBuffer(fallbackBuf) && fallbackBuf.length > 0) {
            return fallbackBuf;
        }
    }

    return null;
}

function pruneOldCache() {
    const now = Date.now();
    for (const [key, item] of memoryCache.entries()) {
        if (now - item.savedAt > TTL_MS) {
            memoryCache.delete(key);
        }
    }
    while (memoryCache.size > MAX_MEMORY_ITEMS) {
        const oldestKey = memoryCache.keys().next().value;
        if (!oldestKey) break;
        memoryCache.delete(oldestKey);
    }
}

async function cacheViewOnce(message, sock = null) {
    const msgId = message?.key?.id;
    if (!msgId || !message?.message) return null;

    const extracted = unwrapViewOnceContent(message.message);
    if (!extracted) return null;

    if (memoryCache.has(msgId)) {
        return memoryCache.get(msgId);
    }

    const buffer = await downloadBufferFromMedia(extracted.mediaMsg, extracted.mediaType, sock);
    if (!buffer || !buffer.length) return null;

    const entry = {
        buffer,
        mediaType: extracted.mediaType,
        caption: extracted.caption,
        mimetype: extracted.mimetype,
        ptt: extracted.ptt,
        savedAt: Date.now()
    };

    memoryCache.set(msgId, entry);
    pruneOldCache();

    try {
        const safeId = String(msgId).replace(/[^a-zA-Z0-9_-]/g, '_');
        const filePath = path.join(CACHE_DIR, `${safeId}.json`);
        fs.writeFileSync(
            filePath,
            JSON.stringify({
                mediaType: entry.mediaType,
                caption: entry.caption,
                mimetype: entry.mimetype,
                ptt: entry.ptt,
                savedAt: entry.savedAt,
                base64: entry.buffer.toString('base64')
            })
        );
    } catch (_) {}

    return entry;
}

function readDiskCache(stanzaId) {
    if (!stanzaId) return null;
    try {
        const safeId = String(stanzaId).replace(/[^a-zA-Z0-9_-]/g, '_');
        const filePath = path.join(CACHE_DIR, `${safeId}.json`);
        if (!fs.existsSync(filePath)) return null;

        const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (!raw?.base64 || !raw?.mediaType) return null;

        const entry = {
            buffer: Buffer.from(raw.base64, 'base64'),
            mediaType: raw.mediaType,
            caption: raw.caption || '',
            mimetype: raw.mimetype,
            ptt: Boolean(raw.ptt),
            savedAt: raw.savedAt || Date.now()
        };
        memoryCache.set(stanzaId, entry);
        return entry;
    } catch (_) {
        return null;
    }
}

async function revealCachedMedia(sock, chatId, message, entry) {
    const mediaType = entry.mediaType;
    const buffer = entry.buffer;
    const caption = entry.caption;
    const mimetype = entry.mimetype;

    const botLabel = cfg.botName || 'TRESFOR-XD';

    if (mediaType === 'image') {
        await sock.sendMessage(
            chatId,
            {
                image: buffer,
                mimetype: mimetype || 'image/jpeg',
                caption: caption ? `${caption}\n\n_Unlocked by ${botLabel}_` : `_Unlocked by ${botLabel}_`
            },
            { quoted: message }
        );
    } else if (mediaType === 'video') {
        await sock.sendMessage(
            chatId,
            {
                video: buffer,
                mimetype: mimetype || 'video/mp4',
                caption: caption ? `${caption}\n\n_Unlocked by ${botLabel}_` : `_Unlocked by ${botLabel}_`
            },
            { quoted: message }
        );
    } else if (mediaType === 'audio') {
        await sock.sendMessage(
            chatId,
            {
                audio: buffer,
                mimetype: mimetype || 'audio/ogg; codecs=opus',
                ptt: entry.ptt
            },
            { quoted: message }
        );
    }
}

async function viewOnceCommand(sock, chatId, message) {
    const { stanzaId, quotedMessage } = getQuotedMessageObject(message);

    if (!quotedMessage && !stanzaId) {
        return await sock.sendMessage(
            chatId,
            {
                text: formatError(
                    'REPLY REQUIRED',
                    'Reply to a *View Once* photo, video, or voice note with *.vv* to unlock it.'
                )
            },
            { quoted: message }
        );
    }

    let entry = stanzaId ? (memoryCache.get(stanzaId) || readDiskCache(stanzaId)) : null;

    if (!entry && quotedMessage) {
        const extracted = unwrapViewOnceContent(quotedMessage);
        if (extracted) {
            const buffer = await downloadBufferFromMedia(extracted.mediaMsg, extracted.mediaType, sock);
            if (buffer && buffer.length) {
                entry = {
                    buffer,
                    mediaType: extracted.mediaType,
                    caption: extracted.caption,
                    mimetype: extracted.mimetype,
                    ptt: extracted.ptt,
                    savedAt: Date.now()
                };
            }
        }
    }

    if (!entry || !entry.buffer?.length) {
        return await sock.sendMessage(
            chatId,
            {
                text: formatError(
                    'NOT CACHED',
                    'Could not retrieve that View Once media. It may have expired or arrived before the bot cached it.'
                )
            },
            { quoted: message }
        );
    }

    await revealCachedMedia(sock, chatId, message, entry);
}

viewOnceCommand.cacheViewOnce = cacheViewOnce;
module.exports = viewOnceCommand;
module.exports.cacheViewOnce = cacheViewOnce;
