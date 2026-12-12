/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/viewonce.js
 * Description : Aggressively recovers quoted or cached WhatsApp view-once
 *               media and outputs it as an image with disk + memory caching.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

const CACHE_DIR = path.join(process.cwd(), 'data', 'viewonce_cache');
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const memoryCache = new Map(); // msgId -> { buffer, mime, savedAt }

function ensureCacheDir() {
    try {
        if (!fs.existsSync(CACHE_DIR)) {
            fs.mkdirSync(CACHE_DIR, { recursive: true });
        }
    } catch (_) {}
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

function unwrapContent(content) {
    let current = content;
    let viewOnce = false;

    for (let i = 0; i < 20 && current && typeof current === 'object'; i++) {
        if (current.ephemeralMessage?.message) {
            current = current.ephemeralMessage.message;
            continue;
        }
        if (current.viewOnceMessage?.message) {
            current = current.viewOnceMessage.message;
            viewOnce = true;
            continue;
        }
        if (current.viewOnceMessageV2?.message) {
            current = current.viewOnceMessageV2.message;
            viewOnce = true;
            continue;
        }
        if (current.viewOnceMessageV2Extension?.message) {
            current = current.viewOnceMessageV2Extension.message;
            viewOnce = true;
            continue;
        }
        if (current.editedMessage?.message) {
            current = current.editedMessage.message;
            continue;
        }
        if (current.documentWithCaptionMessage?.message) {
            current = current.documentWithCaptionMessage.message;
            continue;
        }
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
        { key: 'audioMessage', type: 'audio', fallbackMime: 'audio/ogg' }
    ];

    for (const c of candidates) {
        const msgObj = content[c.key];
        if (msgObj && typeof msgObj === 'object') {
            const explicitVo = Boolean(msgObj.viewOnce);
            return {
                mediaType: c.type,
                mediaObj: msgObj,
                isViewOnce: viewOnce || explicitVo,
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

function writeCacheEntry(msgId, buffer, mime = 'image/jpeg') {
    if (!msgId || !Buffer.isBuffer(buffer) || buffer.length === 0) return;

    memoryCache.set(msgId, {
        buffer,
        mime,
        savedAt: Date.now()
    });

    ensureCacheDir();
    const safeName = String(msgId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = path.join(CACHE_DIR, `${safeName}.bin`);
    const metaPath = path.join(CACHE_DIR, `${safeName}.json`);

    try {
        fs.writeFileSync(filePath, buffer);
        fs.writeFileSync(metaPath, JSON.stringify({ mime, savedAt: Date.now() }));
    } catch (_) {}
}

function readCacheEntry(msgId) {
    if (!msgId) return null;

    const mem = memoryCache.get(msgId);
    if (mem && Buffer.isBuffer(mem.buffer) && mem.buffer.length > 0) {
        if (Date.now() - mem.savedAt <= CACHE_TTL_MS) {
            return { buffer: mem.buffer, mime: mem.mime };
        }
        memoryCache.delete(msgId);
    }

    const safeName = String(msgId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = path.join(CACHE_DIR, `${safeName}.bin`);
    const metaPath = path.join(CACHE_DIR, `${safeName}.json`);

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
        if (fs.existsSync(metaPath)) {
            try {
                const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
                if (parsed?.mime) mime = parsed.mime;
            } catch (_) {}
        }

        memoryCache.set(msgId, { buffer, mime, savedAt: Date.now() });
        return { buffer, mime };
    } catch (_) {
        return null;
    }
}

function notePlaceholder(msgId) {
    if (!msgId) return;
    if (!memoryCache.has(msgId)) {
        memoryCache.set(msgId, { buffer: null, mime: 'image/jpeg', savedAt: Date.now(), placeholder: true });
    }
}

async function downloadMediaBuffer(descriptor) {
    if (!descriptor?.mediaObj) return null;

    const streamTypes = [
        descriptor.mediaType,
        'image',
        'video',
        'sticker',
        'document',
        'audio'
    ];
    const uniqueTypes = [...new Set(streamTypes)];

    for (const streamType of uniqueTypes) {
        try {
            const stream = await downloadContentFromMessage(descriptor.mediaObj, streamType);
            const chunks = [];
            for await (const chunk of stream) {
                if (chunk) chunks.push(Buffer.from(chunk));
            }
            const full = Buffer.concat(chunks);
            if (full.length > 0) {
                return full;
            }
        } catch (_) {}
    }

    return null;
}

async function cacheViewOnce(rawMessage) {
    try {
        if (!rawMessage?.key?.id) return null;
        const descriptor = extractMediaDescriptor(rawMessage.message);
        if (!descriptor) return null;

        const buf = await downloadMediaBuffer(descriptor);
        if (buf && buf.length > 0) {
            writeCacheEntry(rawMessage.key.id, buf, descriptor.mimetype);
            return { buffer: buf, descriptor };
        }
    } catch (_) {}
    return null;
}

function runFfmpeg(args, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
        execFile('ffmpeg', args, { timeout: timeoutMs }, (err, _stdout, stderr) => {
            if (err) {
                reject(new Error(stderr || err.message || 'FFmpeg failed'));
                return;
            }
            resolve();
        });
    });
}

function isJpegOrPng(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 8) return false;
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    return isJpeg || isPng;
}

/**
 * Forces recovered media (image, webp/sticker, video frame, or raw buffer)
 * into an image buffer so it is sent as an image whenever possible.
 */
async function coerceToImageBuffer(rawBuffer, mime = 'image/jpeg') {
    if (!Buffer.isBuffer(rawBuffer) || rawBuffer.length === 0) return null;
    if (isJpegOrPng(rawBuffer)) return rawBuffer;

    ensureCacheDir();
    const tmpDir = path.join(process.cwd(), 'temp');
    try {
        if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
    } catch (_) {}

    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const ext = String(mime || '').includes('video')
        ? 'mp4'
        : String(mime || '').includes('webp')
            ? 'webp'
            : 'bin';
    const inPath = path.join(tmpDir, `vo_in_${stamp}.${ext}`);
    const outPath = path.join(tmpDir, `vo_out_${stamp}.jpg`);

    try {
        fs.writeFileSync(inPath, rawBuffer);
        await runFfmpeg([
            '-y',
            '-i', inPath,
            '-frames:v', '1',
            '-q:v', '2',
            outPath
        ]);

        if (fs.existsSync(outPath)) {
            const outBuf = fs.readFileSync(outPath);
            if (outBuf && outBuf.length > 0) {
                return outBuf;
            }
        }
    } catch (_) {}
    finally {
        try { fs.unlinkSync(inPath); } catch (_) {}
        try { fs.unlinkSync(outPath); } catch (_) {}
    }

    return rawBuffer;
}

async function resolveQuotedOrCachedMedia(sock, chatId, message) {
    const ctxInfo = extractContextInfo(message);
    const stanzaId = ctxInfo?.stanzaId || '';
    const quotedMsgObj = ctxInfo?.quotedMessage || null;

    // 1. Direct quotedMessage descriptor
    if (quotedMsgObj) {
        const desc = extractMediaDescriptor(quotedMsgObj);
        if (desc) {
            const buf = await downloadMediaBuffer(desc);
            if (buf && buf.length > 0) {
                if (stanzaId) writeCacheEntry(stanzaId, buf, desc.mimetype);
                return { buffer: buf, mime: desc.mimetype, caption: desc.caption };
            }
        }
    }

    // 2. Cached entry by stanzaId
    if (stanzaId) {
        const cached = readCacheEntry(stanzaId);
        if (cached?.buffer?.length > 0) {
            return { buffer: cached.buffer, mime: cached.mime, caption: '' };
        }
    }

    // 3. Fallback: scan recent memory cache entries
    for (const [, entry] of [...memoryCache.entries()].reverse()) {
        if (entry?.buffer && Buffer.isBuffer(entry.buffer) && entry.buffer.length > 0) {
            if (Date.now() - entry.savedAt <= CACHE_TTL_MS) {
                return { buffer: entry.buffer, mime: entry.mime || 'image/jpeg', caption: '' };
            }
        }
    }

    // 4. Fallback: check current message itself if media was sent directly
    const selfDesc = extractMediaDescriptor(message?.message);
    if (selfDesc) {
        const buf = await downloadMediaBuffer(selfDesc);
        if (buf && buf.length > 0) {
            return { buffer: buf, mime: selfDesc.mimetype, caption: selfDesc.caption };
        }
    }

    return null;
}

async function viewOnceCommand(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return;

    try {
        const resolved = await resolveQuotedOrCachedMedia(sock, chatId, message);
        if (!resolved || !Buffer.isBuffer(resolved.buffer) || resolved.buffer.length === 0) {
            await sock.sendMessage(chatId, {
                text: formatBanner([
                    '⚠️ 𝐍𝐨 𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐌𝐞𝐝𝐢𝐚 𝐅𝐨𝐮𝐧𝐝',
                    '𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐚𝐧𝐝 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧.'
                ])
            });
            return;
        }

        const imageBuffer = await coerceToImageBuffer(resolved.buffer, resolved.mime);
        const captionLines = [
            '🔓 𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐔𝐧𝐥𝐨𝐜𝐤𝐞𝐝 (𝐈𝐦𝐚𝐠𝐞)'
        ];
        if (resolved.caption) {
            captionLines.push(`𝐂𝐚𝐩𝐭𝐢𝐨𝐧 : ${resolved.caption}`);
        }

        await sock.sendMessage(chatId, {
            image: imageBuffer || resolved.buffer,
            caption: formatBanner(captionLines)
        });
    } catch (err) {
        console.error('[VIEWONCE] Error:', err?.message || err);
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
