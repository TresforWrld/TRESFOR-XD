/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/history.js
 * Description : Stores recent group messages and silently sends recent history
 *               to newly joined group members when enabled.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'joinHistoryState.json');
const MAX_HISTORY_PER_GROUP = 50;
const HISTORY_FILE = path.join(DATA_DIR, 'groupHistory.json');
const { checkHistorySharePermission } = require('../lib/groupHistoryShare');

const GROUP_HISTORY = new Map();
const RECENT_HISTORY_SENDS = new Map(); // groupId:target -> timestamp
let historyLoaded = false;
let historySaveTimer = null;

function loadGroupHistory() {
    if (historyLoaded) return;
    historyLoaded = true;
    try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        if (!fs.existsSync(HISTORY_FILE)) return;
        const parsed = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
        for (const [groupId, items] of Object.entries(parsed || {})) {
            if (Array.isArray(items)) GROUP_HISTORY.set(groupId, items.slice(-MAX_HISTORY_PER_GROUP));
        }
    } catch (_) {}
}

function saveGroupHistorySoon() {
    if (historySaveTimer) return;
    historySaveTimer = setTimeout(() => {
        historySaveTimer = null;
        try {
            if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
            const out = {};
            for (const [groupId, items] of GROUP_HISTORY.entries()) out[groupId] = items;
            fs.writeFileSync(HISTORY_FILE, JSON.stringify(out));
        } catch (_) {}
    }, 2000);
    if (typeof historySaveTimer.unref === 'function') historySaveTimer.unref();
}

function ensureStateFile() {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(STATE_FILE)) {
        fs.writeFileSync(STATE_FILE, JSON.stringify({ enabledGroups: {} }, null, 2));
    }
}

function readHistoryState() {
    ensureStateFile();
    try {
        const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : { enabledGroups: {} };
    } catch (_) {
        return { enabledGroups: {} };
    }
}

function writeHistoryState(state) {
    ensureStateFile();
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function isJoinHistoryEnabled(groupId) {
    // Always on by default (bot-admin groups); .history off opts a group out.
    const state = readHistoryState();
    return state.enabledGroups?.[groupId] !== false;
}

function setJoinHistoryEnabled(groupId, enabled) {
    const state = readHistoryState();
    state.enabledGroups = state.enabledGroups || {};
    state.enabledGroups[groupId] = Boolean(enabled);
    writeHistoryState(state);
}

function extractMessageText(msg) {
    const m = msg?.message;
    if (!m) return '';
    const inner = m.ephemeralMessage?.message || m;
    const text = (
        inner.conversation ||
        inner.extendedTextMessage?.text ||
        inner.imageMessage?.caption ||
        inner.videoMessage?.caption ||
        inner.documentMessage?.caption ||
        ''
    ).trim();
    if (text) return text;
    if (inner.imageMessage) return '[Photo]';
    if (inner.videoMessage) return '[Video]';
    if (inner.audioMessage) return '[Voice/Audio]';
    if (inner.stickerMessage) return '[Sticker]';
    if (inner.documentMessage) return '[Document]';
    return '';
}

function recordGroupMessageForHistory(message) {
    try {
        const chatId = message?.key?.remoteJid;
        if (!chatId || !chatId.endsWith('@g.us')) return;

        const text = extractMessageText(message);
        if (!text || text.startsWith('.')) return;

        loadGroupHistory();
        let senderLabel = 'Member';
        if (message?.key?.fromMe) {
            senderLabel = 'TRESFOR-XD';
        } else if (message?.pushName) {
            senderLabel = String(message.pushName).slice(0, 30);
        } else {
            const phoneJid = message?.key?.participantAlt || message?.key?.participantPn || '';
            if (phoneJid && String(phoneJid).endsWith('@s.whatsapp.net')) {
                senderLabel = `+${String(phoneJid).split('@')[0].split(':')[0]}`;
            }
        }

        const list = GROUP_HISTORY.get(chatId) || [];
        list.push({
            sender: senderLabel,
            text,
            time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
        });

        if (list.length > MAX_HISTORY_PER_GROUP) {
            list.splice(0, list.length - MAX_HISTORY_PER_GROUP);
        }

        GROUP_HISTORY.set(chatId, list);
        saveGroupHistorySoon();
    } catch (_) {}
}

function normalizeParticipantJid(participant) {
    const raw = typeof participant === 'string'
        ? participant
        : (participant?.phoneNumber || participant?.jid || participant?.id || participant?.lid || '');
    const jid = String(raw || '').trim();
    if (!jid) return '';
    return jid.includes('@') ? jid : `${jid}@s.whatsapp.net`;
}

async function sendSilentJoinHistory(sock, groupId, participants = []) {
    try {
        if (!sock || !groupId || !Array.isArray(participants) || !participants.length) return false;
        if (!isJoinHistoryEnabled(groupId)) return false;

        // Only where the bot is admin (or group allows all-member sharing).
        const perm = await checkHistorySharePermission(sock, groupId).catch(() => null);
        if (!perm?.canShare) return false;

        loadGroupHistory();
        let items = GROUP_HISTORY.get(groupId) || [];
        if (!items.length) {
            // Fallback: messages persisted by the lightweight Baileys store.
            try {
                const storePath = path.join(process.cwd(), 'baileys_store.json');
                if (fs.existsSync(storePath)) {
                    const store = JSON.parse(fs.readFileSync(storePath, 'utf8'));
                    const raw = store?.messages?.[groupId];
                    const msgs = Array.isArray(raw) ? raw : Object.values(raw || {});
                    items = msgs
                        .map((m) => {
                            const text = extractMessageText(m);
                            if (!text || text.startsWith('.')) return null;
                            return {
                                sender: m?.key?.fromMe ? 'TRESFOR-XD' : (m?.pushName || 'Member'),
                                text,
                                time: m?.messageTimestamp
                                    ? new Date(Number(m.messageTimestamp) * 1000)
                                        .toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
                                    : ''
                            };
                        })
                        .filter(Boolean);
                }
            } catch (_) {}
        }
        if (!items.length) {
            console.warn('[HISTORY] No recorded messages for group yet:', groupId);
            return false;
        }

        let groupName = 'Group';
        try {
            const meta = await sock.groupMetadata(groupId);
            if (meta?.subject) groupName = meta.subject;
        } catch (_) {}

        const lines = items.slice(-25).map((entry) => `[${entry.time}] ${entry.sender}: ${entry.text}`);
        // Plain readable history (framing would wrap every message).
        const historyText = `📜 Recent history — ${groupName}\n\n${lines.join('\n')}\n\n> *© ᴘᴏᴡᴇʀᴇᴅ ʙʏ ᴛʀᴇꜱꜰᴏʀ-xᴅ*`;

        const botBare = String(sock.user?.id || '').split(':')[0].split('@')[0];
        let sent = false;
        const seen = new Set();
        for (const participant of participants) {
            const targetDm = normalizeParticipantJid(participant);
            if (!targetDm || seen.has(targetDm)) continue;
            seen.add(targetDm);
            if (targetDm.split('@')[0].split(':')[0] === botBare) continue;
            const dedupeKey = `${groupId}:${targetDm}`;
            if (Date.now() - (RECENT_HISTORY_SENDS.get(dedupeKey) || 0) < 60000) continue;
            RECENT_HISTORY_SENDS.set(dedupeKey, Date.now());
            try {
                await sock.sendMessage(targetDm, { text: historyText });
                sent = true;
            } catch (err) {
                console.warn('[HISTORY] DM failed:', err?.message || err);
            }
        }
        return sent;
    } catch (err) {
        console.warn('[HISTORY] Join history failed:', err?.message || err);
        return false;
    }
}

async function historyCommand(sock, chatId, message, argText = '') {
    try {
        if (!sock || !chatId || !message?.key) return;

        if (!chatId.endsWith('@g.us')) {
            await sock.sendMessage(
                chatId,
                { text: '❌ Use *.history on* or *.history off* inside a group.' },
                { quoted: message }
            );
            return;
        }

        const opt = String(argText || '').trim().toLowerCase();

        if (opt === 'on' || opt === 'enable') {
            setJoinHistoryEnabled(chatId, true);
            await sock.sendMessage(
                chatId,
                { text: '✅ Join history is now *ON* (new members will receive recent messages in DM).' },
                { quoted: message }
            );
            return;
        }

        if (opt === 'off' || opt === 'disable') {
            setJoinHistoryEnabled(chatId, false);
            await sock.sendMessage(
                chatId,
                { text: '🛑 Join history is now *OFF*.' },
                { quoted: message }
            );
            return;
        }

        const current = isJoinHistoryEnabled(chatId) ? 'ON' : 'OFF';
        await sock.sendMessage(
            chatId,
            { text: `📜 Join history is currently *${current}*.\nUse *.history on* or *.history off*.` },
            { quoted: message }
        );
    } catch (err) {
        console.error('[HISTORY] Error:', err?.message || err);
    }
}

module.exports = {
    historyCommand,
    recordGroupMessageForHistory,
    sendSilentJoinHistory,
    isJoinHistoryEnabled
};
