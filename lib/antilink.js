/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/antilink.js
 * Description : Group link detection and enforcement with link-first gating,
 *               admin link allowance notices, rate-limit-safe admin checks,
 *               and spam burst protection.
 * ============================================================================ */

const { isJidGroup } = require('@whiskeysockets/baileys');
const { getAntilink, incrementWarningCount, resetWarningCount, isSudo } = require('../lib/index');
const isAdmin = require('../lib/isAdmin');
const config = require('../config');

const WARN_COUNT = Number(config?.WARN_COUNT) || 3;
const LINK_ACTION_COOLDOWN_MS = 2500;
const ADMIN_NOTICE_COOLDOWN_MS = 15000;

const recentLinkActions = new Map();
const recentAdminNotices = new Map();

function containsURL(str) {
    if (typeof str !== 'string' || !str.trim()) return false;
    const urlRegex = /(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/[^\s]*)?/i;
    return urlRegex.test(str);
}

function extractMessageText(message) {
    const m = message?.message || {};
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        m.documentMessage?.caption ||
        ''
    ).trim();
}

function normalizeParticipantId(jid) {
    return String(jid || '').split('@')[0].split(':')[0].trim();
}

function toMentionJid(jid) {
    const raw = String(jid || '').trim();
    if (!raw) return '';
    if (raw.includes('@')) return raw;
    return `${raw}@s.whatsapp.net`;
}

function isBotSender(sock, senderId) {
    const senderNum = normalizeParticipantId(senderId);
    if (!senderNum) return false;

    const botIds = [
        normalizeParticipantId(sock?.user?.id),
        normalizeParticipantId(sock?.user?.lid)
    ].filter(Boolean);

    return botIds.includes(senderNum);
}

function shouldSkipRapidDuplicate(map, chatId, senderId, cooldownMs) {
    const key = `${chatId}::${normalizeParticipantId(senderId)}`;
    const now = Date.now();
    const lastSeen = map.get(key) || 0;

    if (now - lastSeen < cooldownMs) {
        return true;
    }

    map.set(key, now);

    if (map.size > 500) {
        for (const [k, ts] of map.entries()) {
            if (now - ts > 120_000) map.delete(k);
        }
    }

    return false;
}

async function safeGetAdminStatus(sock, chatId, senderId) {
    try {
        const res = await isAdmin(sock, chatId, senderId);
        return {
            isSenderAdmin: Boolean(res?.isSenderAdmin),
            isBotAdmin: Boolean(res?.isBotAdmin)
        };
    } catch (err) {
        console.warn('[ANTILINK] Safe admin lookup fallback:', err?.message || err);
        return {
            isSenderAdmin: false,
            isBotAdmin: false
        };
    }
}

async function handleAntilinkCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message) {
    try {
        if (!chatId || !isJidGroup(chatId)) {
            return await sock.sendMessage(chatId, {
                text: '❌ This command can only be used in a group.'
            }, { quoted: message });
        }

        const parts = String(userMessage || '').trim().split(/\s+/);
        const subCmd = (parts[1] || '').toLowerCase();

        if (!subCmd || subCmd === 'status') {
            const existing = await getAntilink(chatId, 'on').catch(() => null);
            const mode = existing?.action || 'off';
            return await sock.sendMessage(chatId, {
                text: [
                    '🛡️ *ANTILINK SETTINGS*',
                    `• Status : *${existing ? 'ON' : 'OFF'}*`,
                    `• Action : *${mode}*`,
                    '',
                    'Usage:',
                    '• *.antilink on* (default: warn)',
                    '• *.antilink set delete | warn | kick*',
                    '• *.antilink off*'
                ].join('\n')
            }, { quoted: message });
        }

        if (subCmd === 'off' || subCmd === 'disable') {
            if (typeof resetWarningCount === 'function') {
                await resetWarningCount(chatId, senderId).catch(() => {});
            }
            const { setAntilink } = require('../lib/index');
            if (typeof setAntilink === 'function') {
                await setAntilink(chatId, 'on', null);
            }
            return await sock.sendMessage(chatId, {
                text: '✅ Antilink has been disabled for this group.'
            }, { quoted: message });
        }

        if (subCmd === 'on' || subCmd === 'enable') {
            const actionArg = (parts[2] || 'warn').toLowerCase();
            const validActions = ['delete', 'warn', 'kick'];
            const action = validActions.includes(actionArg) ? actionArg : 'warn';
            const { setAntilink } = require('../lib/index');
            if (typeof setAntilink === 'function') {
                await setAntilink(chatId, 'on', action);
            }
            return await sock.sendMessage(chatId, {
                text: `✅ Antilink is now *ON* (Action: *${action}*).`
            }, { quoted: message });
        }

        if (subCmd === 'set') {
            const actionArg = (parts[2] || '').toLowerCase();
            const validActions = ['delete', 'warn', 'kick'];
            if (!validActions.includes(actionArg)) {
                return await sock.sendMessage(chatId, {
                    text: '❌ Invalid action. Choose from: *delete*, *warn*, or *kick*.'
                }, { quoted: message });
            }
            const { setAntilink } = require('../lib/index');
            if (typeof setAntilink === 'function') {
                await setAntilink(chatId, 'on', actionArg);
            }
            return await sock.sendMessage(chatId, {
                text: `✅ Antilink action updated to *${actionArg}*.`
            }, { quoted: message });
        }

        return await sock.sendMessage(chatId, {
            text: '❌ Unknown option. Use *.antilink on*, *.antilink set <delete|warn|kick>*, or *.antilink off*.'
        }, { quoted: message });
    } catch (err) {
        console.error('[ANTILINK] Command error:', err?.message || err);
        await sock.sendMessage(chatId, {
            text: '❌ Failed to update antilink settings.'
        }, { quoted: message }).catch(() => {});
    }
}

async function Antilink(message, sock) {
    try {
        if (!sock || !message?.key || message.key.fromMe) return;

        const chatId = message.key.remoteJid;
        if (!chatId || !isJidGroup(chatId)) return;

        const senderId = message.key.participant || chatId;
        if (!senderId || isBotSender(sock, senderId)) return;

        const text = extractMessageText(message);
        if (!containsURL(text)) return;

        const antilinkConfig = await getAntilink(chatId, 'on').catch(() => null);
        if (!antilinkConfig || !antilinkConfig.action) return;

        const mentionJid = toMentionJid(senderId);
        const userTag = `@${normalizeParticipantId(senderId)}`;

        const senderIsSudo = await isSudo(senderId).catch(() => false);
        const { isSenderAdmin, isBotAdmin } = await safeGetAdminStatus(sock, chatId, senderId);

        if (isSenderAdmin || senderIsSudo) {
            if (!shouldSkipRapidDuplicate(recentAdminNotices, chatId, senderId, ADMIN_NOTICE_COOLDOWN_MS)) {
                await sock.sendMessage(chatId, {
                    text: `🛡️ ${userTag} is an admin and is allowed to send links.`,
                    mentions: mentionJid ? [mentionJid] : []
                }).catch(() => {});
            }
            return;
        }

        if (!isBotAdmin) return;
        if (shouldSkipRapidDuplicate(recentLinkActions, chatId, senderId, LINK_ACTION_COOLDOWN_MS)) return;

        const action = String(antilinkConfig.action).toLowerCase();

        try {
            await sock.sendMessage(chatId, { delete: message.key });
        } catch (_) {}

        if (action === 'delete') {
            await sock.sendMessage(chatId, {
                text: `🚫 ${userTag}, links are not allowed in this group.`,
                mentions: mentionJid ? [mentionJid] : []
            }).catch(() => {});
            return;
        }

        if (action === 'kick') {
            try {
                await sock.groupParticipantsUpdate(chatId, [mentionJid], 'remove');
                await sock.sendMessage(chatId, {
                    text: `👢 ${userTag} was removed for posting a link.`,
                    mentions: mentionJid ? [mentionJid] : []
                }).catch(() => {});
            } catch (kickErr) {
                console.warn('[ANTILINK] Kick failed:', kickErr?.message || kickErr);
            }
            return;
        }

        const warnings = await incrementWarningCount(chatId, senderId).catch(() => 1);
        if (warnings >= WARN_COUNT) {
            await resetWarningCount(chatId, senderId).catch(() => {});
            try {
                await sock.groupParticipantsUpdate(chatId, [mentionJid], 'remove');
                await sock.sendMessage(chatId, {
                    text: `👢 ${userTag} reached *${WARN_COUNT}/${WARN_COUNT}* link warnings and was removed.`,
                    mentions: mentionJid ? [mentionJid] : []
                }).catch(() => {});
            } catch (kickErr) {
                console.warn('[ANTILINK] Auto-kick after warnings failed:', kickErr?.message || kickErr);
            }
        } else {
            await sock.sendMessage(chatId, {
                text: `⚠️ ${userTag}, links are not allowed here. Warning *${warnings}/${WARN_COUNT}*.`,
                mentions: mentionJid ? [mentionJid] : []
            }).catch(() => {});
        }
    } catch (err) {
        console.error('[ANTILINK] Detection error:', err?.message || err);
    }
}

module.exports = {
    handleAntilinkCommand,
    handleLinkDetection: Antilink,
    Antilink
};
