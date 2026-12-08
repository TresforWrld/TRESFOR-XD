/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/hidetag.js
 * Description : Silently tags non-admin group members on text or quoted
 *               media/document messages in TRESFOR-XD banner style.
 * ============================================================================ */

const isAdmin = require('../lib/isAdmin');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');
const settings = require('../settings');

const TEMP_DIR = path.join(__dirname, '../temp/');

function formatHideTagBanner(lines, headerTag = '👻 𝐇𝐈𝐃𝐄𝐓𝐀𝐆') {
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function ensureTempDir() {
    if (!fs.existsSync(TEMP_DIR)) {
        fs.mkdirSync(TEMP_DIR, { recursive: true });
    }
}

function cleanupTempFile(filePath, delayMs = 8000) {
    if (!filePath) return;
    const timer = setTimeout(() => {
        try {
            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } catch {}
    }, delayMs);
    if (typeof timer.unref === 'function') timer.unref();
}

function getExtensionForMedia(mediaType, filename = '') {
    const extFromName = path.extname(filename || '');
    if (extFromName) return extFromName;
    if (mediaType === 'image') return '.jpg';
    if (mediaType === 'video') return '.mp4';
    return '.bin';
}

async function downloadMediaToTemp(mediaMsg, mediaType, filename = '') {
    ensureTempDir();
    const stream = await downloadContentFromMessage(mediaMsg, mediaType);
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const buffer = Buffer.concat(chunks);
    const ext = getExtensionForMedia(mediaType, filename);
    const filePath = path.join(TEMP_DIR, `ht_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`);
    fs.writeFileSync(filePath, buffer);
    return filePath;
}

function resolveParticipantJid(participant) {
    if (!participant) return '';
    if (typeof participant === 'string') return participant.trim();
    return String(participant.id || participant.jid || participant.lid || '').trim();
}

async function hideTagCommand(sock, chatId, senderId, messageText, replyMessage, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    let tempFileToCleanup = '';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Group Check ---
        if (!String(chatId).endsWith('@g.us')) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatHideTagBanner([
                        '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩𝐬.'
                    ], '⚠️ 𝐇𝐈𝐃𝐄𝐓𝐀𝐆 𝐈𝐍𝐅𝐎')
                },
                { quoted: message }
            );
            return;
        }

        // --- Admin Check ---
        const actorJid = senderId || message.key.participant || message.key.remoteJid;
        const adminCheck = typeof isAdmin === 'function'
            ? await isAdmin(sock, chatId, actorJid)
            : (typeof isAdmin?.isAdmin === 'function' ? await isAdmin.isAdmin(sock, chatId, actorJid) : {});

        const isBotAdmin = Boolean(adminCheck?.isBotAdmin);
        const isSenderAdmin = Boolean(adminCheck?.isSenderAdmin);

        if (!isBotAdmin) {
            await sock.sendMessage(
                chatId,
                { text: 'Please make the bot an admin first.' },
                { quoted: message }
            );
            return;
        }

        if (!isSenderAdmin) {
            await sock.sendMessage(
                chatId,
                { text: 'Only admins can use the .hidetag command.' },
                { quoted: message }
            );
            return;
        }

        // --- Collect Non-Admin Members ---
        const groupMetadata = await sock.groupMetadata(chatId);
        const participants = Array.isArray(groupMetadata?.participants) ? groupMetadata.participants : [];
        const nonAdmins = [...new Set(
            participants
                .filter((p) => !p?.admin)
                .map(resolveParticipantJid)
                .filter(Boolean)
        )];

        const customText = typeof messageText === 'string' ? messageText.trim() : '';
        const quoted = replyMessage?.message || replyMessage;

        // --- Quoted Message Hidetag ---
        if (quoted) {
            let content = null;

            if (quoted.imageMessage) {
                tempFileToCleanup = await downloadMediaToTemp(quoted.imageMessage, 'image');
                const caption = customText || quoted.imageMessage.caption || formatHideTagBanner([
                    '👻 𝐇𝐢𝐝𝐝𝐞𝐧 𝐌𝐞𝐧𝐭𝐢𝐨𝐧',
                    `𝐓𝐚𝐠𝐠𝐞𝐝 : ${nonAdmins.length} 𝐦𝐞𝐦𝐛𝐞𝐫(𝐬)`,
                    `𝐁𝐲     : ${botName}`
                ], '👻 𝐇𝐈𝐃𝐄𝐓𝐀𝐆');
                content = {
                    image: { url: tempFileToCleanup },
                    caption,
                    mentions: nonAdmins
                };
            } else if (quoted.videoMessage) {
                tempFileToCleanup = await downloadMediaToTemp(quoted.videoMessage, 'video');
                const caption = customText || quoted.videoMessage.caption || formatHideTagBanner([
                    '👻 𝐇𝐢𝐝𝐝𝐞𝐧 𝐌𝐞𝐧𝐭𝐢𝐨𝐧',
                    `𝐓𝐚𝐠𝐠𝐞𝐝 : ${nonAdmins.length} 𝐦𝐞𝐦𝐛𝐞𝐫(𝐬)`,
                    `𝐁𝐲     : ${botName}`
                ], '👻 𝐇𝐈𝐃𝐄𝐓𝐀𝐆');
                content = {
                    video: { url: tempFileToCleanup },
                    caption,
                    mentions: nonAdmins
                };
            } else if (quoted.documentMessage) {
                const docName = quoted.documentMessage.fileName || 'document';
                tempFileToCleanup = await downloadMediaToTemp(quoted.documentMessage, 'document', docName);
                const caption = customText || formatHideTagBanner([
                    '👻 𝐇𝐢𝐝𝐝𝐞𝐧 𝐌𝐞𝐧𝐭𝐢𝐨𝐧',
                    `𝐅𝐢𝐥𝐞   : ${docName}`,
                    `𝐁𝐲     : ${botName}`
                ], '👻 𝐇𝐈𝐃𝐄𝐓𝐀𝐆');
                content = {
                    document: { url: tempFileToCleanup },
                    fileName: docName,
                    mimetype: quoted.documentMessage.mimetype || 'application/octet-stream',
                    caption,
                    mentions: nonAdmins
                };
            } else if (typeof quoted.conversation === 'string' || quoted.extendedTextMessage?.text) {
                const quotedText = quoted.conversation || quoted.extendedTextMessage?.text || '';
                const textBody = customText || quotedText;
                content = {
                    text: formatHideTagBanner([
                        textBody,
                        '',
                        `𝐓𝐚𝐠𝐠𝐞𝐝 : ${nonAdmins.length} 𝐦𝐞𝐦𝐛𝐞𝐫(𝐬)`,
                        `𝐁𝐲     : ${botName}`
                    ], '👻 𝐇𝐈𝐃𝐄𝐓𝐀𝐆'),
                    mentions: nonAdmins
                };
            }

            if (content) {
                await sock.sendMessage(chatId, content);
                return;
            }
        }

        // --- Direct Text Hidetag ---
        const bodyLine = customText || '𝐓𝐚𝐠𝐠𝐞𝐝 𝐦𝐞𝐦𝐛𝐞𝐫𝐬 (𝐞𝐱𝐜𝐥𝐮𝐝𝐢𝐧𝐠 𝐚𝐝𝐦𝐢𝐧𝐬).';
        await sock.sendMessage(chatId, {
            text: formatHideTagBanner([
                bodyLine,
                '',
                `𝐓𝐚𝐠𝐠𝐞𝐝 : ${nonAdmins.length} 𝐦𝐞𝐦𝐛𝐞𝐫(𝐬)`,
                `𝐁𝐲     : ${botName}`
            ], '👻 𝐇𝐈𝐃𝐄𝐓𝐀𝐆'),
            mentions: nonAdmins
        });
    } catch (error) {
        console.error('[HIDETAG] Error in hidetag command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatHideTagBanner([
                        '❌ 𝐇𝐢𝐝𝐞𝐭𝐚𝐠 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐀𝐧 𝐞𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝 𝐰𝐡𝐢𝐥𝐞 𝐬𝐞𝐧𝐝𝐢𝐧𝐠 𝐭𝐡𝐞 𝐡𝐢𝐝𝐞𝐭𝐚𝐠.'
                    ], '⚠️ 𝐇𝐈𝐃𝐄𝐓𝐀𝐆 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[HIDETAG] Error reply failed:', sendErr?.message || sendErr);
        }
    } finally {
        cleanupTempFile(tempFileToCleanup);
    }
}

module.exports = hideTagCommand;
