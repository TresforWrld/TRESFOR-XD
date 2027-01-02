/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/broadcast.js
 * Description : Slow-paced broadcast sender with random 20s–60s delay per
 *               message, optional Paid Ad labeling (--ad / ad:), live status
 *               editing, stop control, and interactive target selection.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { formatCard, formatError } = require('../lib/uiFormat');
const { sendOptionMenu, getMessageText } = require('../lib/downloadOptions');

const DATA_DIR = path.join(process.cwd(), 'data');
const DM_STORE_PATH = path.join(DATA_DIR, 'broadcastDms.json');

const PENDING_BROADCAST_TTL_MS = 5 * 60 * 1000;
const MIN_DELAY_MS = 20_000; // 20 seconds minimum between messages
const MAX_DELAY_MS = 60_000; // 1 minute maximum between messages

const pendingBroadcasts = new Map();
let activeBroadcastJob = null;

function getRandomDelayMs() {
    return MIN_DELAY_MS + Math.floor(Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS + 1));
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensureDataDir() {
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
}

function loadKnownDms() {
    try {
        if (!fs.existsSync(DM_STORE_PATH)) return [];
        const raw = JSON.parse(fs.readFileSync(DM_STORE_PATH, 'utf8'));
        return Array.isArray(raw) ? raw.filter(Boolean) : [];
    } catch (_) {
        return [];
    }
}

function saveKnownDms(list) {
    try {
        ensureDataDir();
        const unique = [...new Set((list || []).filter(Boolean))].slice(-500);
        fs.writeFileSync(DM_STORE_PATH, JSON.stringify(unique, null, 2));
    } catch (err) {
        console.warn('[BROADCAST] Failed to save DM list:', err?.message || err);
    }
}

function recordIncomingDm(message) {
    try {
        const jid = message?.key?.remoteJid;
        if (!jid || typeof jid !== 'string') return;
        if (!jid.endsWith('@s.whatsapp.net') || jid === 'status@broadcast') return;
        if (message?.key?.fromMe) return;

        const current = loadKnownDms();
        if (!current.includes(jid)) {
            current.push(jid);
            saveKnownDms(current);
        }
    } catch (_) {}
}

function parseBroadcastInput(rawArgs = '') {
    let text = String(rawArgs || '').trim();
    let isPaidAd = false;

    const leadingAdRegex = /^(?:--ad|-ad|\[ad\]|\(ad\)|ad:)\s*/i;
    if (leadingAdRegex.test(text)) {
        isPaidAd = true;
        text = text.replace(leadingAdRegex, '').trim();
    }

    let scope = 'ask';
    const scopeMatch = text.match(/^(all|groups|dms|dm|users|here|current)\b\s*/i);
    if (scopeMatch) {
        const token = scopeMatch[1].toLowerCase();
        text = text.slice(scopeMatch[0].length).trim();
        if (token === 'all') scope = 'all';
        else if (token === 'groups') scope = 'groups';
        else if (token === 'dms' || token === 'dm' || token === 'users') scope = 'dms';
        else if (token === 'here' || token === 'current') scope = 'here';
    }

    if (!isPaidAd && leadingAdRegex.test(text)) {
        isPaidAd = true;
        text = text.replace(leadingAdRegex, '').trim();
    }

    return { scope, isPaidAd, content: text };
}

function decorateBroadcastBody(content, isPaidAd) {
    const clean = String(content || '').trim();
    if (!isPaidAd) return clean;
    return [
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '📢 𝐏𝐀𝐈𝐃 𝐀𝐃 • 𝐒𝐏𝐎𝐍𝐒𝐎𝐑𝐄𝐃',
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        clean
    ].join('\n');
}

async function resolveTargets(sock, chatId, scope) {
    const targets = new Set();

    if (scope === 'here') {
        if (chatId) targets.add(chatId);
        return [...targets];
    }

    if (scope === 'groups' || scope === 'all') {
        try {
            if (typeof sock.groupFetchAllParticipating === 'function') {
                const groups = await sock.groupFetchAllParticipating();
                for (const gId of Object.keys(groups || {})) {
                    if (gId && gId.endsWith('@g.us')) targets.add(gId);
                }
            }
        } catch (err) {
            console.warn('[BROADCAST] Failed fetching groups:', err?.message || err);
        }
    }

    if (scope === 'dms' || scope === 'all') {
        const dms = loadKnownDms();
        for (const dJid of dms) {
            if (dJid && dJid.endsWith('@s.whatsapp.net')) targets.add(dJid);
        }
    }

    return [...targets];
}

async function updateProgressMessage(sock, controlChatId, statusMsg, lines) {
    if (!statusMsg?.key) return;
    try {
        await sock.sendMessage(controlChatId, {
            text: formatCard('🐢 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐏𝐑𝐎𝐆𝐑𝐄𝐒𝐒', lines, { includeFooterEmoji: false }),
            edit: statusMsg.key
        });
    } catch (_) {}
}

async function executeSlowBroadcast(sock, controlChatId, message, scope, isPaidAd, content) {
    if (activeBroadcastJob?.running) {
        await sock.sendMessage(
            controlChatId,
            {
                text: formatError(
                    '⏳ 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐁𝐔𝐒𝐘',
                    'A broadcast is already running. Use *.bc stop* to cancel it first.'
                )
            },
            { quoted: message }
        );
        return;
    }

    const targets = await resolveTargets(sock, controlChatId, scope);
    if (!targets.length) {
        await sock.sendMessage(
            controlChatId,
            {
                text: formatError(
                    '⚠️ 𝐍𝐎 𝐓𝐀𝐑𝐆𝐄𝐓𝐒',
                    `No recipients found for scope *${scope}*.`
                )
            },
            { quoted: message }
        );
        return;
    }

    activeBroadcastJob = { running: true, cancel: false };
    const formattedText = decorateBroadcastBody(content, isPaidAd);
    const gapsCount = Math.max(0, targets.length - 1);
    const minEstSec = gapsCount * 20;
    const maxEstSec = gapsCount * 60;

    const statusMsg = await sock.sendMessage(
        controlChatId,
        {
            text: formatCard('🐢 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐒𝐓𝐀𝐑𝐓𝐄𝐃', [
                `Scope      : *${scope}*`,
                `Label      : ${isPaidAd ? '*PAID AD*' : 'Standard'}`,
                `Recipients : *${targets.length}*`,
                `Delay      : Random *20s–60s* / msg`,
                `Est. Time  : *${minEstSec}s–${maxEstSec}s*`,
                'Cancel     : *.bc stop*'
            ], { includeFooterEmoji: false })
        },
        { quoted: message }
    );

    let sentCount = 0;
    let failedCount = 0;

    try {
        for (let i = 0; i < targets.length; i++) {
            if (activeBroadcastJob.cancel) {
                break;
            }

            const targetJid = targets[i];
            try {
                await sock.sendMessage(targetJid, { text: formattedText });
                sentCount++;
            } catch (sendErr) {
                failedCount++;
                console.warn(`[BROADCAST] Failed sending to ${targetJid}:`, sendErr?.message || sendErr);
            }

            const pct = Math.round(((i + 1) / targets.length) * 100);
            if (i < targets.length - 1 && !activeBroadcastJob.cancel) {
                const waitMs = getRandomDelayMs();
                const waitSec = Math.round(waitMs / 1000);
                await updateProgressMessage(sock, controlChatId, statusMsg, [
                    `Progress : *${pct}%* (${i + 1}/${targets.length})`,
                    `Sent     : *${sentCount}* | Failed : *${failedCount}*`,
                    `Next msg : In *${waitSec}s* (20s–60s random)`,
                    'Cancel   : *.bc stop*'
                ]);
                await sleep(waitMs);
            } else {
                await updateProgressMessage(sock, controlChatId, statusMsg, [
                    `Progress : *${pct}%* (${i + 1}/${targets.length})`,
                    `Sent     : *${sentCount}* | Failed : *${failedCount}*`
                ]);
            }
        }
    } finally {
        const wasCancelled = Boolean(activeBroadcastJob?.cancel);
        activeBroadcastJob = null;

        await sock.sendMessage(
            controlChatId,
            {
                text: formatCard(
                    wasCancelled ? '🛑 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐂𝐀𝐍𝐂𝐄𝐋𝐋𝐄𝐃' : '✅ 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐂𝐎𝐌𝐏𝐋𝐄𝐓𝐄',
                    [
                        `Sent    : *${sentCount}*`,
                        `Failed  : *${failedCount}*`,
                        `Label   : ${isPaidAd ? '*PAID AD*' : 'Standard'}`
                    ],
                    { includeFooterEmoji: false }
                )
            },
            { quoted: message }
        );
    }
}

function getPendingKey(chatId, senderId) {
    return `${chatId}::${String(senderId || '').split('@')[0].split(':')[0]}`;
}

async function broadcastCommand(sock, chatId, message, rawArgs = '') {
    try {
        if (!sock || !chatId || !message?.key) return;

        const trimmedArgs = String(rawArgs || '').trim();
        if (/^stop$/i.test(trimmedArgs)) {
            if (activeBroadcastJob?.running) {
                activeBroadcastJob.cancel = true;
                await sock.sendMessage(
                    chatId,
                    { text: formatCard('🛑 𝐒𝐓𝐎𝐏𝐏𝐈𝐍𝐆', ['Cancelling active broadcast after current message...'], { includeFooterEmoji: false }) },
                    { quoted: message }
                );
            } else {
                await sock.sendMessage(
                    chatId,
                    { text: formatCard('ℹ️ 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓', ['No active broadcast running.'], { includeFooterEmoji: false }) },
                    { quoted: message }
                );
            }
            return;
        }

        const { scope, isPaidAd, content } = parseBroadcastInput(trimmedArgs);
        if (!content) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('📢 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 (𝟐𝟎𝐬–𝟔𝟎𝐬)', [
                        'Every broadcast waits a random *20s–60s* per message.',
                        'Usage :',
                        '*.bc <message>*',
                        '*.bc all <message>*',
                        '*.bc groups <message>*',
                        '*.bc dms <message>*',
                        'Paid Ad Label :',
                        '*.bc --ad <message>*',
                        '*.bc --ad all <message>*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        if (scope !== 'ask') {
            await executeSlowBroadcast(sock, chatId, message, scope, isPaidAd, content);
            return;
        }

        const senderId = message.key.participant || message.key.remoteJid;
        const key = getPendingKey(chatId, senderId);
        pendingBroadcasts.set(key, {
            isPaidAd,
            content,
            expiresAt: Date.now() + PENDING_BROADCAST_TTL_MS
        });

        await sendOptionMenu(sock, chatId, {
            text: formatCard('📢 𝐂𝐇𝐎𝐎𝐒𝐄 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐓𝐀𝐑𝐆𝐄𝐓', [
                `Label : ${isPaidAd ? '*PAID AD*' : 'Standard'}`,
                'Pace  : Random *20s–60s* per message',
                'Tap a target below within 5 mins, or reply *cancel* to abort.'
            ], { includeFooterEmoji: false }),
            rawBody: true,
            hideOptionsList: true,
            buttonText: 'Choose target',
            quoted: message,
            options: [
                { id: 'bc:all', title: 'All', description: 'Groups + Known DMs' },
                { id: 'bc:groups', title: 'Groups', description: 'All joined groups' },
                { id: 'bc:dms', title: 'DMs', description: 'Known DMs' },
                { id: 'bc:cancel', title: 'Cancel', description: 'Abort broadcast' }
            ]
        });
    } catch (err) {
        console.error('[BROADCAST] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐁𝐑𝐎𝐀𝐃𝐂𝐀𝐒𝐓 𝐄𝐑𝐑𝐎𝐑', 'Failed to start broadcast.') },
            { quoted: message }
        );
    }
}

async function handleBroadcastSelectionReply(sock, chatId, message) {
    try {
        const senderId = message?.key?.participant || message?.key?.remoteJid;
        const key = getPendingKey(chatId, senderId);
        const pending = pendingBroadcasts.get(key);
        if (!pending) return false;

        if (Date.now() > pending.expiresAt) {
            pendingBroadcasts.delete(key);
            return false;
        }

        const replyText = getMessageText(message).toLowerCase();

        if (!replyText) return false;

        if (replyText === 'cancel' || replyText === 'stop' || replyText === 'bc:cancel') {
            pendingBroadcasts.delete(key);
            await sock.sendMessage(
                chatId,
                { text: formatCard('🛑 𝐂𝐀𝐍𝐂𝐄𝐋𝐋𝐄𝐃', ['Pending broadcast cancelled.'], { includeFooterEmoji: false }) },
                { quoted: message }
            );
            return true;
        }

        let chosenScope = null;
        if (replyText === '1' || replyText === 'all' || replyText === 'bc:all') chosenScope = 'all';
        else if (replyText === '2' || replyText === 'groups' || replyText === 'bc:groups') chosenScope = 'groups';
        else if (replyText === '3' || replyText === 'dms' || replyText === 'dm' || replyText === 'bc:dms') chosenScope = 'dms';

        if (!chosenScope) return false;

        pendingBroadcasts.delete(key);
        await executeSlowBroadcast(sock, chatId, message, chosenScope, pending.isPaidAd, pending.content);
        return true;
    } catch (err) {
        console.error('[BROADCAST REPLY] Error:', err?.message || err);
        return false;
    }
}

module.exports = broadcastCommand;
module.exports.recordIncomingDm = recordIncomingDm;
module.exports.handleBroadcastSelectionReply = handleBroadcastSelectionReply;
