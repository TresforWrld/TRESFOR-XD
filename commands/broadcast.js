/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/broadcast.js
 * Description : Broadcasts text or attached images across DMs, groups, and
 *               WhatsApp status with live editing progress %, stop control,
 *               interactive target selection, silent admin @all tagging,
 *               and automatic relay to active mini-bot sessions.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');
const { getBrandName, formatCard, formatError } = require('../lib/uiFormat');
const { broadcastToMiniBots } = require('../lib/miniBotManager');

const DATA_DIR = path.join(process.cwd(), 'data');
const INCOMING_DM_FILE = path.join(DATA_DIR, 'incoming_dm_users.json');

const activeBroadcastSessions = new Map();
const pendingBroadcastPickers = new Map();
const PICKER_TTL_MS = 5 * 60 * 1000;

function ensureDataDir() {
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
}

function loadIncomingDmList() {
    try {
        if (!fs.existsSync(INCOMING_DM_FILE)) return [];
        const raw = JSON.parse(fs.readFileSync(INCOMING_DM_FILE, 'utf8'));
        return Array.isArray(raw) ? raw : [];
    } catch (_) {
        return [];
    }
}

function saveIncomingDmList(list) {
    try {
        ensureDataDir();
        fs.writeFileSync(INCOMING_DM_FILE, JSON.stringify([...new Set(list)], null, 2));
    } catch (_) {}
}

function recordIncomingDm(message) {
    try {
        if (!message?.key || message.key.fromMe) return;
        const jid = message.key.remoteJid || '';
        if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) {
            return;
        }
        if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) return;

        const current = loadIncomingDmList();
        if (!current.includes(jid)) {
            current.push(jid);
            saveIncomingDmList(current);
        }
    } catch (_) {}
}

function formatBcCard(tag, lines = []) {
    return formatCard(tag, lines, { includeFooterEmoji: false });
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

async function getGroupMapAndIds(sock) {
    if (typeof sock?.groupFetchAllParticipating !== 'function') {
        return { map: {}, ids: [] };
    }
    try {
        const map = await sock.groupFetchAllParticipating();
        const ids = Object.keys(map || {}).filter((id) => id.endsWith('@g.us'));
        return { map: map || {}, ids };
    } catch (err) {
        console.warn('[BROADCAST] groupFetchAllParticipating error:', err?.message || err);
        return { map: {}, ids: [] };
    }
}

function getAllKnownDmJids(sock, incomingOnly = false) {
    const incomingList = loadIncomingDmList();
    const botNumber = extractDigits(sock?.user?.id || '');

    const filterValidDm = (arr) => {
        const out = [];
        for (const jid of arr) {
            if (!jid || typeof jid !== 'string') continue;
            if (jid === 'status@broadcast' || jid.endsWith('@g.us') || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) {
                continue;
            }
            if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) continue;
            const num = extractDigits(jid);
            if (botNumber && num && num === botNumber) continue;
            out.push(jid);
        }
        return [...new Set(out)];
    };

    const incomingFiltered = filterValidDm(incomingList);
    if (incomingOnly) {
        return incomingFiltered;
    }

    const contactStore = sock?.store?.contacts || sock?.contacts || {};
    const chatStore = sock?.store?.chats || {};
    const rawChats = Array.isArray(chatStore)
        ? chatStore.map((c) => c?.id).filter(Boolean)
        : Object.keys(chatStore || {});

    const combined = filterValidDm([
        ...incomingFiltered,
        ...Object.keys(contactStore || {}),
        ...rawChats
    ]);

    const incomingSet = new Set(incomingFiltered);
    return [
        ...incomingFiltered,
        ...combined.filter((j) => !incomingSet.has(j))
    ];
}

async function collectTargets(sock, scope = 'default') {
    const mode = String(scope || 'default').toLowerCase();
    const { ids: groupIds } = await getGroupMapAndIds(sock);
    const incomingDms = getAllKnownDmJids(sock, true);
    const allDms = getAllKnownDmJids(sock, false);

    if (mode === 'groups' || mode === 'gc' || mode === 'group') {
        return {
            scopeLabel: 'groups',
            inboxes: [],
            groups: groupIds,
            includeStatus: false
        };
    }

    if (mode === 'status+groups' || mode === 'groups+status' || mode === 'status-groups' || mode === 'gc+status') {
        return {
            scopeLabel: 'status+groups',
            inboxes: incomingDms.length ? incomingDms : allDms,
            groups: groupIds,
            includeStatus: true
        };
    }

    if (mode === 'dm-incoming' || mode === 'incoming' || mode === 'replied' || mode === 'dm' || mode === 'dms') {
        return {
            scopeLabel: 'dm-incoming',
            inboxes: incomingDms,
            groups: [],
            includeStatus: false
        };
    }

    if (mode === 'status') {
        return {
            scopeLabel: 'status',
            inboxes: incomingDms.length ? incomingDms : allDms,
            groups: [],
            includeStatus: true
        };
    }

    // Default: all DM + status
    return {
        scopeLabel: 'dm+status',
        inboxes: allDms,
        groups: [],
        includeStatus: true
    };
}

function getRelayTextFromPayload(payload, fallbackText = '') {
    if (payload?.text) return payload.text;
    if (payload?.caption) return payload.caption;
    return fallbackText || 'Broadcast update from TRESFOR-XD';
}

async function buildBroadcastContent(message, quotedMsg, textBody) {
    const brand = getBrandName();
    const headerParts = ['📡 *BROADCAST MESSAGE*', `✩ Source : ${brand}`];
    if (textBody) {
        headerParts.push('', textBody);
    }
    const baseText = headerParts.join('\n').trim();

    const directImage = message?.message?.imageMessage;
    const targetImage = quotedMsg?.imageMessage || directImage;

    if (targetImage) {
        const buffer = await downloadMediaBuffer(targetImage, 'image');
        const extraCaption = targetImage.caption ? `\n\n${targetImage.caption}` : '';
        return {
            image: buffer,
            caption: `${baseText}${extraCaption}`.trim()
        };
    }

    if (quotedMsg?.videoMessage) {
        const buffer = await downloadMediaBuffer(quotedMsg.videoMessage, 'video');
        const extraCaption = quotedMsg.videoMessage.caption ? `\n\n${quotedMsg.videoMessage.caption}` : '';
        return {
            video: buffer,
            mimetype: quotedMsg.videoMessage.mimetype || 'video/mp4',
            caption: `${baseText}${extraCaption}`.trim()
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
    return { text: baseText };
}

function isBotAdminInGroup(sock, groupJid, groupMeta) {
    try {
        const meta = groupMeta?.[groupJid];
        const participants = Array.isArray(meta?.participants) ? meta.participants : [];
        const botJid = sock?.user?.id || '';
        const botLid = sock?.user?.lid || '';
        const botDigits = extractDigits(botJid);
        const botLidDigits = extractDigits(botLid);

        for (const p of participants) {
            const pId = p?.id || '';
            const pLid = p?.lid || '';
            const pDigits = extractDigits(pId);
            const pLidDigits = extractDigits(pLid);

            const isBot =
                (botJid && pId === botJid) ||
                (botLid && pLid === botLid) ||
                (botDigits && pDigits && botDigits === pDigits) ||
                (botLidDigits && pLidDigits && botLidDigits === pLidDigits);

            if (isBot && (p.admin === 'admin' || p.admin === 'superadmin')) {
                return participants.map((x) => x.id).filter(Boolean);
            }
        }
    } catch (_) {}
    return null;
}

async function sendToSingleTarget(sock, jid, payload, groupMeta) {
    if (jid.endsWith('@g.us')) {
        const mentionList = isBotAdminInGroup(sock, jid, groupMeta);
        const extra = mentionList && mentionList.length ? { mentions: mentionList } : {};

        if (payload.text) {
            await sock.sendMessage(jid, { text: payload.text, ...extra });
        } else if (payload.image) {
            await sock.sendMessage(jid, { image: payload.image, caption: payload.caption || '', ...extra });
        } else if (payload.video) {
            await sock.sendMessage(jid, {
                video: payload.video,
                mimetype: payload.mimetype || 'video/mp4',
                caption: payload.caption || '',
                ...extra
            });
        } else {
            await sock.sendMessage(jid, { ...payload, ...extra });
        }
        return;
    }

    await sock.sendMessage(jid, payload);
}

function formatProgressText(
    scopeLabel,
    processed,
    total,
    sentCount,
    failedCount,
    statusLabel = 'Sending...',
    done = false,
    stopped = false,
    miniSummary = null
) {
    const safeTotal = Math.max(total, 1);
    const pct = Math.round((processed / safeTotal) * 100);
    const bar = buildProgressBar(pct);
    const tag = stopped
        ? '🛑 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐒𝐓𝐎𝐏𝐏𝐄𝐃'
        : done
            ? '✅ 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐂𝐎𝐌𝐏𝐋𝐄𝐓𝐄'
            : '📡 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐏𝐑𝐎𝐆𝐑𝐄𝐒𝐒';

    const lines = [
        `Status     : ${statusLabel}`,
        `Scope      : ${scopeLabel}`,
        `Progress   : ${bar} *${pct}%* (${processed}/${safeTotal})`,
        `Delivered  : ${sentCount}`,
        `Failed     : ${failedCount}`
    ];

    if (miniSummary) {
        lines.push(`Mini Bots  : ${miniSummary.activeBotsUsed} active`);
        lines.push(`Mini Groups: ${miniSummary.deliveredGroups} sent`);
    }

    if (!done && !stopped) {
        lines.push('Stop       : Reply *stop* or run *.broadcast stop*');
    }

    return formatBcCard(tag, lines);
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

async function executeBroadcastRun(sock, chatId, message, scopeLabel, chatRecipients, includeStatus, payload, rawText = '') {
    const session = { stopRequested: false };
    activeBroadcastSessions.set(chatId, session);

    const { map: groupMeta } = await getGroupMapAndIds(sock);
    const totalSteps = chatRecipients.length + (includeStatus ? 1 : 0);
    let processed = 0;
    let sentCount = 0;
    let failedCount = 0;
    let wasStopped = false;

    const progressMsg = await sock.sendMessage(
        chatId,
        {
            text: formatProgressText(scopeLabel, 0, Math.max(totalSteps, 1), 0, 0, 'Starting broadcast...', false, false)
        },
        { quoted: message }
    );

    try {
        for (const jid of chatRecipients) {
            if (session.stopRequested) {
                wasStopped = true;
                break;
            }
            try {
                await sendToSingleTarget(sock, jid, payload, groupMeta);
                sentCount += 1;
            } catch (_) {
                failedCount += 1;
            }
            processed += 1;
            await updateProgressMessage(
                sock,
                chatId,
                progressMsg,
                formatProgressText(scopeLabel, processed, Math.max(totalSteps, 1), sentCount, failedCount, 'Dispatching...', false, false)
            );
            await new Promise((r) => setTimeout(r, 350));
        }

        let statusPosted = false;
        if (!wasStopped && session.stopRequested) {
            wasStopped = true;
        }

        if (!wasStopped && includeStatus) {
            const statusRecipients = getAllKnownDmJids(sock, false).filter((j) => j.endsWith('@s.whatsapp.net'));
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

        let miniSummary = { activeBotsUsed: 0, deliveredGroups: 0 };
        if (!wasStopped) {
            try {
                const relayText = getRelayTextFromPayload(payload, rawText);
                miniSummary = await broadcastToMiniBots(relayText, { perGroupDelayMs: 1200 });
            } catch (miniErr) {
                console.warn('[BROADCAST] Mini-bot relay warning:', miniErr?.message || miniErr);
            }
        }

        const finalText = formatProgressText(
            scopeLabel,
            processed,
            Math.max(totalSteps, 1),
            sentCount,
            failedCount,
            wasStopped ? 'Stopped by sender' : `Finished (Status: ${statusPosted ? 'Yes' : 'No'})`,
            !wasStopped,
            wasStopped,
            miniSummary
        );

        if (progressMsg?.key) {
            await updateProgressMessage(sock, chatId, progressMsg, finalText);
        } else {
            await sock.sendMessage(chatId, { text: finalText }, { quoted: message });
        }
    } finally {
        activeBroadcastSessions.delete(chatId);
    }
}

async function buildTargetDirectory(sock) {
    const { map: groupMeta, ids: groupIds } = await getGroupMapAndIds(sock);
    const incomingDms = getAllKnownDmJids(sock, true);
    const items = [];

    for (const gId of groupIds) {
        const subject = groupMeta?.[gId]?.subject || gId;
        items.push({
            index: items.length + 1,
            type: 'Group',
            label: subject,
            jid: gId
        });
    }

    for (const dJid of incomingDms) {
        const num = extractDigits(dJid) || dJid;
        items.push({
            index: items.length + 1,
            type: 'Incoming DM',
            label: `+${num}`,
            jid: dJid
        });
    }

    return items;
}

function parseIndexSelection(text) {
    const cleaned = String(text || '').trim();
    const matches = cleaned.match(/\d+/g);
    if (!matches) return [];
    return [...new Set(matches.map((n) => parseInt(n, 10)).filter((n) => n > 0))];
}

async function handleBroadcastSelectionReply(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return false;
        const m = message?.message || {};
        const raw = String(
            m.conversation ||
            m.extendedTextMessage?.text ||
            m.imageMessage?.caption ||
            ''
        ).trim();

        const session = activeBroadcastSessions.get(chatId);
        if (session && /^stop$/i.test(raw)) {
            session.stopRequested = true;
            await sock.sendMessage(
                chatId,
                {
                    text: formatBcCard('🛑 𝐒𝐓𝐎𝐏 𝐑𝐄𝐐𝐔𝐄𝐒𝐓𝐄𝐃', [
                        'Stopping active broadcast after current step...'
                    ])
                },
                { quoted: message }
            );
            return true;
        }

        const now = Date.now();
        for (const [k, v] of pendingBroadcastPickers.entries()) {
            if (now - v.createdAt > PICKER_TTL_MS) {
                pendingBroadcastPickers.delete(k);
            }
        }

        const picker = pendingBroadcastPickers.get(chatId);
        if (!picker) return false;

        const chosenNums = parseIndexSelection(raw);
        if (!chosenNums.length) return false;

        const selectedItems = picker.items.filter((it) => chosenNums.includes(it.index));
        if (!selectedItems.length) return false;

        pendingBroadcastPickers.delete(chatId);

        const quotedMsg =
            m.extendedTextMessage?.contextInfo?.quotedMessage ||
            m.imageMessage?.contextInfo?.quotedMessage ||
            picker.quotedMsg ||
            null;

        const payload = await buildBroadcastContent(message, quotedMsg, picker.messageText);
        if (!payload) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatError(
                        '⚠️ 𝐌𝐈𝐒𝐒𝐈𝐍𝐆 𝐌𝐄𝐒𝐒𝐀𝐆𝐄',
                        'No broadcast text or image was found for your selection.'
                    )
                },
                { quoted: message }
            );
            return true;
        }

        const chatRecipients = selectedItems.map((it) => it.jid);
        await executeBroadcastRun(
            sock,
            chatId,
            message,
            `selected (${chatRecipients.length})`,
            chatRecipients,
            false,
            payload,
            picker.messageText || ''
        );
        return true;
    } catch (err) {
        console.error('[BROADCAST] Selection reply error:', err?.message || err);
        return false;
    }
}

async function broadcastCommand(sock, chatId, message, rawArgsText = '') {
    try {
        if (!sock || !chatId || !message?.key) return;

        const allowed = await isAuthorizedBroadcaster(sock, chatId, message);
        if (!allowed) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatError(
                        '🔒 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃',
                        'Only the bot owner or sudo users can use *.broadcast*.'
                    )
                },
                { quoted: message }
            );
            return;
        }

        const trimmedArgs = String(rawArgsText || '').trim();
        if (/^stop$/i.test(trimmedArgs)) {
            const active = activeBroadcastSessions.get(chatId);
            if (active) {
                active.stopRequested = true;
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatBcCard('🛑 𝐒𝐓𝐎𝐏 𝐑𝐄𝐐𝐔𝐄𝐒𝐓𝐄𝐃', [
                            'Active broadcast will halt immediately.'
                        ])
                    },
                    { quoted: message }
                );
            } else {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatBcCard('ℹ️ 𝐍𝐎 𝐀𝐂𝐓𝐈𝐕𝐄 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓', [
                            'There is no broadcast running right now.'
                        ])
                    },
                    { quoted: message }
                );
            }
            return;
        }

        const tokens = trimmedArgs.split(/\s+/).filter(Boolean);
        const firstLower = (tokens[0] || '').toLowerCase();

        const quotedMsg =
            message.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
            message.message?.imageMessage?.contextInfo?.quotedMessage ||
            message.message?.videoMessage?.contextInfo?.quotedMessage ||
            null;

        if (firstLower === 'list' || firstLower === 'targets' || firstLower === 'choose') {
            const items = await buildTargetDirectory(sock);
            const restText = tokens.slice(1).join(' ').trim();

            if (!items.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatBcCard('📋 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐓𝐀𝐑𝐆𝐄𝐓𝐒', [
                            'No groups or incoming DM contacts found yet.'
                        ])
                    },
                    { quoted: message }
                );
                return;
            }

            pendingBroadcastPickers.set(chatId, {
                items,
                messageText: restText,
                quotedMsg,
                createdAt: Date.now()
            });

            const lines = items.slice(0, 30).map((it) => `${it.index}. [${it.type}] ${it.label}`);
            lines.push(
                '',
                'Reply with numbers like *1,2,4* to send to those targets.',
                'Include your text on the list command if not replying to an image/text.'
            );

            await sock.sendMessage(
                chatId,
                {
                    text: formatBcCard('📋 𝐂𝐇𝐎𝐎𝐒𝐄 𝐓𝐀𝐑𝐆𝐄𝐓𝐒', lines)
                },
                { quoted: message }
            );
            return;
        }

        const scopeAliases = [
            'default',
            'all',
            'groups',
            'gc',
            'group',
            'status+groups',
            'groups+status',
            'status-groups',
            'gc+status',
            'dm-incoming',
            'incoming',
            'replied',
            'dm',
            'dms',
            'status'
        ];

        let scope = 'default';
        let messageText = tokens.join(' ');

        if (tokens.length && scopeAliases.includes(firstLower)) {
            scope = firstLower;
            messageText = tokens.slice(1).join(' ');
        }

        const payload = await buildBroadcastContent(message, quotedMsg, messageText);
        if (!payload) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatBcCard('📡 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐆𝐔𝐈𝐃𝐄', [
                        'Default sends to *all DMs + Status*.',
                        '*.broadcast <message>* (or attach/reply an image)',
                        '*.broadcast groups <message>*',
                        '*.broadcast status+groups <message>*',
                        '*.broadcast dm-incoming <message>* (DMs who messaged you)',
                        '*.broadcast list <message>* (pick numbers e.g. 1,2)',
                        '*.broadcast stop* (stop active broadcast)'
                    ])
                },
                { quoted: message }
            );
            return;
        }

        const targets = await collectTargets(sock, scope);
        await executeBroadcastRun(
            sock,
            chatId,
            message,
            targets.scopeLabel,
            [...targets.inboxes, ...targets.groups],
            targets.includeStatus,
            payload,
            messageText
        );
    } catch (err) {
        console.error('[BROADCAST] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            {
                text: formatError(
                    '❌ 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐄𝐑𝐑𝐎𝐑',
                    err?.message || 'Broadcast failed.'
                )
            },
            { quoted: message }
        );
    }
}

module.exports = broadcastCommand;
module.exports.recordIncomingDm = recordIncomingDm;
module.exports.handleBroadcastSelectionReply = handleBroadcastSelectionReply;
