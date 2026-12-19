/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/antigroupmention.js
 * Description : Blocks WhatsApp group status mentions and mass @all mentions
 *               in groups with configurable delete or kick enforcement.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { formatCard, formatError } = require('../lib/uiFormat');

let isGroupAdminSender = null;
try {
    isGroupAdminSender = require('./antilink').isGroupAdminSender;
} catch (_) {}

// delete mode: true = delete + send a warning, false = delete silently
const WARN_ON_DELETE = false;

const DATA_DIR = path.join(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'anti_group_mention.json');

function loadState() {
    try {
        if (!fs.existsSync(STATE_FILE)) return {};
        const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
}

function saveState(state) {
    try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    } catch (_) {}
}

function extractDigits(jid = '') {
    return String(jid || '').split('@')[0].split(':')[0].replace(/\D+/g, '');
}

async function antiGroupMentionCommand(sock, chatId, message, args = [], context = {}) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const isGroup = context.isGroup ?? chatId.endsWith('@g.us');
        if (!isGroup) {
            await sock.sendMessage(
                chatId,
                { text: formatError('👥 𝐆𝐑𝐎𝐔𝐏 𝐎𝐍𝐋𝐘', 'Use *.antigroupmention* inside a group chat.') },
                { quoted: message }
            );
            return;
        }

        if (context.isSenderAdmin === false) {
            await sock.sendMessage(
                chatId,
                { text: formatError('🔒 𝐀𝐃𝐌𝐈𝐍 𝐎𝐍𝐋𝐘', 'Only group admins can toggle anti-group mention.') },
                { quoted: message }
            );
            return;
        }

        if (context.isBotAdmin === false) {
            await sock.sendMessage(
                chatId,
                { text: formatError('⚠️ 𝐁𝐎𝐓 𝐍𝐎𝐓 𝐀𝐃𝐌𝐈𝐍', 'Promote the bot to group admin to enforce this.') },
                { quoted: message }
            );
            return;
        }

        const raw = Array.isArray(args) ? args.join(' ').trim().toLowerCase() : String(args || '').trim().toLowerCase();
        const state = loadState();

        if (!['on', 'off', 'kick', 'delete'].includes(raw)) {
            const current = state[chatId]?.enabled ? `ON (${state[chatId].mode})` : 'OFF';
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('🛡️ 𝐀𝐍𝐓𝐈 𝐆𝐑𝐎𝐔𝐏 𝐌𝐄𝐍𝐓𝐈𝐎𝐍', [
                        `Status : ${current}`,
                        '*.antigroupmention on* (silently delete)',
                        '*.antigroupmention kick* (delete + remove user)',
                        '*.antigroupmention off*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        state[chatId] = raw === 'off'
            ? { enabled: false, mode: 'delete' }
            : { enabled: true, mode: raw === 'kick' ? 'kick' : 'delete' };

        saveState(state);

        await sock.sendMessage(
            chatId,
            {
                text: formatCard('✅ 𝐀𝐍𝐓𝐈 𝐆𝐑𝐎𝐔𝐏 𝐌𝐄𝐍𝐓𝐈𝐎𝐍', [
                    `Mode : ${raw.toUpperCase()}`
                ], { includeFooterEmoji: false })
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[ANTIGROUPMENTION] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐀𝐍𝐓𝐈 𝐌𝐄𝐍𝐓𝐈𝐎𝐍 𝐄𝐑𝐑𝐎𝐑', err?.message || 'Failed to update setting.') },
            { quoted: message }
        );
    }
}

async function handleAntiGroupMention(sock, chatId, message, senderJid, isSenderAdmin = false, isBotAdmin = false) {
    try {
        if (!sock || !chatId?.endsWith('@g.us') || !message?.key || message.key.fromMe) return false;
        if (isSenderAdmin || !isBotAdmin) return false;

        // Double-check admin status (handles LID / phone JID mismatches). Admins are never touched.
        if (typeof isGroupAdminSender === 'function') {
            const k = message.key || {};
            const jids = [senderJid, k.participant, k.participantAlt, k.participantPn].filter(Boolean);
            if (await isGroupAdminSender(sock, chatId, jids[0], false, jids.slice(1))) return false;
        }

        const state = loadState();
        const cfg = state[chatId];
        if (!cfg?.enabled) return false;

        const m = message.message || {};
        const hasGroupStatusMention = Boolean(
            m.groupStatusMentionMessage ||
            m.extendedTextMessage?.contextInfo?.groupMentions?.length
        );
        const mentionedJids = m.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const isMassMention = mentionedJids.length >= 15;

        if (!hasGroupStatusMention && !isMassMention) return false;

        await sock.sendMessage(chatId, { delete: message.key });

        const targetJid = senderJid || message.key.participant || '';
        const canKickTarget = targetJid && targetJid !== chatId && targetJid.includes('@');
        const num = extractDigits(targetJid) || 'user';

        if (cfg.mode === 'kick' && canKickTarget) {
            await sock.groupParticipantsUpdate(chatId, [targetJid], 'remove');
            await sock.sendMessage(chatId, {
                text: formatCard('🚫 𝐆𝐑𝐎𝐔𝐏 𝐌𝐄𝐍𝐓𝐈𝐎𝐍 𝐁𝐋𝐎𝐂𝐊𝐄𝐃', [
                    `User   : @${num}`,
                    'Action : Removed from group'
                ], { includeFooterEmoji: false }),
                mentions: [targetJid]
            });
        } else if (WARN_ON_DELETE) {
            await sock.sendMessage(chatId, {
                text: formatCard('⚠️ 𝐆𝐑𝐎𝐔𝐏 𝐌𝐄𝐍𝐓𝐈𝐎𝐍 𝐁𝐋𝐎𝐂𝐊𝐄𝐃', [
                    `User   : @${num}`,
                    'Reason : Group mentions are disabled'
                ], { includeFooterEmoji: false }),
                mentions: canKickTarget ? [targetJid] : []
            });
        }

        return true;
    } catch (err) {
        console.warn('[ANTIGROUPMENTION] Enforcement warning:', err?.message || err);
        return false;
    }
}

module.exports = antiGroupMentionCommand;
module.exports.handleAntiGroupMention = handleAntiGroupMention;
