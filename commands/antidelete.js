/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/antidelete.js
 * Description : Captures incoming messages and media (including view-once),
 *               reports deleted messages to the owner, and formats command
 *               and report output in TRESFOR-XD banner style.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { writeFile, unlink } = require('fs/promises');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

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

        if (!cleanMatch) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAntideleteBanner([
                        '𝐀𝐍𝐓𝐈𝐃𝐄𝐋𝐄𝐓𝐄 𝐒𝐄𝐓𝐔𝐏',
                        `𝐂𝐮𝐫𝐫𝐞𝐧𝐭 𝐒𝐭𝐚𝐭𝐮𝐬 : ${config.enabled ? '✅ 𝐄𝐧𝐚𝐛𝐥𝐞𝐝' : '❌ 𝐃𝐢𝐬𝐚𝐛𝐥𝐞𝐝'}`,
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

        ensureDir(TEMP_MEDIA_DIR);

        const messageId = message.key.id;
        let content = '';
        let mediaType = '';
        let mediaPath = '';
        let isViewOnce = false;

        const sender = normalizeJid(message.key.participant || message.key.remoteJid || '');
        const viewOnceContainer =
            message.message?.viewOnceMessageV2?.message ||
            message.message?.viewOnceMessageV2Extension?.message ||
            message.message?.viewOnceMessage?.message;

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
            const mime = message.message.audioMessage.mimetype || '';
            const ext = mime.includes('ogg') ? 'ogg' : 'mp3';
            const stream = await downloadContentFromMessage(message.message.audioMessage, 'audio');
            const buffer = await collectStreamBuffer(stream);
            mediaPath = path.join(TEMP_MEDIA_DIR, `${messageId}.${ext}`);
            await writeFile(mediaPath, buffer);
        }

        messageStore.set(messageId, {
            content,
            mediaType,
            mediaPath,
            sender,
            group: String(message.key.remoteJid || '').endsWith('@g.us') ? message.key.remoteJid : null,
            timestamp: new Date().toISOString()
        });
        pruneMessageStore();

        const ownerJid = resolveOwnerJid(sock);
        if (isViewOnce && mediaType && mediaPath && fs.existsSync(mediaPath) && ownerJid) {
            try {
                const senderDigits = extractNumberDigits(sender) || sender.split('@')[0];
                const caption = formatAntideleteBanner([
                    `𝐀𝐧𝐭𝐢-𝐕𝐢𝐞𝐰𝐎𝐧𝐜𝐞 ${mediaType}`,
                    `𝐅𝐫𝐨𝐦 : @${senderDigits}`,
                    ...(content ? [`𝐂𝐚𝐩𝐭𝐢𝐨𝐧 : ${content}`] : [])
                ], '👁️ 𝐀𝐍𝐓𝐈 𝐕𝐈𝐄𝐖 𝐎𝐍𝐂𝐄');

                const mediaOptions = {
                    caption,
                    ...(sender ? { mentions: [sender] } : {})
                };

                if (mediaType === 'image') {
                    await sock.sendMessage(ownerJid, { image: { url: mediaPath }, ...mediaOptions });
                } else if (mediaType === 'video') {
                    await sock.sendMessage(ownerJid, { video: { url: mediaPath }, ...mediaOptions });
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

        const deletedBy = normalizeJid(
            revocationMessage.participant ||
            revocationMessage.key?.participant ||
            revocationMessage.key?.remoteJid ||
            ''
        );
        const ownerJid = resolveOwnerJid(sock);
        const botDigits = extractNumberDigits(sock?.user?.id || sock?.user?.lid || '');
        const deletedDigits = extractNumberDigits(deletedBy);

        if (
            revocationMessage.key?.fromMe ||
            (deletedBy && ownerJid && deletedBy.toLowerCase() === ownerJid.toLowerCase()) ||
            (botDigits && deletedDigits && botDigits === deletedDigits)
        ) {
            return;
        }

        const original = messageStore.get(messageId);
        if (!original) return;

        if (!ownerJid) return;

        const sender = normalizeJid(original.sender || '');
        const senderDigits = extractNumberDigits(sender) || sender.split('@')[0] || 'unknown';
        const deletedTag = deletedDigits || deletedBy.split('@')[0] || senderDigits;

        let groupName = '';
        if (original.group && typeof sock.groupMetadata === 'function') {
            try {
                const meta = await sock.groupMetadata(original.group);
                groupName = meta?.subject || '';
            } catch (_) {}
        }

        const timeZone = settings?.timezone || 'Africa/Lusaka';
        const time = new Date().toLocaleString('en-US', {
            timeZone,
            hour12: true,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        });

        const reportLines = [
            `🗑️ 𝐃𝐞𝐥𝐞𝐭𝐞𝐝 𝐁𝐲 : @${deletedTag}`,
            `👤 𝐒𝐞𝐧𝐝𝐞𝐫     : @${senderDigits}`,
            `📱 𝐍𝐮𝐦𝐛𝐞𝐫     : ${sender || senderDigits}`,
            `🕒 𝐓𝐢𝐦𝐞       : ${time}`
        ];

        if (groupName) {
            reportLines.push(`👥 𝐆𝐫𝐨𝐮𝐩      : ${groupName}`);
        }
        if (original.content) {
            reportLines.push('');
            reportLines.push('💬 𝐃𝐞𝐥𝐞𝐭𝐞𝐝 𝐌𝐞𝐬𝐬𝐚𝐠𝐞 :');
            reportLines.push(original.content);
        }

        const mentions = [deletedBy, sender].filter(Boolean);
        await sock.sendMessage(ownerJid, {
            text: formatAntideleteBanner(reportLines, '🔰 𝐀𝐍𝐓𝐈𝐃𝐄𝐋𝐄𝐓𝐄 𝐑𝐄𝐏𝐎𝐑𝐓'),
            ...(mentions.length > 0 ? { mentions } : {})
        });

        let mediaSent = true;
        if (original.mediaType && original.mediaPath && fs.existsSync(original.mediaPath)) {
            const mediaCaption = formatAntideleteBanner([
                `𝐃𝐞𝐥𝐞𝐭𝐞𝐝 ${original.mediaType}`,
                `𝐅𝐫𝐨𝐦 : @${senderDigits}`
            ], '📎 𝐃𝐄𝐋𝐄𝐓𝐄𝐃 𝐌𝐄𝐃𝐈𝐀');

            const mediaOptions = {
                caption: mediaCaption,
                ...(sender ? { mentions: [sender] } : {})
            };

            try {
                switch (original.mediaType) {
                    case 'image':
                        await sock.sendMessage(ownerJid, {
                            image: { url: original.mediaPath },
                            ...mediaOptions
                        });
                        break;
                    case 'sticker':
                        await sock.sendMessage(ownerJid, {
                            sticker: { url: original.mediaPath }
                        });
                        break;
                    case 'video':
                        await sock.sendMessage(ownerJid, {
                            video: { url: original.mediaPath },
                            ...mediaOptions
                        });
                        break;
                    case 'audio':
                        await sock.sendMessage(ownerJid, {
                            audio: { url: original.mediaPath },
                            mimetype: 'audio/mpeg',
                            ptt: false
                        });
                        break;
                }
            } catch (err) {
                mediaSent = false;
                try {
                    await sock.sendMessage(ownerJid, {
                        text: formatAntideleteBanner([
                            '⚠️ 𝐌𝐞𝐝𝐢𝐚 𝐄𝐫𝐫𝐨𝐫',
                            `𝐄𝐫𝐫𝐨𝐫 𝐬𝐞𝐧𝐝𝐢𝐧𝐠 𝐦𝐞𝐝𝐢𝐚 : ${err?.message || err}`
                        ], '⚠️ 𝐀𝐍𝐓𝐈𝐃𝐄𝐋𝐄𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
                    });
                } catch (_) {}
            }

            if (mediaSent) {
                await safeUnlink(original.mediaPath);
            }
        }

        if (mediaSent) {
            messageStore.delete(messageId);
        }
    } catch (err) {
        console.error('[ANTIDELETE] handleMessageRevocation error:', err?.message || err);
    }
}

module.exports = {
    handleAntideleteCommand,
    handleMessageRevocation,
    storeMessage
};
