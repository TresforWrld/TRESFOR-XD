/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/save.js
 * Description : Caches incoming statuses and saves a replied status, phone-number
 *               status, mentioned status, or latest cached status.
 * ============================================================================ */

const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

const STATUS_HISTORY = [];
const MAX_STATUS_HISTORY = 100;

function normalizeDigits(val = '') {
    return String(val || '').replace(/\D+/g, '');
}

function getStatusAuthorDigits(msg) {
    const rawJid = msg?.key?.participant || msg?.participant || '';
    const base = rawJid.split('@')[0].split(':')[0];
    return normalizeDigits(base);
}

function cacheStatusMessage(message) {
    try {
        if (!message?.key?.id || message?.key?.remoteJid !== 'status@broadcast') return;
        if (!message.message) return;

        const existingIndex = STATUS_HISTORY.findIndex((m) => m.key?.id === message.key.id);
        if (existingIndex !== -1) {
            STATUS_HISTORY.splice(existingIndex, 1);
        }

        STATUS_HISTORY.unshift(message);
        if (STATUS_HISTORY.length > MAX_STATUS_HISTORY) {
            STATUS_HISTORY.length = MAX_STATUS_HISTORY;
        }
    } catch (_) {}
}

async function downloadBufferFromMedia(mediaObj, mediaType) {
    const stream = await downloadContentFromMessage(mediaObj, mediaType);
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

async function sendStatusPayload(sock, chatId, targetMsg, quoteMsg) {
    const msgContent = targetMsg?.message;
    if (!msgContent) return false;

    const senderJid = targetMsg?.key?.participant || targetMsg?.participant || '';
    const senderDigits = getStatusAuthorDigits(targetMsg);
    const senderLabel = senderDigits ? `+${senderDigits}` : 'Status';

    if (msgContent.imageMessage) {
        const buf = await downloadBufferFromMedia(msgContent.imageMessage, 'image');
        const cap = [
            msgContent.imageMessage.caption || '',
            `📥 Saved status from ${senderLabel}`
        ].filter(Boolean).join('\n\n');

        await sock.sendMessage(
            chatId,
            { image: buf, caption: cap },
            { quoted: quoteMsg }
        );
        return true;
    }

    if (msgContent.videoMessage) {
        const buf = await downloadBufferFromMedia(msgContent.videoMessage, 'video');
        const cap = [
            msgContent.videoMessage.caption || '',
            `📥 Saved status from ${senderLabel}`
        ].filter(Boolean).join('\n\n');

        await sock.sendMessage(
            chatId,
            { video: buf, mimetype: msgContent.videoMessage.mimetype || 'video/mp4', caption: cap },
            { quoted: quoteMsg }
        );
        return true;
    }

    if (msgContent.audioMessage) {
        const buf = await downloadBufferFromMedia(msgContent.audioMessage, 'audio');
        await sock.sendMessage(
            chatId,
            {
                audio: buf,
                mimetype: msgContent.audioMessage.mimetype || 'audio/mp4',
                ptt: Boolean(msgContent.audioMessage.ptt)
            },
            { quoted: quoteMsg }
        );
        return true;
    }

    const textBody =
        msgContent.conversation ||
        msgContent.extendedTextMessage?.text ||
        '';

    if (textBody) {
        await sock.sendMessage(
            chatId,
            {
                text: `📥 *Saved Status* (${senderLabel}):\n\n${textBody}`
            },
            { quoted: quoteMsg }
        );
        return true;
    }

    return false;
}

async function saveStatusCommand(sock, chatId, message, argText = '') {
    try {
        if (!sock || !chatId || !message?.key) return;

        // 1. Direct reply to a status or media message
        const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        if (quoted) {
            const sent = await sendStatusPayload(sock, chatId, { message: quoted, key: message.key }, message);
            if (sent) return;
        }

        const mentionedJids = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const cleanArg = String(argText || '').trim();
        const lowerArg = cleanArg.toLowerCase();

        // 2. Mentioned user or phone number lookup
        const targetDigitsList = [];
        for (const jid of mentionedJids) {
            const d = normalizeDigits(String(jid).split('@')[0].split(':')[0]);
            if (d) targetDigitsList.push(d);
        }
        const argDigits = normalizeDigits(cleanArg);
        if (argDigits.length >= 6) {
            targetDigitsList.push(argDigits);
        }

        if (targetDigitsList.length > 0) {
            const matchedStatus = STATUS_HISTORY.find((item) => {
                const authorDigits = getStatusAuthorDigits(item);
                return targetDigitsList.some(
                    (target) =>
                        authorDigits === target ||
                        authorDigits.endsWith(target) ||
                        target.endsWith(authorDigits)
                );
            });

            if (matchedStatus) {
                const savedByTarget = await sendStatusPayload(sock, chatId, matchedStatus, message);
                if (savedByTarget) return;
            }

            await sock.sendMessage(
                chatId,
                {
                    text: `⚠️ No viewable status cached yet for *+${targetDigitsList[0]}* (make sure that contact has granted status access and posted a status while the bot is active).`
                },
                { quoted: message }
            );
            return;
        }

        if (!STATUS_HISTORY.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: '⚠️ Reply to a status with *.save*, or pass a phone number like *.save 260971234567* once statuses arrive.'
                },
                { quoted: message }
            );
            return;
        }

        if (lowerArg === 'list') {
            const lines = STATUS_HISTORY.slice(0, 15).map((item, idx) => {
                const who = getStatusAuthorDigits(item) || 'Unknown';
                const kind = item.message?.videoMessage
                    ? 'Video'
                    : item.message?.imageMessage
                        ? 'Image'
                        : item.message?.audioMessage
                            ? 'Audio'
                            : 'Text';
                return `${idx + 1}. [${kind}] +${who}`;
            });
            await sock.sendMessage(
                chatId,
                {
                    text: `📌 *Viewable Cached Statuses* (use *.save <number>* or *.save <phone>*):\n\n${lines.join('\n')}`
                },
                { quoted: message }
            );
            return;
        }

        let pickIndex = 0;
        const parsedNum = parseInt(lowerArg, 10);
        if (!Number.isNaN(parsedNum) && parsedNum >= 1 && parsedNum <= STATUS_HISTORY.length) {
            pickIndex = parsedNum - 1;
        }

        const chosen = STATUS_HISTORY[pickIndex];
        const saved = await sendStatusPayload(sock, chatId, chosen, message);
        if (!saved) {
            await sock.sendMessage(
                chatId,
                { text: '❌ Could not save that status type.' },
                { quoted: message }
            );
        }
    } catch (err) {
        console.error('[SAVE] Status saver error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: '❌ Failed to save status.' },
            { quoted: message }
        );
    }
}

module.exports = {
    cacheStatusMessage,
    saveStatusCommand
};
