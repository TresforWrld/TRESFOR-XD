/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/broadcast.js
 * Description : Allows bot owner and sudo users to broadcast messages to
 *               multiple inboxes, groups, and WhatsApp status.
 * ============================================================================ */

const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

async function downloadMediaBuffer(mediaObj, mediaType) {
    const stream = await downloadContentFromMessage(mediaObj, mediaType);
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

function extractDigits(jid = '') {
    return String(jid || '').split('@')[0].split(':')[0].replace(/\D+/g, '');
}

async function isAuthorizedBroadcaster(sock, chatId, message) {
    if (message?.key?.fromMe) return true;

    const candidateIds = [
        message?.key?.participant,
        message?.key?.participantPn,
        message?.participant,
        message?.key?.remoteJid,
        chatId
    ].filter(Boolean);

    for (const jid of candidateIds) {
        try {
            if (await isOwnerOrSudo(jid, sock, chatId)) {
                return true;
            }
        } catch (_) {}
    }

    const ownerNum = extractDigits(settings?.ownerNumber || settings?.botOwner || '');
    if (ownerNum) {
        for (const jid of candidateIds) {
            const digits = extractDigits(jid);
            if (digits && (digits === ownerNum || digits.endsWith(ownerNum) || ownerNum.endsWith(digits))) {
                return true;
            }
        }
    }

    return false;
}

async function collectTargets(sock, scope = 'all') {
    const targets = {
        inboxes: [],
        groups: [],
        includeStatus: false
    };

    const mode = String(scope || 'all').toLowerCase();
    targets.includeStatus = mode === 'all' || mode === 'status' || mode === 'all+status';

    if (typeof sock?.groupFetchAllParticipating === 'function' && (mode === 'all' || mode === 'groups' || targets.includeStatus)) {
        try {
            const groupsMap = await sock.groupFetchAllParticipating();
            const groupIds = Object.keys(groupsMap || {}).filter((id) => id.endsWith('@g.us'));
            if (mode === 'all' || mode === 'groups') {
                targets.groups.push(...groupIds);
            }
        } catch (err) {
            console.warn('[BROADCAST] groupFetchAllParticipating error:', err?.message || err);
        }
    }

    const contactStore = sock?.store?.contacts || sock?.contacts || {};
    const chatStore = sock?.store?.chats || {};

    const rawChats = Array.isArray(chatStore)
        ? chatStore.map((c) => c?.id).filter(Boolean)
        : Object.keys(chatStore || {});

    const candidateJids = new Set([
        ...Object.keys(contactStore || {}),
        ...rawChats
    ]);

    const botNumber = extractDigits(sock?.user?.id || '');

    for (const jid of candidateJids) {
        if (!jid || typeof jid !== 'string') continue;
        if (jid === 'status@broadcast' || jid.endsWith('@g.us') || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) {
            continue;
        }
        if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) continue;

        const num = extractDigits(jid);
        if (botNumber && num && num === botNumber) continue;

        if (mode === 'all' || mode === 'inboxes' || mode === 'inbox' || mode === 'dm' || mode === 'dms' || targets.includeStatus) {
            targets.inboxes.push(jid);
        }
    }

    targets.inboxes = [...new Set(targets.inboxes)];
    targets.groups = [...new Set(targets.groups)];
    return targets;
}

async function buildBroadcastContent(quotedMsg, textBody) {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const header = textBody ? `📣 *${brand} Broadcast*\n\n${textBody}` : `📣 *${brand} Broadcast*`;

    if (quotedMsg?.imageMessage) {
        const buffer = await downloadMediaBuffer(quotedMsg.imageMessage, 'image');
        return {
            image: buffer,
            caption: quotedMsg.imageMessage.caption
                ? `${header}\n\n${quotedMsg.imageMessage.caption}`
                : header
        };
    }

    if (quotedMsg?.videoMessage) {
        const buffer = await downloadMediaBuffer(quotedMsg.videoMessage, 'video');
        return {
            video: buffer,
            mimetype: quotedMsg.videoMessage.mimetype || 'video/mp4',
            caption: quotedMsg.videoMessage.caption
                ? `${header}\n\n${quotedMsg.videoMessage.caption}`
                : header
        };
    }

    if (quotedMsg?.audioMessage) {
        const buffer = await downloadMediaBuffer(quotedMsg.audioMessage, 'audio');
        return {
            audio: buffer,
            mimetype: quotedMsg.audioMessage.mimetype || 'audio/mp4',
            ptt: Boolean(quotedMsg.audioMessage.ptt)
        };
    }

    if (!textBody) return null;
    return { text: header };
}

async function broadcastCommand(sock, chatId, message, rawArgsText = '') {
    try {
        if (!sock || !chatId || !message?.key) return;

        console.log(`[BROADCAST] Triggered in ${chatId} with args: "${rawArgsText}"`);

        const allowed = await isAuthorizedBroadcaster(sock, chatId, message);
        if (!allowed) {
            await sock.sendMessage(
                chatId,
                { text: '❌ Only the bot owner or sudo users can use *.broadcast*.' },
                { quoted: message }
            );
            return;
        }

        const tokens = String(rawArgsText || '').trim().split(/\s+/).filter(Boolean);
        const validScopes = ['all', 'inboxes', 'inbox', 'dm', 'dms', 'groups', 'gc', 'status'];
        let scope = 'all';
        let messageText = tokens.join(' ');

        if (tokens.length && validScopes.includes(tokens[0].toLowerCase())) {
            scope = tokens[0].toLowerCase();
            messageText = tokens.slice(1).join(' ');
        }

        const quotedMsg =
            message.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
            message.message?.imageMessage?.contextInfo?.quotedMessage ||
            message.message?.videoMessage?.contextInfo?.quotedMessage ||
            null;

        const payload = await buildBroadcastContent(quotedMsg, messageText);

        if (!payload) {
            await sock.sendMessage(
                chatId,
                {
                    text: '❌ Provide a broadcast message or reply to media.\n\nUsage:\n*.broadcast <message>*\n*.broadcast inboxes <message>*\n*.broadcast groups <message>*\n*.broadcast status <message>*'
                },
                { quoted: message }
            );
            return;
        }

        const targets = await collectTargets(sock, scope);
        const chatRecipients =
            scope === 'inboxes' || scope === 'inbox' || scope === 'dm' || scope === 'dms'
                ? targets.inboxes
                : scope === 'groups' || scope === 'gc'
                    ? targets.groups
                    : scope === 'status'
                        ? []
                        : [...targets.inboxes, ...targets.groups];

        let sentCount = 0;
        let failedCount = 0;

        for (const jid of chatRecipients) {
            try {
                await sock.sendMessage(jid, payload);
                sentCount += 1;
                await new Promise((r) => setTimeout(r, 350));
            } catch (_) {
                failedCount += 1;
            }
        }

        let statusPosted = false;
        if (targets.includeStatus) {
            const statusRecipients = targets.inboxes.filter((j) => j.endsWith('@s.whatsapp.net'));
            try {
                const statusOpts = statusRecipients.length ? { statusJidList: statusRecipients } : {};
                if (payload.text) {
                    await sock.sendMessage('status@broadcast', { text: payload.text }, statusOpts);
                    statusPosted = true;
                } else if (payload.image) {
                    await sock.sendMessage('status@broadcast', {
                        image: payload.image,
                        caption: payload.caption || ''
                    }, statusOpts);
                    statusPosted = true;
                } else if (payload.video) {
                    await sock.sendMessage('status@broadcast', {
                        video: payload.video,
                        mimetype: payload.mimetype || 'video/mp4',
                        caption: payload.caption || ''
                    }, statusOpts);
                    statusPosted = true;
                }
            } catch (stErr) {
                console.warn('[BROADCAST] Status post failed:', stErr?.message || stErr);
                failedCount += 1;
            }
        }

        await sock.sendMessage(
            chatId,
            {
                text: `✅ *Broadcast Complete*\n• Scope: *${scope}*\n• Delivered chats: *${sentCount}*\n• Status posted: *${statusPosted ? 'Yes' : 'No'}*\n• Failed: *${failedCount}*`
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[BROADCAST] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: `❌ Broadcast failed: ${err?.message || 'Unknown error'}` },
            { quoted: message }
        );
    }
}

module.exports = broadcastCommand;
