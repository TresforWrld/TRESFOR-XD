/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/viewonce.js
 * Description : Unlocks and resends quoted WhatsApp view-once images, videos
 *               and voice notes.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { formatCard, formatError } = require('../lib/uiFormat');

const CACHE_DIR = path.join(process.cwd(), 'data', 'viewonce_cache');
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_MEDIA_BYTES = 64 * 1024 * 1024;
const SWEEP_EVERY_MS = 15 * 60 * 1000;

/* ------------------------- Message unwrapping ---------------------------- */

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
        } else if (current.editedMessage?.message) {
            current = current.editedMessage.message;
        } else if (current.associatedChildMessage?.message) {
            current = current.associatedChildMessage.message;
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
        if (Array.isArray(mediaKey.data)) {
            return Buffer.from(mediaKey.data);
        }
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
    if (content.imageMessage) {
        return { type: 'image', msg: sanitizeMediaMsg(content.imageMessage) };
    }
    if (content.videoMessage) {
        return { type: 'video', msg: sanitizeMediaMsg(content.videoMessage) };
    }
    if (content.audioMessage) {
        return { type: 'audio', msg: sanitizeMediaMsg(content.audioMessage) };
    }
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

function normalizeJid(jid) {
    return String(jid || '').replace(/:\d+@/, '@').trim();
}

/* ------------------------------ Disk cache ------------------------------- */

function ensureCacheDir() {
    if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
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
    ensureCacheDir();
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
        const buffer = fs.readFileSync(p.bin);
        if (!buffer || !buffer.length) return null;
        return { ...meta, buffer };
    } catch (_) {
        return null;
    }
}

function sweepCache() {
    try {
        if (!fs.existsSync(CACHE_DIR)) return;
        const now = Date.now();
        for (const file of fs.readdirSync(CACHE_DIR)) {
            const full = path.join(CACHE_DIR, file);
            try {
                if (now - fs.statSync(full).mtimeMs > CACHE_TTL_MS) fs.unlinkSync(full);
            } catch (_) {}
        }
    } catch (_) {}
}

const sweeper = setInterval(sweepCache, SWEEP_EVERY_MS);
if (typeof sweeper.unref === 'function') sweeper.unref();
sweepCache();

/* ------------------------------- Downloading ----------------------------- */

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

function canDownload(msg) {
    const key = normalizeMediaKey(msg?.mediaKey);
    return Boolean(
        msg &&
        key &&
        key.length > 0 &&
        ((typeof msg.url === 'string' && msg.url.trim().length > 0) ||
         (typeof msg.directPath === 'string' && msg.directPath.trim().length > 0))
    );
}

async function downloadMedia(media) {
    if (!canDownload(media?.msg)) {
        throw new Error('No valid media URL, directPath, or mediaKey present in message');
    }
    const cleanMsg = sanitizeMediaMsg(media.msg);
    const stream = await downloadContentFromMessage(cleanMsg, media.type);
    return streamToBuffer(stream);
}

/* ------------------------------ Caching hook ----------------------------- */

const inFlight = new Map();
const placeholderIds = new Set();

function notePlaceholder(id) {
    if (!id) return;
    placeholderIds.add(id);
    if (placeholderIds.size > 500) placeholderIds.delete(placeholderIds.values().next().value);
}

async function cacheViewOnce(message) {
    try {
        const id = message?.key?.id;
        const root = message?.message;
        if (!id || !root) return false;

        const { content, viewOnce } = unwrapContent(root);
        const media = getMedia(content);
        if (!media || !isViewOnceMedia(media, viewOnce)) return false;

        if (!canDownload(media.msg)) {
            return false;
        }

        const p = cachePaths(id);
        if (!p) return false;
        if (fs.existsSync(p.meta) && fs.existsSync(p.bin)) return true;

        if (inFlight.has(id)) {
            return await inFlight.get(id);
        }

        const task = (async () => {
            try {
                const buffer = await downloadMedia(media);
                const payload = {
                    type: media.type,
                    mimetype: media.msg.mimetype || null,
                    caption: media.msg.caption || '',
                    ptt: Boolean(media.msg.ptt),
                    buffer
                };
                saveToDiskCache(id, payload);
                console.log(`[VV] Cached view-once ${id} (${media.type}, ${buffer.length} bytes)`);
                return true;
            } catch (dlErr) {
                console.warn(`[VV] Failed to cache view-once ${id}:`, dlErr?.message || dlErr);
                return false;
            } finally {
                inFlight.delete(id);
            }
        })();

        inFlight.set(id, task);
        return await task;
    } catch (err) {
        console.warn('[VV] cacheViewOnce error:', err?.message || err);
        return false;
    }
}

/* ---------------------- Fallback: the bot's message store ---------------------- */

function findStoredMessageById(store, chatId, stanzaId) {
    if (!store || !stanzaId) return null;

    const candidateJids = [chatId, normalizeJid(chatId)].filter(Boolean);
    if (typeof store.loadMessage === 'function') {
        for (const jid of candidateJids) {
            try {
                const res = store.loadMessage(jid, stanzaId);
                if (res?.message) return res;
            } catch (_) {}
        }
    }

    const bucket = store.messages;
    if (bucket && typeof bucket === 'object') {
        const entries = bucket instanceof Map ? Array.from(bucket.entries()) : Object.entries(bucket);
        for (const [, chatMsgs] of entries) {
            if (!chatMsgs) continue;
            const list = chatMsgs instanceof Map
                ? Array.from(chatMsgs.values())
                : (Array.isArray(chatMsgs) ? chatMsgs : Object.values(chatMsgs));
            for (const item of list) {
                if (item?.key?.id === stanzaId && item?.message) {
                    return item;
                }
            }
        }
    }

    return null;
}

async function loadFromStore(chatId, stanzaId) {
    try {
        if (!stanzaId) return null;
        const store = require('../lib/lightweight_store');
        const stored = await findStoredMessageById(store, chatId, stanzaId);
        if (!stored?.message) return null;

        const { content } = unwrapContent(stored.message);
        const media = getMedia(content);
        if (!media || !canDownload(media.msg)) return null;

        const buffer = await downloadMedia(media);
        const item = {
            type: media.type,
            buffer,
            mimetype: media.msg.mimetype,
            caption: media.msg.caption,
            ptt: media.msg.ptt
        };
        saveToDiskCache(stanzaId, item);
        return item;
    } catch (err) {
        console.warn(`[VV] Store fallback failed for ${stanzaId}:`, err?.message || err);
        return null;
    }
}

/* -------------------------------- Sending -------------------------------- */

async function sendUnlocked(sock, chatId, message, item) {
    const { type, buffer, mimetype, caption, ptt } = item;

    if (type === 'image') {
        await sock.sendMessage(
            chatId,
            {
                image: buffer,
                mimetype: mimetype || 'image/jpeg',
                caption: formatCard('View-Once Image Unlocked', [
                    ...(caption ? [`Caption : ${caption}`] : ['Status : Unlocked'])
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
                caption: formatCard('View-Once Video Unlocked', [
                    ...(caption ? [`Caption : ${caption}`] : ['Status : Unlocked'])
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

/* -------------------------------- Command -------------------------------- */

async function viewonceCommand(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return;

    const sendErr = (title, msg) =>
        sock.sendMessage(chatId, { text: formatError(title, msg) }, { quoted: message });

    try {
        const ctx = getReplyContext(message);
        if (!ctx?.quotedMessage) {
            await sendErr('View-Once', 'Reply to a view-once image, video, or audio message with .vv.');
            return;
        }

        const targetId = ctx.stanzaId;
        console.log(`[VV] Command invoked. targetId=${targetId || 'none'} chatId=${chatId}`);

        // 1. Disk cache
        const cached = targetId ? loadCached(targetId) : null;
        if (cached) {
            await sendUnlocked(sock, chatId, message, cached);
            return;
        }

        // 2. Message store fallback (checks chat JID + any stored chat with stanzaId)
        if (targetId) {
            const fromStore = await loadFromStore(chatId, targetId);
            if (fromStore) {
                await sendUnlocked(sock, chatId, message, fromStore);
                return;
            }
        }

        // 3. Quoted message fallback (only attempt if url/directPath and mediaKey exist)
        const { content, viewOnce } = unwrapContent(ctx.quotedMessage);
        const media = getMedia(content);
        if (media && canDownload(media.msg)) {
            const buffer = await downloadMedia(media);
            const item = {
                type: media.type,
                buffer,
                mimetype: media.msg.mimetype,
                caption: media.msg.caption,
                ptt: media.msg.ptt
            };
            if (targetId) saveToDiskCache(targetId, item);
            await sendUnlocked(sock, chatId, message, item);
            return;
        }

        if (!media || !isViewOnceMedia(media, viewOnce)) {
            await sendErr('View-Once', 'That message is not a view-once image, video, or audio.');
            return;
        }

        await sendErr(
            'View-Once Unavailable',
            'WhatsApp did not include downloadable media URLs or keys for this message, and it was not cached when sent.'
        );
    } catch (err) {
        console.error('[VV] Unexpected command error:', err?.stack || err?.message || err);
        try {
            await sendErr('View-Once Error', err?.message || 'Failed to unlock view-once media.');
        } catch (_) {}
    }
}

module.exports = viewonceCommand;
module.exports.cacheViewOnce = cacheViewOnce;
module.exports.notePlaceholder = notePlaceholder;
