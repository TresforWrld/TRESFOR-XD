/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/antidelete.js
 * Description : Captures incoming messages and media (including view-once and
 *               documents), reports deleted messages to the owner in a single
 *               readable message, and formats output in TRESFOR-XD style.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { writeFile, unlink } = require('fs/promises');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

const messageStore = new Map();
const CONFIG_PATH = path.join(__dirname, '../data/antidelete.json');
const TEMP_MEDIA_DIR = path.join(__dirname, '../tmp');
const MAX_TEMP_SIZE_MB = 200;
const CLEANUP_INTERVAL_MS = 60 * 1000;
const MAX_STORED_MESSAGES = 1000;

let cleanupTimerStarted = false;

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatAntideleteBanner(lines, headerTag = '🛡️ 𝐀𝐍𝐓𝐈𝐃𝐄𝐋𝐄𝐓𝐄') {
    const brand = getBrandTitle();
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

function ensureDir(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
}

function normalizeJid(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed.includes('@')) return trimmed;
    const [userPart, domainPart] = trimmed.split('@');
    const cleanUser = userPart.includes(':') ? userPart.split(':')[0] : userPart;
    return `${cleanUser}@${domainPart}`;
}

function extractNumberDigits(jid) {
    const clean = normalizeJid(jid);
    if (!clean) return '';
    return clean.split('@')[0].replace(/\D/g, '');
}

async function resolveDisplayJidAndDigits(sock, rawJid, fallbackPhone = '') {
    const clean = normalizeJid(rawJid);
    let digits = extractNumberDigits(fallbackPhone) || extractNumberDigits(clean);
    let mentionJid = clean;

    if (clean.endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
        try {
            const pn = await sock.signalRepository.lidMapping.getPNForLID(clean);
            const pnDigits = extractNumberDigits(pn);
            if (pnDigits) {
                digits = pnDigits;
                mentionJid = `${pnDigits}@s.whatsapp.net`;
            }
        } catch (_) {}
    }

    // A LID is not a phone number; if it could not be resolved, report
    // no digits rather than showing the raw LID as if it were a number.
    if (clean.endsWith('@lid') && mentionJid.endsWith('@lid')) {
        digits = String(fallbackPhone || '').endsWith('@lid')
            ? ''
            : extractNumberDigits(fallbackPhone);
    }

    return {
        mentionJid,
        digits: digits || ''
    };
}

function resolveOwnerJid(sock) {
    const configured = normalizeJid(settings?.ownerNumber || settings?.owner || '');
    if (configured) {
        return configured.includes('@') ? configured : `${configured.replace(/\D/g, '')}@s.whatsapp.net`;
    }
    const rawId = sock?.user?.id || sock?.user?.lid || '';
    const digits = extractNumberDigits(rawId);
    return digits ? `${digits}@s.whatsapp.net` : '';
}

async function collectStreamBuffer(stream) {
    if (!stream) return Buffer.alloc(0);
    if (Buffer.isBuffer(stream)) return stream;

    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

// --- Temp Folder Size & Cleanup ---
const getFolderSizeInMB = (folderPath) => {
    try {
        if (!fs.existsSync(folderPath)) return 0;
        const files = fs.readdirSync(folderPath);
        let totalSize = 0;

        for (const file of files) {
            try {
                const filePath = path.join(folderPath, file);
                const stat = fs.lstatSync(filePath);
                if (stat.isFile()) {
                    totalSize += stat.size;
                }
            } catch (_) {}
        }

        return totalSize / (1024 * 1024);
    } catch (err) {
        console.error('[ANTIDELETE] Error getting folder size:', err?.message || err);
        return 0;
    }
};

const cleanTempFolderIfLarge = () => {
    try {
        ensureDir(TEMP_MEDIA_DIR);
        const sizeMB = getFolderSizeInMB(TEMP_MEDIA_DIR);

        if (sizeMB > MAX_TEMP_SIZE_MB) {
            const files = fs.readdirSync(TEMP_MEDIA_DIR);
            for (const file of files) {
                try {
                    const filePath = path.join(TEMP_MEDIA_DIR, file);
                    const stat = fs.lstatSync(filePath);
                    if (stat.isFile()) {
                        fs.unlinkSync(filePath);
                    }
                } catch (_) {}
            }
        }
    } catch (err) {
        console.error('[ANTIDELETE] Temp cleanup error:', err?.message || err);
    }
};

function startPeriodicTempCleanup() {
    if (cleanupTimerStarted) return;
    cleanupTimerStarted = true;
    ensureDir(TEMP_MEDIA_DIR);

    const timer = setInterval(cleanTempFolderIfLarge, CLEANUP_INTERVAL_MS);
    if (typeof timer.unref === 'function') {
        timer.unref();
    }
}

startPeriodicTempCleanup();

// --- Config Load & Save ---
function loadAntideleteConfig() {
    try {
        ensureDir(path.dirname(CONFIG_PATH));
        if (!fs.existsSync(CONFIG_PATH)) {
            return { enabled: false };
        }
        const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
        return { enabled: Boolean(parsed?.enabled) };
    } catch {
        return { enabled: false };
    }
}

function saveAntideleteConfig(config) {
    try {
        ensureDir(path.dirname(CONFIG_PATH));
        fs.writeFileSync(
            CONFIG_PATH,
            JSON.stringify({ enabled: Boolean(config?.enabled) }, null, 2),
            'utf8'
        );
        return true;
    } catch (err) {
        console.error('[ANTIDELETE] Config save error:', err?.message || err);
        return false;
    }
}

function pruneMessageStore() {
    while (messageStore.size > MAX_STORED_MESSAGES) {
        const oldestKey = messageStore.keys().next().value;
        if (oldestKey === undefined) break;
        const entry = messageStore.get(oldestKey);
        if (entry?.mediaPath && fs.existsSync(entry.mediaPath)) {
            try {
                fs.unlinkSync(entry.mediaPath);
            } catch (_) {}
        }
        messageStore.delete(oldestKey);
    }
}

async function safeUnlink(filePath) {
    if (!filePath) return;
    try {
        if (fs.existsSync(filePath)) {
            await unlink(filePath);
        }
    } catch (_) {}
}

// --- Antidelete Command Handler ---
async function handleAntideleteCommand(sock, chatId, message, match) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const senderId = message.key.participant || message.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

        if (!message.key.fromMe && !isOwner) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAntideleteBanner([
                        '🚫 𝐎𝐰𝐧𝐞𝐫 𝐎𝐧𝐥𝐲',
                        '𝐎𝐧𝐥𝐲 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐨𝐰𝐧𝐞𝐫 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                    ], '⚠️ 𝐀𝐍𝐓𝐈𝐃𝐄𝐋𝐄𝐓𝐄 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                },
                { quoted: message }
            );
        }

        const config = loadAntideleteConfig();
        const prefix = settings?.prefix || '.';
        const rawMatch = typeof match === 'string'
            ? match
            : (message.message?.conversation || message.message?.extendedTextMessage?.text || '')
                .replace(/^[.!#/\\]?antidelete\b/i, '');
        const cleanMatch = String(rawMatch || '').trim().toLowerCase();

        if (!cleanMatch || cleanMatch === 'status') {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAntideleteBanner([
                        '𝐀𝐍𝐓𝐈𝐃𝐄𝐋𝐄𝐓𝐄 𝐒𝐄𝐓𝐔𝐏',
                        `𝐂𝐮𝐫𝐫𝐞𝐧𝐭 𝐒𝐭𝐚𝐭𝐮𝐬 : ${config.enabled ? '✅ 𝐄𝐧𝐚𝐛𝐥𝐞𝐝' : '❌ 𝐃𝐢𝐬𝐚𝐛𝐥𝐞𝐝'}`,
                        `𝐒𝐭𝐨𝐫𝐞𝐝 𝐌𝐬𝐠𝐬  : ${messageStore.size}/${MAX_STORED_MESSAGES}`,
                        '',
                        `• *${prefix}antidelete on* — 𝐄𝐧𝐚𝐛𝐥𝐞`,
                        `• *${prefix}antidelete off* — 𝐃𝐢𝐬𝐚𝐛𝐥𝐞`,
                        '',
                        `𝐁𝐲 : ${getBrandTitle()}`
                    ], '🛡️ 𝐀𝐍𝐓𝐈𝐃𝐄𝐋𝐄𝐓𝐄 𝐒𝐄𝐓𝐔𝐏')
                },
                { quoted: message }
            );
        }

        if (cleanMatch === 'on') {
            config.enabled = true;
        } else if (cleanMatch === 'off') {
            config.enabled = false;
        } else {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAntideleteBanner([
                        '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐂𝐨𝐦𝐦𝐚𝐧𝐝',
                        `𝐔𝐬𝐞 *${prefix}antidelete* 𝐭𝐨 𝐬𝐞𝐞 𝐮𝐬𝐚𝐠𝐞.`
                    ], '⚠️ 𝐀𝐍𝐓𝐈𝐃𝐄𝐋𝐄𝐓𝐄 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
        }

        saveAntideleteConfig(config);
        return sock.sendMessage(
            chatId,
            {
                text: formatAntideleteBanner([
                    `✅ 𝐀𝐧𝐭𝐢𝐝𝐞𝐥𝐞𝐭𝐞 *${cleanMatch === 'on' ? '𝐞𝐧𝐚𝐛𝐥𝐞𝐝' : '𝐝𝐢𝐬𝐚𝐛𝐥𝐞𝐝'}*`
                ], '🛡️ 𝐀𝐍𝐓𝐈𝐃𝐄𝐋𝐄𝐓𝐄')
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[ANTIDELETE] Command error:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAntideleteBanner([
                        '❌ 𝐂𝐨𝐦𝐦𝐚𝐧𝐝 𝐄𝐫𝐫𝐨𝐫',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐩𝐫𝐨𝐜𝐞𝐬𝐬 𝐚𝐧𝐭𝐢𝐝𝐞𝐥𝐞𝐭𝐞 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                    ], '⚠️ 𝐀𝐍𝐓𝐈𝐃𝐄𝐋𝐄𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (_) {}
    }
}

// --- Store Incoming Messages & Handle View-Once ---
async function storeMessage(sock, message) {
    try {
        if (!sock || !message?.key?.id) return;
        const config = loadAntideleteConfig();
        if (!config.enabled) return;

        // Unwrap ephemeral/device-sent so the readable content inside
        // is what gets stored, not an empty wrapper.
        let inner = message.message;
        for (let depth = 0; depth < 4; depth++) {
            const next = inner?.ephemeralMessage?.message
                || inner?.deviceSentMessage?.message
                || inner?.documentWithCaptionMessage?.message;
            if (!next) break;
            inner = next;
        }
        if (inner && inner !== message.message) {
            message = { ...message, message: inner };
        }

        ensureDir(TEMP_MEDIA_DIR);

        const messageId = message.key.id;
        let content = '';
        let mediaType = '';
        let mediaPath = '';
        let fileName = '';
        let mimetype = '';
        let isPtt = false;
        let isViewOnce = false;

        const sender = normalizeJid(message.key.participant || message.key.remoteJid || '');
        const viewOnceContainer =
            message.message?.viewOnceMessageV2?.message ||
            message.message?.viewOnceMessageV2Extension?.message ||
            message.message?.viewOnceMessage?.message;

        try {
        if (viewOnceContainer) {
            if (viewOnceContainer.imageMessage) {
                mediaType = 'image';
                content = viewOnceContainer.imageMessage.caption || '';
                const stream = await downloadContentFromMessage(viewOnceContainer.imageMessage, 'image');
                const buffer = await collectStreamBuffer(stream);
                mediaPath = path.join(TEMP_MEDIA_DIR, `${messageId}.jpg`);
                await writeFile(mediaPath, buffer);
                isViewOnce = true;
            } else if (viewOnceContainer.videoMessage) {
                mediaType = 'video';
                content = viewOnceContainer.videoMessage.caption || '';
                const stream = await downloadContentFromMessage(viewOnceContainer.videoMessage, 'video');
                const buffer = await collectStreamBuffer(stream);
                mediaPath = path.join(TEMP_MEDIA_DIR, `${messageId}.mp4`);
                await writeFile(mediaPath, buffer);
                isViewOnce = true;
            } else if (viewOnceContainer.audioMessage) {
                mediaType = 'audio';
                mimetype = viewOnceContainer.audioMessage.mimetype || 'audio/ogg; codecs=opus';
                isPtt = Boolean(viewOnceContainer.audioMessage.ptt);
                const stream = await downloadContentFromMessage(viewOnceContainer.audioMessage, 'audio');
                const buffer = await collectStreamBuffer(stream);
                mediaPath = path.join(TEMP_MEDIA_DIR, `${messageId}.ogg`);
                await writeFile(mediaPath, buffer);
                isViewOnce = true;
            }
        } else if (message.message?.conversation) {
            content = message.message.conversation;
        } else if (message.message?.extendedTextMessage?.text) {
            content = message.message.extendedTextMessage.text;
        } else if (message.message?.imageMessage) {
            mediaType = 'image';
            content = message.message.imageMessage.caption || '';
            const stream = await downloadContentFromMessage(message.message.imageMessage, 'image');
            const buffer = await collectStreamBuffer(stream);
            mediaPath = path.join(TEMP_MEDIA_DIR, `${messageId}.jpg`);
            await writeFile(mediaPath, buffer);
        } else if (message.message?.stickerMessage) {
            mediaType = 'sticker';
            const stream = await downloadContentFromMessage(message.message.stickerMessage, 'sticker');
            const buffer = await collectStreamBuffer(stream);
            mediaPath = path.join(TEMP_MEDIA_DIR, `${messageId}.webp`);
            await writeFile(mediaPath, buffer);
        } else if (message.message?.videoMessage) {
            mediaType = 'video';
            content = message.message.videoMessage.caption || '';
            const stream = await downloadContentFromMessage(message.message.videoMessage, 'video');
            const buffer = await collectStreamBuffer(stream);
            mediaPath = path.join(TEMP_MEDIA_DIR, `${messageId}.mp4`);
            await writeFile(mediaPath, buffer);
        } else if (message.message?.audioMessage) {
            mediaType = 'audio';
            mimetype = message.message.audioMessage.mimetype || 'audio/mpeg';
            isPtt = Boolean(message.message.audioMessage.ptt);
            const ext = mimetype.includes('ogg') ? 'ogg' : 'mp3';
            const stream = await downloadContentFromMessage(message.message.audioMessage, 'audio');
            const buffer = await collectStreamBuffer(stream);
            mediaPath = path.join(TEMP_MEDIA_DIR, `${messageId}.${ext}`);
            await writeFile(mediaPath, buffer);
        } else if (message.message?.documentMessage) {
            mediaType = 'document';
            mimetype = message.message.documentMessage.mimetype || 'application/octet-stream';
            fileName = message.message.documentMessage.fileName || `${messageId}.bin`;
            content = message.message.documentMessage.caption || '';
            const stream = await downloadContentFromMessage(message.message.documentMessage, 'document');
            const buffer = await collectStreamBuffer(stream);
            mediaPath = path.join(TEMP_MEDIA_DIR, `${messageId}_${path.basename(fileName)}`);
            await writeFile(mediaPath, buffer);
        }
        } catch (mediaErr) {
            // Keep whatever readable text/caption we already have even
            // if the media download failed.
            console.warn('[ANTIDELETE] Media capture failed:', mediaErr?.message || mediaErr);
            mediaPath = '';
        }

        // Nothing readable to report later: don't store an empty entry
        // that would turn into a report full of raw IDs.
        if (!content && !mediaType) return;

        messageStore.set(messageId, {
            content,
            mediaType,
            mediaPath,
            fileName,
            mimetype,
            isPtt,
            sender,
            senderPn: message.key?.participantAlt || message.key?.remoteJidAlt || '',
            group: String(message.key.remoteJid || '').endsWith('@g.us') ? message.key.remoteJid : null,
            timestamp: new Date().toISOString()
        });
        pruneMessageStore();

        const ownerJid = resolveOwnerJid(sock);
        if (isViewOnce && mediaType && mediaPath && fs.existsSync(mediaPath) && ownerJid) {
            try {
                const { mentionJid, digits } = await resolveDisplayJidAndDigits(
                    sock,
                    sender,
                    message.key?.participantAlt || message.key?.remoteJidAlt || ''
                );
                const caption = formatAntideleteBanner([
                    ...(digits ? [`From : @${digits}`] : []),
                    `Time : ${formatCatTime()}`,
                    ...(content ? [`Caption : ${content}`] : [])
                ], `👁️ ${mediaType.toUpperCase()}`);

                const mediaOptions = {
                    caption,
                    ...(mentionJid ? { mentions: [mentionJid] } : {})
                };

                if (mediaType === 'image') {
                    await sock.sendMessage(ownerJid, { image: { url: mediaPath }, ...mediaOptions });
                } else if (mediaType === 'video') {
                    await sock.sendMessage(ownerJid, { video: { url: mediaPath }, ...mediaOptions });
                } else if (mediaType === 'audio') {
                    await sock.sendMessage(ownerJid, {
                        audio: { url: mediaPath },
                        mimetype: mimetype || 'audio/ogg; codecs=opus',
                        ptt: Boolean(isPtt)
                    });
                    await sock.sendMessage(ownerJid, { text: caption, ...(mentionJid ? { mentions: [mentionJid] } : {}) });
                }

                await safeUnlink(mediaPath);
                const storedEntry = messageStore.get(messageId);
                if (storedEntry) storedEntry.mediaPath = '';
            } catch (e) {
                console.warn('[ANTIDELETE] View-once forward error:', e?.message || e);
            }
        }
    } catch (err) {
        console.error('[ANTIDELETE] storeMessage error:', err?.message || err);
    }
}

// --- Handle Message Revocation / Deletion ---
async function handleMessageRevocation(sock, revocationMessage) {
    try {
        if (!sock || !revocationMessage?.message?.protocolMessage?.key) return;
        const config = loadAntideleteConfig();
        if (!config.enabled) return;

        const messageId = revocationMessage.message.protocolMessage.key.id;
        if (!messageId) return;

        const rawDeletedBy = normalizeJid(
            revocationMessage.participant ||
            revocationMessage.key?.participant ||
            revocationMessage.key?.remoteJid ||
            ''
        );
        const ownerJid = resolveOwnerJid(sock);
        const botDigits = extractNumberDigits(sock?.user?.id || sock?.user?.lid || '');

        const deletedInfo = await resolveDisplayJidAndDigits(
            sock,
            rawDeletedBy,
            revocationMessage.key?.participantAlt || revocationMessage.key?.remoteJidAlt || ''
        );

        if (
            revocationMessage.key?.fromMe ||
            (rawDeletedBy && ownerJid && rawDeletedBy.toLowerCase() === ownerJid.toLowerCase()) ||
            (botDigits && deletedInfo.digits && botDigits === deletedInfo.digits)
        ) {
            return;
        }

        const original = messageStore.get(messageId);
        if (!original || !ownerJid) return;

        const hasMedia = Boolean(
            original.mediaType &&
            original.mediaPath &&
            fs.existsSync(original.mediaPath)
        );

        // Only report what we can actually read. If the original content
        // was never captured, stay silent instead of sending raw IDs.
        if (!original.content && !hasMedia) {
            messageStore.delete(messageId);
            return;
        }

        const senderInfo = await resolveDisplayJidAndDigits(sock, original.sender || '', original.senderPn || '');

        let whereLabel = 'Direct Message';
        if (original.group) {
            whereLabel = 'Group Chat';
            if (typeof sock.groupMetadata === 'function') {
                try {
                    const meta = await sock.groupMetadata(original.group);
                    if (meta?.subject) whereLabel = meta.subject;
                } catch (_) {}
            }
        }

        const timeCat = formatCatTime();
        const reportLines = [];
        if (deletedInfo.digits) reportLines.push(`By      : @${deletedInfo.digits}`);
        if (senderInfo.digits && senderInfo.digits !== deletedInfo.digits) {
            reportLines.push(`Sender  : @${senderInfo.digits}`);
        }
        reportLines.push(`Where   : ${whereLabel}`);
        reportLines.push(`Time    : ${timeCat} (CAT)`);
        if (original.content) {
            reportLines.push(`Message : ${original.content}`);
        } else if (hasMedia) {
            reportLines.push(`Media   : ${original.mediaType}`);
        }

        const reportText = formatAntideleteBanner(reportLines, '🗑️ 𝐃𝐄𝐋𝐄𝐓𝐄𝐃');
        const mentions = [...new Set(
            [deletedInfo.mentionJid, senderInfo.mentionJid]
                .filter((jid) => jid && jid.endsWith('@s.whatsapp.net'))
        )];
        const mentionOpts = mentions.length > 0 ? { mentions } : {};

        if (hasMedia) {
            try {
                if (original.mediaType === 'image') {
                    await sock.sendMessage(ownerJid, {
                        image: { url: original.mediaPath },
                        caption: reportText,
                        ...mentionOpts
                    });
                } else if (original.mediaType === 'video') {
                    await sock.sendMessage(ownerJid, {
                        video: { url: original.mediaPath },
                        caption: reportText,
                        ...mentionOpts
                    });
                } else if (original.mediaType === 'document') {
                    await sock.sendMessage(ownerJid, {
                        document: { url: original.mediaPath },
                        mimetype: original.mimetype || 'application/octet-stream',
                        fileName: original.fileName || path.basename(original.mediaPath),
                        caption: reportText,
                        ...mentionOpts
                    });
                } else if (original.mediaType === 'sticker') {
                    // Stickers cannot carry captions; send the sticker
                    // itself plus the readable report.
                    await sock.sendMessage(ownerJid, {
                        sticker: { url: original.mediaPath }
                    });
                    await sock.sendMessage(ownerJid, {
                        text: reportText,
                        ...mentionOpts
                    });
                } else if (original.mediaType === 'audio') {
                    await sock.sendMessage(ownerJid, {
                        audio: { url: original.mediaPath },
                        mimetype: original.mimetype || 'audio/mpeg',
                        ptt: Boolean(original.isPtt)
                    });
                    await sock.sendMessage(ownerJid, {
                        text: reportText,
                        ...mentionOpts
                    });
                }
            } catch (_) {
                // Single fallback if media upload fails
                await sock.sendMessage(ownerJid, {
                    text: `${reportText}\n\n[Media could not be attached]`,
                    ...mentionOpts
                });
            }

            await safeUnlink(original.mediaPath);
        } else {
            await sock.sendMessage(ownerJid, {
                text: reportText,
                ...mentionOpts
            });
        }

        messageStore.delete(messageId);
    } catch (err) {
        console.error('[ANTIDELETE] handleMessageRevocation error:', err?.message || err);
    }
}

function getStoredMessage(messageId) {
    const entry = messageStore.get(messageId);
    if (!entry) return null;
    return { ...entry };
}

module.exports = {
    handleAntideleteCommand,
    handleMessageRevocation,
    getStoredMessage,
    storeMessage
};
