/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/viewonce.js
 * Description : Unlocks and resends quoted WhatsApp view-once images, videos
 *               and voice notes.
 *
 * WHY THE OLD VERSION FAILED
 *   When someone replies to a view-once message, WhatsApp no longer copies the
 *   media key into the quoted message, so the quote can't be downloaded. The
 *   only reliable way is to grab the media the moment the view-once message
 *   ARRIVES. This file therefore exports `cacheViewOnce(message)`; call it for
 *   every incoming message (see the hook at the bottom of this file). The
 *   command then looks the media up by the quoted message id.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

// Kept in data/ (not tmp/) because many bots auto-clean tmp/ and would wipe saved media
const CACHE_DIR = path.join(process.cwd(), 'data', 'viewonce_cache');
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;      // keep unlocked media for 6 hours
const MAX_MEDIA_BYTES = 64 * 1024 * 1024;     // skip anything bigger than 64 MB
const SWEEP_EVERY_MS = 15 * 60 * 1000;

/* -------------------------------- Banner --------------------------------- */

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

/* ------------------------- Message unwrapping ---------------------------- */

// Peels every wrapper WhatsApp/Baileys may put around the real content.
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
        // Handles serialized objects like { '0': 12, '1': 34, ... } or { data: [...] }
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

// Finds the reply's contextInfo (the part that points at the quoted message).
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
    const cleanMsg = sanitizeMediaMsg(media.msg);
    const stream = await downloadContentFromMessage(cleanMsg, media.type);
    return streamToBuffer(stream);
}

/**
 * Call this for EVERY incoming message. If it is a view-once image/video/voice
 * note, the media is downloaded right away and stored so `.viewonce` can send
 * it later. Safe to call without awaiting; it never throws.
 */
let hookLogged = false;
const DEBUG_LOG_ALL_MEDIA = false;

// Prevents the same message being downloaded twice when two hooks see it at once
const inFlight = new Set();

// Ids of messages WhatsApp delivered to this bot as empty placeholders (no media at all)
const placeholderIds = new Set();
function notePlaceholder(id) {
    if (!id) return;
    placeholderIds.add(id);
    if (placeholderIds.size > 500) placeholderIds.delete(placeholderIds.values().next().value);
}

async function cacheViewOnce(message) {
    try {
        if (!hookLogged) {
            hookLogged = true;
            console.log('[VIEWONCE] Hook active: watching incoming messages for view-once media');
        }

        const id = message?.key?.id;
        const root = message?.message;
        if (!id || !root) return false;

        const { content, viewOnce } = unwrapContent(root);
        const media = getMedia(content);
        if (DEBUG_LOG_ALL_MEDIA && media) {
            console.log(
                `[VIEWONCE] Incoming ${media.type} ${id}: viewOnceFlag=${Boolean(media.msg.viewOnce)} wrapped=${viewOnce} hasKey=${Boolean(normalizeMediaKey(media.msg.mediaKey))} hasUrl=${Boolean(media.msg.url)} hasPath=${Boolean(media.msg.directPath)} top=${Object.keys(root).join(',')}`
            );
        }

        if (!media || !isViewOnceMedia(media, viewOnce)) {
            if (/viewonce/i.test(JSON.stringify(Object.keys(root)))) {
                console.log(
                    `[VIEWONCE] Unrecognised view-once layout in ${id}: top=${Object.keys(root).join(',')} inner=${Object.keys(content || {}).join(',')}`
                );
            }
            return false;
        }

        if (!canDownload(media.msg)) {
            console.log(
                `[VIEWONCE] Saw view-once ${media.type} ${id} but it lacks valid mediaKey/url/directPath, cannot save it`
            );
            return false;
        }

        const p = cachePaths(id);
        if (!p) return false;
        ensureCacheDir();
        if (fs.existsSync(p.meta) && fs.existsSync(p.bin)) return true; // already saved
        if (inFlight.has(id)) return true; // another hook is already saving it
        inFlight.add(id);

        let buffer;
        try {
            buffer = await downloadMedia(media);
        } finally {
            inFlight.delete(id);
        }

        fs.writeFileSync(p.bin, buffer);
        fs.writeFileSync(
            p.meta,
            JSON.stringify({
                type: media.type,
                mimetype: media.msg.mimetype || null,
                caption: media.msg.caption || '',
                ptt: Boolean(media.msg.ptt),
                savedAt: Date.now()
            })
        );
        console.log(`[VIEWONCE] Saved view-once ${media.type} ${id} (${Math.round(buffer.length / 1024)} KB)`);
        return true;
    } catch (err) {
        console.error('[VIEWONCE] Cache failed:', err?.message || err);
        return false;
    }
}

/* ---------------------- Fallback: the bot's message store ---------------------- */

async function loadFromStore(chatId, stanzaId) {
    try {
        const store = require('../lib/lightweight_store');
        if (!store || typeof store.loadMessage !== 'function') return null;

        const jid = String(chatId).replace(/:\d+@/, '@');
        const stored = await store.loadMessage(jid, stanzaId);
        if (!stored?.message) return null;

        const { content } = unwrapContent(stored.message);
        const media = getMedia(content);
        if (!media || !canDownload(media.msg)) return null;

        const buffer = await downloadMedia(media);
        return {
            type: media.type,
            buffer,
            mimetype: media.msg.mimetype,
            caption: media.msg.caption,
            ptt: media.msg.ptt
        };
    } catch (err) {
        console.log('[VIEWONCE] Store lookup failed:', err?.message || err);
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

/* -------------------------------- Command -------------------------------- */

async function viewonceCommand(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return;

    const reply = (lines) =>
        sock.sendMessage(chatId, { text: formatBanner(lines) }, { quoted: message });

    try {
        const ctx = getReplyContext(message);
        if (!ctx?.quotedMessage) {
            await reply(['❌ 𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐢𝐦𝐚𝐠𝐞, 𝐯𝐢𝐝𝐞𝐨, 𝐨𝐫 𝐚𝐮𝐝𝐢𝐨.']);
            return;
        }

        const targetId = ctx.stanzaId;

        // 1. Preferred: media saved when the view-once message first arrived
        const cached = targetId ? loadCached(targetId) : null;
        if (cached) {
            await sendUnlocked(sock, chatId, message, cached);
            return;
        }

        // 2. Bot message store fallback
        if (targetId) {
            const fromStore = await loadFromStore(chatId, targetId);
            if (fromStore) {
                console.log(`[VIEWONCE] Recovered ${targetId} from the message store`);
                await sendUnlocked(sock, chatId, message, fromStore);
                return;
            }
        }

        if (targetId && placeholderIds.has(targetId)) {
            await reply([
                '🚫 𝐖𝐡𝐚𝐭𝐬𝐀𝐩𝐩 𝐝𝐢𝐝 𝐧𝐨𝐭 𝐬𝐞𝐧𝐝 𝐭𝐡𝐢𝐬 𝐦𝐞𝐝𝐢𝐚 𝐭𝐨 𝐭𝐡𝐞 𝐛𝐨𝐭.',
                '𝐕𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐦𝐞𝐝𝐢𝐚 𝐢𝐬 𝐧𝐞𝐯𝐞𝐫 𝐝𝐞𝐥𝐢𝐯𝐞𝐫𝐞𝐝 𝐭𝐨 𝐥𝐢𝐧𝐤𝐞𝐝 𝐝𝐞𝐯𝐢𝐜𝐞𝐬, 𝐬𝐨 𝐭𝐡𝐢𝐬 𝐛𝐨𝐭 𝐜𝐚𝐧𝐧𝐨𝐭 𝐮𝐧𝐥𝐨𝐜𝐤 𝐢𝐭.'
            ]);
            return;
        }

        let savedCount = 0;
        try {
            savedCount = fs.existsSync(CACHE_DIR)
                ? fs.readdirSync(CACHE_DIR).filter((f) => f.endsWith('.json')).length
                : 0;
        } catch (_) {}
        console.log(`[VIEWONCE] No saved copy for ${targetId} (${savedCount} view-once item(s) saved so far)`);

        // 3. Fallback: try the quoted copy (works only if WhatsApp kept the key)
        const { content, viewOnce } = unwrapContent(ctx.quotedMessage);
        const media = getMedia(content);
        console.log(
            `[VIEWONCE] Quoted layout: top=${Object.keys(ctx.quotedMessage).join(',')} wrapped=${viewOnce} media=${media ? media.type : 'none'} hasKey=${Boolean(normalizeMediaKey(media?.msg?.mediaKey))} hasUrl=${Boolean(media?.msg?.url)} hasPath=${Boolean(media?.msg?.directPath)}`
        );

        if (!media || !isViewOnceMedia(media, viewOnce)) {
            await reply(['❌ 𝐓𝐡𝐚𝐭 𝐢𝐬𝐧’𝐭 𝐚 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐢𝐦𝐚𝐠𝐞, 𝐯𝐢𝐝𝐞𝐨, 𝐨𝐫 𝐚𝐮𝐝𝐢𝐨.']);
            return;
        }

        if (canDownload(media.msg)) {
            try {
                const buffer = await downloadMedia(media);
                await sendUnlocked(sock, chatId, message, {
                    type: media.type,
                    buffer,
                    mimetype: media.msg.mimetype,
                    caption: media.msg.caption,
                    ptt: media.msg.ptt
                });
                return;
            } catch (err) {
                console.error('[VIEWONCE] Quoted download failed:', err?.message || err);
            }
        }

        await reply([
            '⚠️ 𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐮𝐧𝐥𝐨𝐜𝐤 𝐭𝐡𝐢𝐬 𝐨𝐧𝐞.',
            savedCount === 0
                ? '𝐍𝐨𝐭𝐡𝐢𝐧𝐠 𝐢𝐬 𝐛𝐞𝐢𝐧𝐠 𝐬𝐚𝐯𝐞𝐝 𝐲𝐞𝐭: 𝐜𝐡𝐞𝐜𝐤 𝐭𝐡𝐚𝐭 𝐜𝐚𝐜𝐡𝐞𝐕𝐢𝐞𝐰𝐎𝐧𝐜𝐞 𝐢𝐬 𝐡𝐨𝐨𝐤𝐞𝐝 𝐢𝐧𝐭𝐨 𝐦𝐚𝐢𝐧.𝐣𝐬.'
                : '𝐓𝐡𝐞 𝐛𝐨𝐭 𝐝𝐢𝐝 𝐧𝐨𝐭 𝐬𝐞𝐞 𝐭𝐡𝐢𝐬 𝐨𝐧𝐞 𝐚𝐫𝐫𝐢𝐯𝐞 (𝐨𝐟𝐟𝐥𝐢𝐧𝐞 𝐨𝐫 𝐬𝐞𝐧𝐭 𝐛𝐞𝐟𝐨𝐫𝐞 𝐭𝐡𝐞 𝐟𝐢𝐱). 𝐓𝐫𝐲 𝐚 𝐧𝐞𝐰 𝐨𝐧𝐞.'
        ]);
    } catch (error) {
        console.error('[VIEWONCE] Error:', error?.message || error);
        try {
            await reply(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐮𝐧𝐥𝐨𝐜𝐤 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐦𝐞𝐝𝐢𝐚.']);
        } catch (sendErr) {
            console.error('[VIEWONCE] Failed to send error banner:', sendErr?.message || sendErr);
        }
    }
}

module.exports = viewonceCommand;
module.exports.cacheViewOnce = cacheViewOnce;
module.exports.notePlaceholder = notePlaceholder;
