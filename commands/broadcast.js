/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/broadcast.js
 * Description : Allows bot owner and sudo users to broadcast text and images
 *               with a live self-editing progress card and percentage counter.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

function getBrand() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function buildFrame(tag, lines = []) {
    const brand = getBrand();
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ ❄️🌹${brand}🌹❄️`,
        `┃ ${tag}`,
        '┗━━━━━━━━━━━━━❥❥❥',
        '',
        body,
        '',
        '━━━━━━━━━━━━━━━━━━━━',
        '',
        '✩ Brought to you by ANICADE Tech',
        '',
        `🚘 ❄️🌹${brand}🌹❄️`
    ].join('\n').trim();
}

function buildProgressBar(pct) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    const filled = Math.round(clamped / 10);
    return `${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)}`;
}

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

function getFallbackBroadcastImage() {
    const candidates = [
        settings?.broadcastImage,
        path.join(__dirname, '../assets/broadcast_image.jpg'),
        path.join(__dirname, '../assets/bot_image.jpg')
    ].filter(Boolean);

    for (const imgPath of candidates) {
        try {
            if (fs.existsSync(imgPath)) {
                return fs.readFileSync(imgPath);
            }
        } catch (_) {}
    }
    return null;
}

async function buildBroadcastContent(message, quotedMsg, textBody) {
    const brand = getBrand();
    const headerLines = [
        '📡 *OFFICIAL BROADCAST*',
        `✩ From : ${brand}`,
        ''
    ];
    if (textBody) {
        headerLines.push(textBody);
    }
    const baseHeader = headerLines.join('\n').trim();

    const directImage = message?.message?.imageMessage;
    const targetImage = quotedMsg?.imageMessage || directImage;

    if (targetImage) {
        const buffer = await downloadMediaBuffer(targetImage, 'image');
        const mediaCaption = targetImage.caption ? `\n\n${targetImage.caption}` : '';
        return {
            image: buffer,
            caption: `${baseHeader}${mediaCaption}`.trim()
        };
    }

    if (quotedMsg?.videoMessage) {
        const buffer = await downloadMediaBuffer(quotedMsg.videoMessage, 'video');
        const mediaCaption = quotedMsg.videoMessage.caption ? `\n\n${quotedMsg.videoMessage.caption}` : '';
        return {
            video: buffer,
            mimetype: quotedMsg.videoMessage.mimetype || 'video/mp4',
            caption: `${baseHeader}${mediaCaption}`.trim()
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

    const defaultImg = getFallbackBroadcastImage();
    if (defaultImg) {
        return {
            image: defaultImg,
            caption: baseHeader
        };
    }

    return { text: baseHeader };
}

function formatProgressText(scope, processed, total, sentCount, failedCount, statusLabel = 'Sending...', done = false) {
    const pct = total > 0 ? Math.round((processed / total) * 100) : 100;
    const bar = buildProgressBar(pct);
    const tag = done ? '✅ 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐃𝐎𝐍𝐄' : '📡 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐏𝐑𝐎𝐆𝐑𝐄𝐒𝐒';

    return buildFrame(tag, [
        `Status     : ${statusLabel}`,
        `Scope      : ${scope}`,
        `Progress   : ${bar} *${pct}%* (${processed}/${total})`,
        `Delivered  : ${sentCount}`,
        `Failed     : ${failedCount}`
    ]);
}

async function updateProgressMessage(sock, chatId, progressMsg, text) {
    if (!progressMsg?.key) return;
    try {
        await sock.sendMessage(chatId, {
            text,
            edit: progressMsg.key
        });
    } catch (_) {}
}

async function broadcastCommand(sock, chatId, message, rawArgsText = '') {
    try {
        if (!sock || !chatId || !message?.key) return;

        const allowed = await isAuthorizedBroadcaster(sock, chatId, message);
        if (!allowed) {
            await sock.sendMessage(
                chatId,
                {
                    text: buildFrame('🔒 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃', [
                        'Only the bot owner or sudo users can run *.broadcast*.'
                    ])
                },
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

        const payload = await buildBroadcastContent(message, quotedMsg, messageText);

        if (!payload) {
            await sock.sendMessage(
                chatId,
                {
                    text: buildFrame('📡 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐔𝐒𝐀𝐆𝐄', [
                        'Provide a message or reply to an image/media.',
                        '*.broadcast <message>*',
                        '*.broadcast inboxes <message>*',
                        '*.broadcast groups <message>*',
                        '*.broadcast status <message>*'
                    ])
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

        const totalSteps = chatRecipients.length + (targets.includeStatus ? 1 : 0);
        let processed = 0;
        let sentCount = 0;
        let failedCount = 0;

        const progressMsg = await sock.sendMessage(
            chatId,
            {
                text: formatProgressText(scope, 0, Math.max(totalSteps, 1), 0, 0, 'Starting broadcast...', false)
            },
            { quoted: message }
        );

        for (const jid of chatRecipients) {
            try {
                await sock.sendMessage(jid, payload);
                sentCount += 1;
            } catch (_) {
                failedCount += 1;
            }
            processed += 1;
            await updateProgressMessage(
                sock,
                chatId,
                progressMsg,
                formatProgressText(scope, processed, Math.max(totalSteps, 1), sentCount, failedCount, 'Dispatching messages...', false)
            );
            await new Promise((r) => setTimeout(r, 350));
        }

        let statusPosted = false;
        if (targets.includeStatus) {
            const statusRecipients = targets.inboxes.filter((j) => j.endsWith('@s.whatsapp.net'));
            try {
                const statusOpts = statusRecipients.length ? { statusJidList: statusRecipients } : {};
                if (payload.text) {
                    await sock.sendMessage('status@broadcast', { text: payload.text }, statusOpts);
                    statusPosted = true;
                    sentCount += 1;
                } else if (payload.image) {
                    await sock.sendMessage('status@broadcast', {
                        image: payload.image,
                        caption: payload.caption || ''
                    }, statusOpts);
                    statusPosted = true;
                    sentCount += 1;
                } else if (payload.video) {
                    await sock.sendMessage('status@broadcast', {
                        video: payload.video,
                        mimetype: payload.mimetype || 'video/mp4',
                        caption: payload.caption || ''
                    }, statusOpts);
                    statusPosted = true;
                    sentCount += 1;
                }
            } catch (stErr) {
                console.warn('[BROADCAST] Status post failed:', stErr?.message || stErr);
                failedCount += 1;
            }
            processed += 1;
        }

        const finalText = buildFrame('✅ 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐂𝐎𝐌𝐏𝐋𝐄𝐓𝐄', [
            `Scope       : ${scope}`,
            `Progress    : ${buildProgressBar(100)} *100%* (${processed}/${Math.max(totalSteps, 1)})`,
            `Delivered   : ${sentCount}`,
            `Status Post : ${statusPosted ? 'Yes' : 'No'}`,
            `Failed      : ${failedCount}`
        ]);

        if (progressMsg?.key) {
            await updateProgressMessage(sock, chatId, progressMsg, finalText);
        } else {
            await sock.sendMessage(chatId, { text: finalText }, { quoted: message });
        }
    } catch (err) {
        console.error('[BROADCAST] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            {
                text: buildFrame('❌ 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐄𝐑𝐑𝐎𝐑', [
                    err?.message || 'Broadcast failed.'
                ])
            },
            { quoted: message }
        );
    }
}

module.exports = broadcastCommand;
