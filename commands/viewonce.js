/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/viewonce.js  (patched)
 * Description : Recovers WhatsApp view-once media from live messages,
 *               persisted descriptors, memory cache and disk cache, and
 *               resends it in its native type (image / video / audio).
 * ============================================================================ */

const fs = require('fs');
const path = require('path');

// ---- Baileys loader (works for both CommonJS and ESM-only builds) ----------
let _baileys = null;
async function getBaileys() {
    if (_baileys) return _baileys;
    try {
        _baileys = require('@whiskeysockets/baileys');
    } catch (_) {
        _baileys = await import('@whiskeysockets/baileys');
    }
    return _baileys;
}

const CACHE_DIR = path.join(process.cwd(), 'data', 'viewonce_cache');
const META_INDEX_FILE = path.join(CACHE_DIR, 'message_index.json');
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

// Feature flag: WhatsApp does not currently deliver view-once media to linked
// devices, so the command shows a "coming soon" notice. Set to false to re-enable
// the full recovery logic below once it becomes possible.
const COMING_SOON = false;

const memoryCache = new Map();          // msgId -> { buffer, mime, caption, mediaType, chatId, savedAt }
const messageDescriptorMap = new Map(); // msgId -> { descriptor, chatId, savedAt }

const noopLogger = {
    level: 'silent',
    trace() {}, debug() {}, info() {}, warn() {}, error() {},
    child() { return noopLogger; }
};

function log(...args) {
    console.error('[VIEWONCE]', ...args);
}

function ensureCacheDir() {
    try {
        if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
    } catch (err) {
        log('cache dir error:', err?.message || err);
    }
}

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

// ---- Buffer-safe JSON (FIX: mediaKey etc. were corrupted on disk) ----------
// JSON.stringify turns Buffers into {type:'Buffer',data:[...]} and Uint8Arrays
// into {"0":..,"1":..}. After a restart the mediaKey was no longer a Buffer,
// so decryption failed. We store them as base64 and restore them on load.
function jsonReplacer(_k, v) {
    if (v && v.type === 'Buffer' && Array.isArray(v.data)) {
        return { __b64: Buffer.from(v.data).toString('base64') };
    }
    if (v instanceof Uint8Array) {
        return { __b64: Buffer.from(v).toString('base64') };
    }
    return v;
}

function jsonReviver(_k, v) {
    if (v && typeof v === 'object' && typeof v.__b64 === 'string') {
        return Buffer.from(v.__b64, 'base64');
    }
    return v;
}

function toBuf(v) {
    if (!v) return v;
    if (Buffer.isBuffer(v)) return v;
    if (v instanceof Uint8Array) return Buffer.from(v);
    if (typeof v === 'object' && v.type === 'Buffer' && Array.isArray(v.data)) return Buffer.from(v.data);
    if (typeof v === 'object') return Buffer.from(Object.values(v));
    if (typeof v === 'string') return Buffer.from(v, 'base64');
    return v;
}

function normalizeMediaObj(mediaObj) {
    const copy = { ...mediaObj };
    for (const k of ['mediaKey', 'fileSha256', 'fileEncSha256']) {
        if (copy[k]) copy[k] = toBuf(copy[k]);
    }
    return copy;
}

// ---- Message parsing -------------------------------------------------------
function unwrapContent(content) {
    let current = content;
    let viewOnce = false;

    for (let i = 0; i < 20 && current && typeof current === 'object'; i++) {
        if (current.ephemeralMessage?.message) { current = current.ephemeralMessage.message; continue; }
        if (current.viewOnceMessage?.message) { current = current.viewOnceMessage.message; viewOnce = true; continue; }
        if (current.viewOnceMessageV2?.message) { current = current.viewOnceMessageV2.message; viewOnce = true; continue; }
        if (current.viewOnceMessageV2Extension?.message) { current = current.viewOnceMessageV2Extension.message; viewOnce = true; continue; }
        if (current.editedMessage?.message) { current = current.editedMessage.message; continue; }
        if (current.documentWithCaptionMessage?.message) { current = current.documentWithCaptionMessage.message; continue; }
        break;
    }

    return { content: current, viewOnce };
}

function extractMediaDescriptor(rawContent) {
    const { content, viewOnce } = unwrapContent(rawContent);
    if (!content || typeof content !== 'object') return null;

    const candidates = [
        { key: 'imageMessage', type: 'image', fallbackMime: 'image/jpeg' },
        { key: 'videoMessage', type: 'video', fallbackMime: 'video/mp4' },
        { key: 'stickerMessage', type: 'sticker', fallbackMime: 'image/webp' },
        { key: 'documentMessage', type: 'document', fallbackMime: 'application/octet-stream' },
        { key: 'audioMessage', type: 'audio', fallbackMime: 'audio/ogg; codecs=opus' }
    ];

    for (const c of candidates) {
        const msgObj = content[c.key];
        if (msgObj && typeof msgObj === 'object') {
            return {
                mediaType: c.type,
                messageKey: c.key,
                mediaObj: msgObj,
                isViewOnce: viewOnce || Boolean(msgObj.viewOnce),
                caption: String(msgObj.caption || '').trim(),
                mimetype: String(msgObj.mimetype || c.fallbackMime)
            };
        }
    }
    return null;
}

function extractContextInfo(message) {
    const m = message?.message || {};
    const unwrapped = unwrapContent(m).content || m;
    return (
        unwrapped.extendedTextMessage?.contextInfo ||
        unwrapped.imageMessage?.contextInfo ||
        unwrapped.videoMessage?.contextInfo ||
        unwrapped.documentMessage?.contextInfo ||
        unwrapped.audioMessage?.contextInfo ||
        unwrapped.stickerMessage?.contextInfo ||
        m.extendedTextMessage?.contextInfo ||
        m.imageMessage?.contextInfo ||
        m.videoMessage?.contextInfo ||
        {}
    );
}

// ---- Descriptor persistence ------------------------------------------------
function persistDescriptor(msgId, chatId, descriptor) {
    if (!msgId || !descriptor?.mediaObj) return;

    messageDescriptorMap.set(msgId, { descriptor, chatId: chatId || '', savedAt: Date.now() });

    ensureCacheDir();
    try {
        let indexData = {};
        if (fs.existsSync(META_INDEX_FILE)) {
            try {
                indexData = JSON.parse(fs.readFileSync(META_INDEX_FILE, 'utf8'), jsonReviver) || {};
            } catch (_) {
                indexData = {}; // corrupted index, start fresh
            }
        }

        const now = Date.now();
        for (const [k, v] of Object.entries(indexData)) {
            if (!v || now - (v.savedAt || 0) > CACHE_TTL_MS) delete indexData[k];
        }

        indexData[msgId] = {
            chatId: chatId || '',
            mediaType: descriptor.mediaType,
            messageKey: descriptor.messageKey,
            caption: descriptor.caption || '',
            mimetype: descriptor.mimetype || 'image/jpeg',
            mediaObj: descriptor.mediaObj,
            savedAt: now
        };

        fs.writeFileSync(META_INDEX_FILE, JSON.stringify(indexData, jsonReplacer), 'utf8');
    } catch (err) {
        log('persistDescriptor failed:', err?.message || err);
    }
}

function lookupPersistedDescriptor(msgId) {
    if (!msgId) return null;

    const mem = messageDescriptorMap.get(msgId);
    if (mem && Date.now() - mem.savedAt <= CACHE_TTL_MS && mem.descriptor?.mediaObj) {
        return mem.descriptor;
    }

    try {
        if (!fs.existsSync(META_INDEX_FILE)) return null;
        const indexData = JSON.parse(fs.readFileSync(META_INDEX_FILE, 'utf8'), jsonReviver) || {};
        const entry = indexData[msgId];
        if (!entry || !entry.mediaObj) return null;
        if (Date.now() - (entry.savedAt || 0) > CACHE_TTL_MS) return null;

        const desc = {
            mediaType: entry.mediaType || 'image',
            messageKey: entry.messageKey || 'imageMessage',
            mediaObj: entry.mediaObj,
            isViewOnce: true,
            caption: entry.caption || '',
            mimetype: entry.mimetype || 'image/jpeg'
        };
        messageDescriptorMap.set(msgId, { descriptor: desc, chatId: entry.chatId || '', savedAt: entry.savedAt });
        return desc;
    } catch (err) {
        log('lookupPersistedDescriptor failed:', err?.message || err);
        return null;
    }
}

// ---- Binary cache ----------------------------------------------------------
function safeName(msgId) {
    return String(msgId).replace(/[^a-zA-Z0-9_-]/g, '_');
}

function writeCacheEntry(msgId, buffer, mime = 'image/jpeg', caption = '', mediaType = 'image') {
    if (!msgId || !Buffer.isBuffer(buffer) || buffer.length === 0) return;

    memoryCache.set(msgId, { buffer, mime, caption, mediaType, savedAt: Date.now() });

    ensureCacheDir();
    const base = safeName(msgId);
    try {
        fs.writeFileSync(path.join(CACHE_DIR, `${base}.bin`), buffer);
        fs.writeFileSync(
            path.join(CACHE_DIR, `${base}.json`),
            JSON.stringify({ mime, caption, mediaType, savedAt: Date.now() })
        );
    } catch (err) {
        log('writeCacheEntry failed:', err?.message || err);
    }
}

function readCacheEntry(msgId) {
    if (!msgId) return null;

    const mem = memoryCache.get(msgId);
    if (mem && Buffer.isBuffer(mem.buffer) && mem.buffer.length > 0) {
        if (Date.now() - mem.savedAt <= CACHE_TTL_MS) {
            return { buffer: mem.buffer, mime: mem.mime, caption: mem.caption || '', mediaType: mem.mediaType || 'image' };
        }
        memoryCache.delete(msgId);
    }

    const base = safeName(msgId);
    const filePath = path.join(CACHE_DIR, `${base}.bin`);
    const metaPath = path.join(CACHE_DIR, `${base}.json`);

    try {
        if (!fs.existsSync(filePath)) return null;
        const stat = fs.statSync(filePath);
        if (Date.now() - stat.mtimeMs > CACHE_TTL_MS) {
            try { fs.unlinkSync(filePath); } catch (_) {}
            try { fs.unlinkSync(metaPath); } catch (_) {}
            return null;
        }
        const buffer = fs.readFileSync(filePath);
        if (!buffer || buffer.length === 0) return null;

        let mime = 'image/jpeg';
        let caption = '';
        let mediaType = 'image';
        if (fs.existsSync(metaPath)) {
            try {
                const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
                if (parsed?.mime) mime = parsed.mime;
                if (parsed?.caption) caption = parsed.caption;
                if (parsed?.mediaType) mediaType = parsed.mediaType;
            } catch (_) {}
        }

        memoryCache.set(msgId, { buffer, mime, caption, mediaType, savedAt: Date.now() });
        return { buffer, mime, caption, mediaType };
    } catch (err) {
        log('readCacheEntry failed:', err?.message || err);
        return null;
    }
}

function notePlaceholder(msgId) {
    if (!msgId) return;
    if (!memoryCache.has(msgId)) {
        memoryCache.set(msgId, { buffer: null, mime: 'image/jpeg', caption: '', savedAt: Date.now(), placeholder: true });
    }
}

// ---- Download --------------------------------------------------------------
async function downloadMediaBuffer(descriptor, sock = null, fullMsg = null) {
    if (!descriptor?.mediaObj) return null;

    const { downloadContentFromMessage, downloadMediaMessage } = await getBaileys();

    // Attempt 1: direct decrypt/download using the CORRECT media type only.
    try {
        const stream = await downloadContentFromMessage(
            normalizeMediaObj(descriptor.mediaObj),
            descriptor.mediaType
        );
        const chunks = [];
        for await (const chunk of stream) {
            if (chunk) chunks.push(Buffer.from(chunk));
        }
        const full = Buffer.concat(chunks);
        if (full.length > 0) return full;
    } catch (err) {
        log(`downloadContentFromMessage(${descriptor.mediaType}) failed:`, err?.message || err);
    }

    // Attempt 2: full-message download, with re-upload request for expired media.
    if (fullMsg?.message && typeof downloadMediaMessage === 'function') {
        try {
            const downloaded = await downloadMediaMessage(
                fullMsg,
                'buffer',
                {},
                {
                    logger: noopLogger,
                    reuploadRequest: sock && typeof sock.updateMediaMessage === 'function'
                        ? sock.updateMediaMessage
                        : undefined
                }
            );
            if (Buffer.isBuffer(downloaded) && downloaded.length > 0) return downloaded;
        } catch (err) {
            log('downloadMediaMessage failed:', err?.message || err);
        }
    }

    return null;
}

// Call this from your main message handler for EVERY incoming message.
async function cacheViewOnce(rawMessage, sock = null) {
    if (COMING_SOON) return null;
    try {
        const msgId = rawMessage?.key?.id;
        if (!msgId) return null;

        const chatId = rawMessage?.key?.remoteJid || '';
        const descriptor = extractMediaDescriptor(rawMessage.message);
        if (!descriptor || !descriptor.isViewOnce) return null;

        log('view-once detected', msgId, descriptor.mediaType);
        persistDescriptor(msgId, chatId, descriptor);

        const buf = await downloadMediaBuffer(descriptor, sock, rawMessage);
        if (buf && buf.length > 0) {
            writeCacheEntry(msgId, buf, descriptor.mimetype, descriptor.caption, descriptor.mediaType);
            log('cached OK', msgId, buf.length, 'bytes');
            return { buffer: buf, descriptor };
        }
        log('download returned nothing for', msgId);
    } catch (err) {
        log('cacheViewOnce failed:', err?.message || err);
    }
    return null;
}

// ---- Resolve the media the user replied to ---------------------------------
async function resolveQuotedOrCachedMedia(sock, chatId, message) {
    const ctxInfo = extractContextInfo(message);
    const stanzaId = ctxInfo?.stanzaId || '';
    const quotedMsgObj = ctxInfo?.quotedMessage || null;

    if (!stanzaId && !quotedMsgObj) return null; // nothing was replied to

    // 1. Cached binary (best path: downloaded when the message arrived)
    if (stanzaId) {
        const cached = readCacheEntry(stanzaId);
        if (cached?.buffer?.length > 0) return cached;
    }

    // 2. Re-download from a persisted descriptor
    if (stanzaId) {
        const persistedDesc = lookupPersistedDescriptor(stanzaId);
        if (persistedDesc) {
            const buf = await downloadMediaBuffer(persistedDesc, sock);
            if (buf && buf.length > 0) {
                writeCacheEntry(stanzaId, buf, persistedDesc.mimetype, persistedDesc.caption, persistedDesc.mediaType);
                return {
                    buffer: buf,
                    mime: persistedDesc.mimetype,
                    caption: persistedDesc.caption || '',
                    mediaType: persistedDesc.mediaType
                };
            }
        }
    }

    // 3. Whatever the quoted message itself still carries
    //    (WhatsApp often strips the media key from quoted view-once messages)
    if (quotedMsgObj) {
        const desc = extractMediaDescriptor(quotedMsgObj);
        if (desc) {
            if (stanzaId) persistDescriptor(stanzaId, chatId, desc);
            const buf = await downloadMediaBuffer(desc, sock, {
                key: { remoteJid: chatId, id: stanzaId || 'quoted' },
                message: quotedMsgObj
            });
            if (buf && buf.length > 0) {
                if (stanzaId) writeCacheEntry(stanzaId, buf, desc.mimetype, desc.caption, desc.mediaType);
                return { buffer: buf, mime: desc.mimetype, caption: desc.caption, mediaType: desc.mediaType };
            }
        }
    }

    // NOTE: the old "grab the most recent cached media" fallback was removed.
    // It could return media from a different chat/person.
    return null;
}

// ---- Command ---------------------------------------------------------------
async function viewOnceCommand(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return;

    if (COMING_SOON) {
        try {
            await sock.sendMessage(chatId, {
                text: formatBanner([
                    '🚧 𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐔𝐧𝐥𝐨𝐜𝐤 — 𝐂𝐨𝐦𝐢𝐧𝐠 𝐒𝐨𝐨𝐧',
                    '𝐓𝐡𝐢𝐬 𝐟𝐞𝐚𝐭𝐮𝐫𝐞 𝐢𝐬 𝐜𝐮𝐫𝐫𝐞𝐧𝐭𝐥𝐲 𝐛𝐞𝐢𝐧𝐠 𝐰𝐨𝐫𝐤𝐞𝐝 𝐨𝐧.',
                    '𝐒𝐭𝐚𝐲 𝐭𝐮𝐧𝐞𝐝 𝐟𝐨𝐫 𝐮𝐩𝐝𝐚𝐭𝐞𝐬! ⏳'
                ])
            }, { quoted: message });
        } catch (err) {
            log('coming-soon notice failed:', err?.message || err);
        }
        return;
    }

    try {
        const resolved = await resolveQuotedOrCachedMedia(sock, chatId, message);
        if (!resolved || !Buffer.isBuffer(resolved.buffer) || resolved.buffer.length === 0) {
            await sock.sendMessage(chatId, {
                text: formatBanner([
                    '⚠️ 𝐍𝐨 𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐌𝐞𝐝𝐢𝐚 𝐅𝐨𝐮𝐧𝐝',
                    '𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐚𝐧𝐝 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧.'
                ])
            }, { quoted: message });
            return;
        }

        const mediaType = resolved.mediaType || (String(resolved.mime).startsWith('video') ? 'video' : 'image');
        const label = mediaType === 'video' ? 'Video' : mediaType === 'audio' ? 'Audio' : 'Image';
        const captionLines = [`🔓 𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐔𝐧𝐥𝐨𝐜𝐤𝐞𝐝 (${label})`];
        if (resolved.caption) captionLines.push(`𝐂𝐚𝐩𝐭𝐢𝐨𝐧 : ${resolved.caption}`);
        const caption = formatBanner(captionLines);

        if (mediaType === 'video') {
            await sock.sendMessage(chatId, { video: resolved.buffer, caption, mimetype: resolved.mime || 'video/mp4' }, { quoted: message });
        } else if (mediaType === 'audio') {
            await sock.sendMessage(chatId, { audio: resolved.buffer, mimetype: resolved.mime || 'audio/ogg; codecs=opus', ptt: true }, { quoted: message });
            await sock.sendMessage(chatId, { text: caption });
        } else {
            await sock.sendMessage(chatId, { image: resolved.buffer, caption }, { quoted: message });
        }
    } catch (err) {
        log('Error:', err?.stack || err?.message || err);
        try {
            await sock.sendMessage(chatId, {
                text: formatBanner([
                    '❌ 𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐄𝐫𝐫𝐨𝐫',
                    String(err?.message || 'Failed to unlock view-once media.').slice(0, 120)
                ])
            });
        } catch (_) {}
    }
}

module.exports = viewOnceCommand;
module.exports.cacheViewOnce = cacheViewOnce;
module.exports.notePlaceholder = notePlaceholder;
