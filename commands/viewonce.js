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

const CACHE_DIR = path.join(process.cwd(), 'data', 'viewonce_cache');
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_MEDIA_BYTES = 64 * 1024 * 1024;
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
        if (!canDownload(media.msg)) return false;

        const p = cachePaths(id);
        if (!p) return false;
        ensureCacheDir();
        if (fs.existsSync(p.meta) && fs.existsSync(p.bin)) return true;

        if (inFlight.has(id)) {
            return await inFlight.get(id);
        }

        const task = (async () => {
            try {
                const buffer = await downloadMedia(media);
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
                return true;
            } catch (_) {
                return false;
            } finally {
                inFlight.delete(id);
            }
        })();

        inFlight.set(id, task);
        return await task;
    } catch (_) {
        return false;
    }
}

/* ---------------------- Fallback: the bot's message store ---------------------- */

async function loadFromStore(chatId, stanzaId) {
    try {
        const store = require('../lib/lightweight_store');
        if (!store || typeof store.loadMessage !== 'function' || !stanzaId) return null;

        const jid = normalizeJid(chatId);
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
    } catch (_) {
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

        // 1. Disk cache
        const cached = targetId ? loadCached(targetId) : null;
        if (cached) {
            await sendUnlocked(sock, chatId, message, cached);
            return;
        }

        // 2. Message store fallback
        if (targetId) {
            const fromStore = await loadFromStore(chatId, targetId);
            if (fromStore) {
                await sendUnlocked(sock, chatId, message, fromStore);
                return;
            }
        }

        // 3. Quoted message fallback (try downloading even if not cached)
        const { content, viewOnce } = unwrapContent(ctx.quotedMessage);
        const media = getMedia(content);
        if (media && canDownload(media.msg)) {
            const buffer = await downloadMedia(media);
            await sendUnlocked(sock, chatId, message, {
                type: media.type,
                buffer,
                mimetype: media.msg.mimetype,
                caption: media.msg.caption,
                ptt: media.msg.ptt
            });
            return;
        }

        if (targetId && placeholderIds.has(targetId)) {
            await reply([
                '🚫 𝐖𝐡𝐚𝐭𝐬𝐀𝐩𝐩 𝐝𝐢𝐝 𝐧𝐨𝐭 𝐬𝐞𝐧𝐝 𝐭𝐡𝐢𝐬 𝐦𝐞𝐝𝐢𝐚 𝐭𝐨 𝐭𝐡𝐞 𝐛𝐨𝐭.',
                '𝐕𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐦𝐞𝐝𝐢𝐚 𝐢𝐬 𝐧𝐞𝐯𝐞𝐫 𝐝𝐞𝐥𝐢𝐯𝐞𝐫𝐞𝐝 𝐭𝐨 𝐥𝐢𝐧𝐤𝐞𝐝 𝐝𝐞𝐯𝐢𝐜𝐞𝐬, 𝐬𝐨 𝐭𝐡𝐢𝐬 𝐛𝐨𝐭 𝐜𝐚𝐧𝐧𝐨𝐭 𝐮𝐧𝐥𝐨𝐜𝐤 𝐢𝐭.'
            ]);
            return;
        }

        if (!media || !isViewOnceMedia(media, viewOnce)) {
            await reply(['❌ 𝐓𝐡𝐚𝐭 𝐢𝐬𝐧’𝐭 𝐚 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐢𝐦𝐚𝐠𝐞, 𝐯𝐢𝐝𝐞𝐨, 𝐨𝐫 𝐚𝐮𝐝𝐢𝐨.']);
            return;
        }

        await reply([
            '⚠️ 𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐮𝐧𝐥𝐨𝐜𝐤 𝐭𝐡𝐢𝐬 𝐨𝐧𝐞.',
            '𝐓𝐡𝐞 𝐛𝐨𝐭 𝐝𝐢𝐝 𝐧𝐨𝐭 𝐫𝐞𝐜𝐞𝐢𝐯𝐞 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝𝐚𝐛𝐥𝐞 𝐦𝐞𝐝𝐢𝐚 𝐝𝐚𝐭𝐚 𝐟𝐨𝐫 𝐭𝐡𝐢𝐬 𝐦𝐞𝐬𝐬𝐚𝐠𝐞.'
        ]);
    } catch (_) {
        try {
            await reply(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐮𝐧𝐥𝐨𝐜𝐤 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐦𝐞𝐝𝐢𝐚.']);
        } catch (_) {}
    }
}

module.exports = viewonceCommand;
module.exports.cacheViewOnce = cacheViewOnce;
module.exports.notePlaceholder = notePlaceholder;
