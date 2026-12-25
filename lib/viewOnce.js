/* ============================================================================
 * TRESFOR-XD | lib/viewOnce.js
 * View-once detection, unwrapping, and media download.
 *
 * Two things make .vv work (learned from Knightbot-MD's approach):
 *  1. Only real view-once media counts: a viewOnce wrapper, or a media
 *     message flagged viewOnce. Normal group photos/videos are NOT
 *     view-once and must never be cached or auto-forwarded.
 *  2. Download the media on arrival, while WhatsApp has just delivered
 *     it with its key. By the time someone replies .vv, the quoted copy
 *     usually has the key stripped and the original URL may be dead.
 *     (index.js also switches to an Android identity after pairing,
 *     because WhatsApp only delivers view-once media to those.)
 * ============================================================================ */

const NO_KEY_TEXT =
    '❌ WhatsApp did not deliver this view-once media to the bot, so it cannot be opened. ' +
    'Reply with *.vv* from the phone app (not WhatsApp Web), ideally before opening it. ' +
    'View-once sent before the bot last restarted cannot be recovered.';

const NEUTRAL_WRAPPERS = ['ephemeralMessage', 'deviceSentMessage', 'documentWithCaptionMessage'];
const VIEW_ONCE_WRAPPERS = ['viewOnceMessageV2Extension', 'viewOnceMessageV2', 'viewOnceMessage', 'viewOnce'];
const MEDIA_TYPES = ['imageMessage', 'videoMessage', 'audioMessage'];

/**
 * Unwrap a message and report whether it is genuinely view-once.
 * Returns { actualMsg, mtype, isViewOnce }; mtype is only set for
 * view-once media, so normal media is never mistaken for it.
 */
function unwrapViewOnce(msg) {
    if (!msg || typeof msg !== 'object') return { actualMsg: {}, mtype: null, isViewOnce: false };

    let container = msg;
    let sawViewOnceWrapper = false;
    for (let depth = 0; depth < 8; depth++) {
        const voKey = VIEW_ONCE_WRAPPERS.find((k) => container?.[k]?.message);
        if (voKey) {
            sawViewOnceWrapper = true;
            container = container[voKey].message;
            continue;
        }
        const neutralKey = NEUTRAL_WRAPPERS.find((k) => container?.[k]?.message);
        if (neutralKey) {
            container = container[neutralKey].message;
            continue;
        }
        break;
    }

    const foundType = MEDIA_TYPES.find((t) => container?.[t]) || null;
    const isViewOnce = Boolean(foundType && (sawViewOnceWrapper || container[foundType].viewOnce));
    return {
        actualMsg: container,
        mtype: isViewOnce ? foundType : null,
        isViewOnce
    };
}

function isViewOnceMessage(msg) {
    return unwrapViewOnce(msg).isViewOnce;
}

function hasMediaKey(media) {
    return Boolean(media?.mediaKey?.length && (media.url || media.directPath));
}

function logNoKey(cmd, message, ctx, mediaMsg) {
    const id = ctx?.stanzaId || message?.key?.id || 'unknown';
    const fields = Object.keys(mediaMsg || {})
        .filter((k) => mediaMsg[k] != null && !(Array.isArray(mediaMsg[k]) && !mediaMsg[k].length))
        .join(',');
    console.warn(`[viewOnce:${cmd}] no usable media key stanza=${id} fields=${fields}`);
}

async function downloadWithRetry(mediaMsg, mtype, tries = 3) {
    const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
    const kind = mtype.replace('Message', '');
    let lastErr;
    for (let attempt = 1; attempt <= tries; attempt++) {
        try {
            const stream = await downloadContentFromMessage(mediaMsg, kind);
            const chunks = [];
            for await (const chunk of stream) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            const buffer = Buffer.concat(chunks);
            if (buffer.length) return buffer;
            throw new Error('empty download');
        } catch (err) {
            lastErr = err;
            if (attempt < tries) {
                await new Promise((r) => setTimeout(r, 1500 * attempt));
            }
        }
    }
    throw lastErr;
}

function toMediaResult(buffer, mediaMsg, mtype) {
    return {
        buffer,
        mtype,
        caption: mediaMsg.caption || '',
        ptt: Boolean(mediaMsg.ptt),
        mimetype: mediaMsg.mimetype || '',
        seconds: mediaMsg.seconds
    };
}

// Arrival buffer cache: message id -> downloaded media. Capped small
// because buffers (especially videos) are big.
const mediaCache = new Map();
const inflight = new Map();
const MEDIA_CACHE_LIMIT = 50;

function cacheKeys(message) {
    const id = message?.key?.id;
    if (!id) return [];
    const chatId = message.key.remoteJid;
    return chatId ? [`${chatId}:${id}`, String(id)] : [String(id)];
}

/**
 * Call for every incoming message. If it is view-once with a media key,
 * download it now and keep the buffer for .vv / .vv2 / antivv.
 * Returns a promise for the media (or null); never throws.
 */
function cacheViewOnceMedia(message) {
    const keys = cacheKeys(message);
    if (!keys.length) return Promise.resolve(null);

    const existing = mediaCache.get(keys[0]) || inflight.get(keys[0]);
    if (existing) return Promise.resolve(existing);

    const { actualMsg, mtype, isViewOnce } = unwrapViewOnce(message?.message);
    const mediaMsg = mtype ? actualMsg[mtype] : null;
    if (!isViewOnce || !hasMediaKey(mediaMsg)) return Promise.resolve(null);

    const promise = downloadWithRetry(mediaMsg, mtype)
        .then((buffer) => {
            const result = toMediaResult(buffer, mediaMsg, mtype);
            for (const key of keys) mediaCache.set(key, result);
            while (mediaCache.size > MEDIA_CACHE_LIMIT * 2) {
                mediaCache.delete(mediaCache.keys().next().value);
            }
            return result;
        })
        .catch((err) => {
            console.warn('[viewOnce] arrival download failed:', err?.message || err);
            return null;
        })
        .finally(() => {
            for (const key of keys) inflight.delete(key);
        });

    for (const key of keys) inflight.set(key, promise);
    return promise;
}

function getCachedViewOnce(chatId, id) {
    if (!id) return null;
    return mediaCache.get(`${chatId}:${id}`) || mediaCache.get(String(id)) || null;
}

/**
 * Media for a quoted view-once: arrival cache first (waiting for an
 * in-flight arrival download), then the quoted copy if it still has a key.
 */
async function getViewOnceMedia(ctx, actualMsg, mtype) {
    const stanzaId = ctx?.stanzaId || ctx?.key?.id || ctx?.id;
    const chatId = ctx?.key?.remoteJid || ctx?.remoteJid || '';
    if (stanzaId) {
        const hit = getCachedViewOnce(chatId, stanzaId);
        if (hit) return hit;
        const pending = inflight.get(`${chatId}:${stanzaId}`) || inflight.get(String(stanzaId));
        if (pending) {
            const result = await pending;
            if (result) return result;
        }
    }

    if (!actualMsg || !mtype) return null;
    const mediaMsg = actualMsg[mtype];
    if (!hasMediaKey(mediaMsg)) return null;
    const buffer = await downloadWithRetry(mediaMsg, mtype);
    return toMediaResult(buffer, mediaMsg, mtype);
}

module.exports = {
    unwrapViewOnce,
    isViewOnceMessage,
    hasMediaKey,
    logNoKey,
    NO_KEY_TEXT,
    cacheViewOnceMedia,
    getCachedViewOnce,
    getViewOnceMedia
};
