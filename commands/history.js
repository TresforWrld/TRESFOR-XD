/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/history.js
 * Description : .history on/off toggle for WhatsApp native message
 *               history sharing. On join, recent messages are sent to
 *               the new member with the native MessageHistoryBundle
 *               (lib/groupHistoryShare.js) — never posted as text into
 *               the group and never DM'd as a transcript.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { autoShareGroupHistoryOnJoin, cacheGroupMessage } = require('../lib/groupHistoryShare');

const DATA_DIR = path.join(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'joinHistoryState.json');

function readHistoryState() {
    try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        if (!fs.existsSync(STATE_FILE)) {
            fs.writeFileSync(STATE_FILE, JSON.stringify({ enabledGroups: {} }, null, 2));
        }
        const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : { enabledGroups: {} };
    } catch (_) {
        return { enabledGroups: {} };
    }
}

function writeHistoryState(state) {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function isJoinHistoryEnabled(groupId) {
    // Always on by default; .history off opts a group out.
    return readHistoryState().enabledGroups?.[groupId] !== false;
}

function setJoinHistoryEnabled(groupId, enabled) {
    const state = readHistoryState();
    state.enabledGroups = state.enabledGroups || {};
    state.enabledGroups[groupId] = Boolean(enabled);
    writeHistoryState(state);
}

// Raw WAMessages feed the native bundle; no text transcript is kept.
function recordGroupMessageForHistory(message) {
    try { cacheGroupMessage(message); } catch (_) {}
}

async function sendGroupJoinHistory(sock, groupId, participants = []) {
    try {
        if (!sock || !groupId || !Array.isArray(participants) || !participants.length) return false;
        if (!isJoinHistoryEnabled(groupId)) return false;
        return await autoShareGroupHistoryOnJoin(sock, groupId, participants);
    } catch (err) {
        console.warn('[HISTORY] Native join history failed:', err?.message || err);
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
                { text: '✅ Join history is now *ON* (WhatsApp native message history will be sent to new members).' },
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
    sendGroupJoinHistory,
    // Back-compat alias used by add.js / main.js join paths.
    sendSilentJoinHistory: sendGroupJoinHistory,
    isJoinHistoryEnabled
};
