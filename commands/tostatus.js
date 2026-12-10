/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/tostatus.js
 * Description : Posts quoted/attached image, video, audio, or text to
 *               WhatsApp Status with TRESFOR-XD card feedback.
 * ============================================================================ */

const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');
const { formatCard, formatError } = require('../lib/uiFormat');

function extractDigits(jid = '') {
    return String(jid || '').split('@')[0].split(':')[0].replace(/\D+/g, '');
}

async function isAuthorized(sock, chatId, message) {
    if (message?.key?.fromMe) return true;
    const candidates = [
        message?.key?.participant,
        message?.key?.participantPn,
        message?.participant,
        message?.key?.remoteJid,
        chatId
    ].filter(Boolean);

    for (const jid of candidates) {
        try {
            if (await isOwnerOrSudo(jid, sock, chatId)) return true;
        } catch (_) {}
    }

    const ownerNum = extractDigits(settings?.ownerNumber || settings?.botOwner || '');
    if (ownerNum) {
        for (const jid of candidates) {
            const digits = extractDigits(jid);
            if (digits && (digits === ownerNum || digits.endsWith(ownerNum) || ownerNum.endsWith(digits))) {
                return true;
            }
        }
    }
    return false;
}

async function downloadMediaBuffer(mediaObj, mediaType) {
    const stream = await downloadContentFromMessage(mediaObj, mediaType);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
}

function getStatusRecipients(sock) {
    const contacts = sock?.store?.contacts || sock?.contacts || {};
    const botNum = extractDigits(sock?.user?.id || '');
    return Object.keys(contacts).filter((jid) => {
        if (!jid || !jid.endsWith('@s.whatsapp.net')) return false;
        const digits = extractDigits(jid);
        return !botNum || digits !== botNum;
    });
}

async function toStatusCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        if (!(await isAuthorized(sock, chatId, message))) {
            await sock.sendMessage(
                chatId,
                { text: formatError('🔒 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃', 'Only the bot owner or sudo users can post status.') },
                { quoted: message }
            );
            return;
        }

        const rawArgs = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
        const m = message.message || {};
        const quoted =
            m.extendedTextMessage?.contextInfo?.quotedMessage ||
            m.imageMessage?.contextInfo?.quotedMessage ||
            m.videoMessage?.contextInfo?.quotedMessage ||
            null;

        const statusJidList = getStatusRecipients(sock);
        const statusOpts = statusJidList.length ? { statusJidList } : {};

        const imgObj = quoted?.imageMessage || m.imageMessage;
        const vidObj = quoted?.videoMessage || m.videoMessage;
        const audObj = quoted?.audioMessage;

        let typeLabel = 'Text';

        if (imgObj) {
            const buffer = await downloadMediaBuffer(imgObj, 'image');
            const caption = rawArgs || imgObj.caption || '';
            await sock.sendMessage('status@broadcast', { image: buffer, caption }, statusOpts);
            typeLabel = 'Image';
        } else if (vidObj) {
            const buffer = await downloadMediaBuffer(vidObj, 'video');
            const caption = rawArgs || vidObj.caption || '';
            await sock.sendMessage('status@broadcast', {
                video: buffer,
                mimetype: vidObj.mimetype || 'video/mp4',
                caption
            }, statusOpts);
            typeLabel = 'Video';
        } else if (audObj) {
            const buffer = await downloadMediaBuffer(audObj, 'audio');
            await sock.sendMessage('status@broadcast', {
                audio: buffer,
                mimetype: audObj.mimetype || 'audio/mp4',
                ptt: Boolean(audObj.ptt)
            }, statusOpts);
            typeLabel = 'Audio';
        } else {
            const textBody =
                rawArgs ||
                quoted?.conversation ||
                quoted?.extendedTextMessage?.text ||
                '';

            if (!textBody) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatCard('📲 𝐓𝐎𝐒𝐓𝐀𝐓𝐔𝐒 𝐆𝐔𝐈𝐃𝐄', [
                            '*.tostatus <text>*',
                            'Reply or attach an *image/video/audio* with *.tostatus [caption]*'
                        ], { includeFooterEmoji: false })
                    },
                    { quoted: message }
                );
                return;
            }

            await sock.sendMessage('status@broadcast', {
                text: textBody,
                backgroundColor: '#1E1E2E',
                font: 1
            }, statusOpts);
            typeLabel = 'Text';
        }

        await sock.sendMessage(
            chatId,
            {
                text: formatCard('✅ 𝐒𝐓𝐀𝐓𝐔𝐒 𝐏𝐎𝐒𝐓𝐄𝐃', [
                    `Type       : ${typeLabel}`,
                    `Recipients : ${statusJidList.length || 'Default list'}`
                ], { includeFooterEmoji: false })
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[TOSTATUS] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐓𝐎𝐒𝐓𝐀𝐓𝐔𝐒 𝐄𝐑𝐑𝐎𝐑', err?.message || 'Failed to post to status.') },
            { quoted: message }
        );
    }
}

module.exports = toStatusCommand;
