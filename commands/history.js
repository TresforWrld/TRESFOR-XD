/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/history.js
 * Description : Stores recent group messages and posts recent history
 *               INSIDE the group for newly joined members. Never DMs users.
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


function formatHistoryTime(value) {
    try {
        let ms = null;
        if (value && typeof value === 'object') {
            // Baileys Long timestamps: { low, high }
            if (typeof value.low === 'number') ms = (Number(value.high || 0) * 4294967296 + (value.low >>> 0)) * 1000;
            else if (value instanceof Date) ms = value.getTime();
        } else if (typeof value === 'number' && Number.isFinite(value)) {
            ms = value < 1e12 ? value * 1000 : value;
        } else if (typeof value === 'string' && /^\d{1,2}:\d{2}$/.test(value.trim())) {
            return value.trim();
        } else if (value) {
            const parsed = Date.parse(value);
            if (Number.isFinite(parsed)) ms = parsed;
        }
        if (!ms || !Number.isFinite(ms)) return '';
        const d = new Date(ms);
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lusaka' });
    } catch (_) { return ''; }
}

// Strip bot box framing / Mode line / footer from a stored message and
// collapse it to one readable line. Moderation notices become a summary.
function cleanHistoryText(raw) {
    let text = String(raw || '');
    const removal = text.match(/@?[\w+]+\s+was removed for posting a link\.?/i);
    if (removal) return `👢 ${removal[0].replace(/^@?/, '@')}`;
    const warnRemoval = text.match(/@?[\w+]+\s+reached\s+\d+\/\d+\s+link warnings and was removed\.?/i);
    if (warnRemoval) return `👢 ${warnRemoval[0].replace(/^@?/, '@')}`;
    text = text
        .split('\n')
        .map((l) => l.replace(/^┃\s?/, '').trim())
        .filter((l) => l
            && !/^[╭┣┗┏]/.test(l)
            && !/Mode\s*:\s*(Public|Private)/i.test(l)
            && !/𝐌𝐨𝐝𝐞/.test(l)
            && !/©\s*ᴘᴏᴡᴇʀᴇᴅ/i.test(l)
            && !/^『.*』$/.test(l)
            && !/𝗧𝗥𝗘𝗦𝗙𝗢𝗥-𝗫𝗗/.test(l))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (text.length > 300) text = `${text.slice(0, 297)}...`;
    return text;
}

function historyLine(entry) {
    const text = cleanHistoryText(entry?.text);
    if (!text) return '';
    const time = formatHistoryTime(entry?.timestamp ?? entry?.time);
    const sender = String(entry?.sender || 'Member').slice(0, 30);
    return time ? `[${time}] ${sender}: ${text}` : `${sender}: ${text}`;
}

function recordGroupMessageForHistory(message) {
    try {
        const chatId = message?.key?.remoteJid;
        if (!chatId || !chatId.endsWith('@g.us')) return;

        const text = cleanHistoryText(extractMessageText(message));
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
            timestamp: Date.now(),
            time: formatHistoryTime(Date.now())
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

async function sendGroupJoinHistory(sock, groupId, participants = []) {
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
                            const text = cleanHistoryText(extractMessageText(m));
                            if (!text || text.startsWith('.')) return null;
                            return {
                                sender: m?.key?.fromMe ? 'TRESFOR-XD' : (m?.pushName || 'Member'),
                                text,
                                timestamp: m?.messageTimestamp,
                                time: formatHistoryTime(m?.messageTimestamp)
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

        const lines = items.slice(-25).map(historyLine).filter(Boolean);
        if (!lines.length) return false;
        // Plain readable history, posted INSIDE the group only.
        // The bot must never DM users with history (or welcome) messages.
        const mentions = [];
        const tags = [];
        const botBare = String(sock.user?.id || '').split(':')[0].split('@')[0];
        for (const participant of participants) {
            const jid = normalizeParticipantJid(participant);
            if (!jid || mentions.includes(jid)) continue;
            if (jid.split('@')[0].split(':')[0] === botBare) continue;
            mentions.push(jid);
            tags.push(`@${jid.split('@')[0].split(':')[0]}`);
        }
        const dedupeKey = `${groupId}:group`;
        if (Date.now() - (RECENT_HISTORY_SENDS.get(dedupeKey) || 0) < 60000) return false;
        RECENT_HISTORY_SENDS.set(dedupeKey, Date.now());
        const welcomeLine = tags.length ? `Welcome ${tags.join(' ')} 👋\n\n` : '';
        const historyText = `${welcomeLine}📜 Recent history — ${groupName}\n\n${lines.join('\n')}\n\n> *© ᴘᴏᴡᴇʀᴇᴅ ʙʏ ᴛʀᴇꜱꜰᴏʀ-xᴅ*`;
        await sock.sendMessage(groupId, { text: historyText, ...(mentions.length ? { mentions } : {}) });
        const sent = true;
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
                { text: '✅ Join history is now *ON* (recent messages will be posted in this group for new members).' },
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
    // Back-compat alias: now posts in-group, never DMs.
    sendSilentJoinHistory: sendGroupJoinHistory,
    isJoinHistoryEnabled
};
