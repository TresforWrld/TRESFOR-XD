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
const MAX_HISTORY_PER_GROUP = 25;

const GROUP_HISTORY = new Map();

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
    const state = readHistoryState();
    return Boolean(state.enabledGroups?.[groupId]);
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
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
}

function recordGroupMessageForHistory(message) {
    try {
        const chatId = message?.key?.remoteJid;
        if (!chatId || !chatId.endsWith('@g.us')) return;
        if (message?.key?.fromMe) return;

        const text = extractMessageText(message);
        if (!text || text.startsWith('.')) return;

        const senderJid = message?.key?.participant || '';
        const senderLabel = senderJid ? `+${senderJid.split('@')[0].split(':')[0]}` : 'Member';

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
    } catch (_) {}
}

async function sendSilentJoinHistory(sock, groupId, participants = []) {
    try {
        if (!sock || !groupId || !Array.isArray(participants) || !participants.length) return;
        if (!isJoinHistoryEnabled(groupId)) return;

        const items = GROUP_HISTORY.get(groupId) || [];
        if (!items.length) return;

        const lines = items.slice(-15).map((entry) => `[${entry.time}] ${entry.sender}: ${entry.text}`);
        const historyText = lines.join('\n');

        for (const userJid of participants) {
            if (!userJid) continue;
            const targetDm = String(userJid).includes('@') ? userJid : `${userJid}@s.whatsapp.net`;
            try {
                await sock.sendMessage(targetDm, { text: historyText });
            } catch (_) {}
        }
    } catch (_) {}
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
                { text: '✅ Join history is now *ON* (new members will silently receive recent messages).' },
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
