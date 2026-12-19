/* ============================================================================
 * Shared helpers for the extra TRESFOR-XD command modules.
 * ========================================================================== */
const settings = require('../settings');

let baileys = {};
try { baileys = require('@whiskeysockets/baileys'); } catch (_) {
    try { baileys = require('baileys'); } catch (_) { baileys = {}; }
}

const TZ = settings?.timezone || process.env.TZ || 'Africa/Lusaka';

function brand() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function banner(title, lines = []) {
    const b = brand();
    const body = lines.length ? `\n\n${lines.join('\n')}` : '';
    return `┏━━━━━━━━━━━━━❥❥❥\n┃ ❄️🌹${b}🌹❄️\n┃ ${title}\n┗━━━━━━━━━━━━━❥❥❥${body}\n\n🚘 ❄️🌹${b}🌹❄️`;
}

// ---------------------------------------------------------------- messages
function unwrap(m) {
    let cur = m || {};
    for (let i = 0; i < 6; i += 1) {
        const inner =
            cur.ephemeralMessage?.message ||
            cur.viewOnceMessage?.message ||
            cur.viewOnceMessageV2?.message ||
            cur.viewOnceMessageV2Extension?.message ||
            cur.documentWithCaptionMessage?.message ||
            cur.editedMessage?.message;
        if (!inner) break;
        cur = inner;
    }
    return cur;
}

function getText(message) {
    const m = unwrap(message?.message);
    return String(
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        m.documentMessage?.caption ||
        ''
    ).trim();
}

function getArgs(message) {
    return getText(message).split(/\s+/).slice(1).filter(Boolean);
}

function getRest(message) {
    return getText(message).split(/\s+/).slice(1).join(' ').trim();
}

function getContextInfo(message) {
    const m = unwrap(message?.message);
    const key = Object.keys(m).find((k) => m[k] && typeof m[k] === 'object' && m[k].contextInfo);
    return key ? m[key].contextInfo : null;
}

function getQuoted(message) {
    const ci = getContextInfo(message);
    return ci?.quotedMessage ? unwrap(ci.quotedMessage) : null;
}

function getQuotedText(message) {
    const q = getQuoted(message);
    if (!q) return '';
    return String(q.conversation || q.extendedTextMessage?.text || q.imageMessage?.caption || q.videoMessage?.caption || '').trim();
}

const MEDIA_KEYS = {
    image: 'imageMessage',
    video: 'videoMessage',
    audio: 'audioMessage',
    sticker: 'stickerMessage',
    document: 'documentMessage'
};

function getMediaTarget(message, kinds = Object.keys(MEDIA_KEYS)) {
    const candidates = [getQuoted(message), unwrap(message?.message)].filter(Boolean);
    for (const m of candidates) {
        for (const kind of kinds) {
            const node = m[MEDIA_KEYS[kind]];
            if (node) {
                return { kind, node, mimetype: String(node.mimetype || ''), animated: Boolean(node.isAnimated || node.gifPlayback) };
            }
        }
    }
    return null;
}

async function downloadMedia(target, maxBytes = 60 * 1024 * 1024) {
    if (!baileys.downloadContentFromMessage) throw new Error('Baileys downloadContentFromMessage not available');
    const stream = await baileys.downloadContentFromMessage(target.node, target.kind);
    const chunks = [];
    let size = 0;
    for await (const chunk of stream) {
        size += chunk.length;
        if (size > maxBytes) throw new Error(`Media is larger than ${formatBytes(maxBytes)}`);
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

function getSenderCandidates(message) {
    const k = message?.key || {};
    const rawList = [
        k.participant,
        k.participantAlt,
        k.participantPn,
        k.senderPn,
        message?.participant,
        k.remoteJid
    ].filter(Boolean);
    return [...new Set(rawList.map((x) => String(x).trim()).filter(Boolean))];
}

function getSenderId(message) {
    const k = message?.key || {};
    return (
        k.participant ||
        k.participantAlt ||
        k.participantPn ||
        k.senderPn ||
        message?.participant ||
        k.remoteJid ||
        ''
    );
}

function normJid(jid) {
    return String(jid || '').split('@')[0].split(':')[0];
}

function normDigits(jid) {
    const raw = String(jid || '').trim();
    if (!raw || raw.includes('@lid')) return '';
    return normJid(raw).replace(/\D/g, '');
}

function ownerJid(sock) {
    return `${normJid(sock?.user?.id)}@s.whatsapp.net`;
}

async function reply(sock, chatId, message, text) {
    return sock.sendMessage(chatId, { text }, { quoted: message });
}

async function react(sock, message, emoji) {
    try {
        if (message?.key) await sock.sendMessage(message.key.remoteJid, { react: { text: emoji, key: message.key } });
    } catch (_) {}
}

// ---------------------------------------------------------------- auth/groups
async function isOwnerOrSudo(sockOrSender, chatIdOrSock, messageOrChatId) {
    let sock = null;
    let chatId = '';
    let message = null;
    let explicitSender = '';

    if (sockOrSender && typeof sockOrSender === 'object' && typeof sockOrSender.groupMetadata === 'function') {
        sock = sockOrSender;
        chatId = chatIdOrSock || '';
        message = messageOrChatId || null;
        explicitSender = getSenderId(message);
    } else {
        explicitSender = String(sockOrSender || '');
        sock = chatIdOrSock || null;
        chatId = typeof messageOrChatId === 'string' ? messageOrChatId : '';
    }

    if (message?.key?.fromMe) return true;
    const candidates = [...new Set([explicitSender, ...(message ? getSenderCandidates(message) : [])].filter(Boolean))];
    if (!candidates.length) return false;

    try {
        const fn = require('./isOwner');
        for (const cand of candidates) {
            if (await fn(cand, sock, chatId)) return true;
        }
        return false;
    } catch (_) {
        const owner = String(settings?.ownerNumber || '').replace(/\D/g, '');
        return Boolean(owner) && candidates.some((c) => normDigits(c) === owner || normJid(c) === owner);
    }
}

async function requireOwner(sock, chatId, message) {
    if (await isOwnerOrSudo(sock, chatId, message)) return true;
    await reply(sock, chatId, message, banner('🔒 OWNER ONLY', ['This command is for the bot owner and sudo users.']));
    return false;
}

const metaCache = new Map();
const inflightMeta = new Map();

async function getGroupMeta(sock, chatId, force = false) {
    const c = metaCache.get(chatId);
    if (!force && c && Date.now() - c.t < 30000) return c.meta;
    if (!force && inflightMeta.has(chatId)) return inflightMeta.get(chatId);

    const req = (async () => {
        try {
            const meta = await sock.groupMetadata(chatId);
            if (meta && typeof meta === 'object') {
                metaCache.set(chatId, { meta, t: Date.now() });
                return meta;
            }
            return c?.meta || null;
        } catch (err) {
            if (c && Date.now() - c.t < 300000) return c.meta;
            throw err;
        } finally {
            inflightMeta.delete(chatId);
        }
    })();

    inflightMeta.set(chatId, req);
    return req;
}

function getParticipantIds(p) {
    if (!p || typeof p !== 'object') return [];
    return [p.id, p.jid, p.lid, p.phoneNumber, p.phone_number].filter(Boolean).map((x) => String(x).trim());
}

function participantMatches(p, candidate) {
    const raw = String(candidate || '').trim();
    if (!raw) return false;
    const n = normJid(raw);
    const d = normDigits(raw);
    const ids = getParticipantIds(p);
    return ids.some((x) =>
        x === raw ||
        (n && normJid(x) === n) ||
        (d && normDigits(x) === d)
    );
}

function isAdmParticipant(p) {
    return Boolean(p && (p.admin === 'admin' || p.admin === 'superadmin'));
}

async function getGroupContext(sock, chatId, message) {
    let meta = await getGroupMeta(sock, chatId);
    const candidates = getSenderCandidates(message);
    const sender = candidates[0] || getSenderId(message);
    const botIds = [sock?.user?.id, sock?.user?.lid].filter(Boolean);

    let sp = (meta?.participants || []).find((p) => candidates.some((c) => participantMatches(p, c)));
    let bp = (meta?.participants || []).find((p) => botIds.some((b) => participantMatches(p, b)));

    // Refresh metadata once if sender wasn't found in cached metadata
    if (!sp && String(chatId || '').endsWith('@g.us')) {
        try {
            meta = await getGroupMeta(sock, chatId, true);
            sp = (meta?.participants || []).find((p) => candidates.some((c) => participantMatches(p, c)));
            bp = (meta?.participants || []).find((p) => botIds.some((b) => participantMatches(p, b)));
        } catch (_) {}
    }

    const resolvedSenderJid =
        (sp && (sp.phoneNumber || sp.phone_number || sp.jid || sp.id)) ||
        sender;

    return {
        meta,
        sender: resolvedSenderJid,
        rawSender: sender,
        senderCandidates: candidates,
        senderParticipant: sp || null,
        isAdmin: isAdmParticipant(sp),
        isBotAdmin: isAdmParticipant(bp),
        isCreator: sp?.admin === 'superadmin',
        botParticipant: bp || null
    };
}

// ---------------------------------------------------------------- misc
function formatBytes(n) {
    if (!Number.isFinite(n)) return 'N/A';
    const u = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let v = n;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
    return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function tzNow(offsetDays = 0) {
    const d = new Date(Date.now() + offsetDays * 86400000);
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(d);
    const g = (t) => parts.find((p) => p.type === t).value;
    const hh = g('hour') === '24' ? '00' : g('hour');
    return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${hh}:${g('minute')}` };
}

function parseHHMM(s) {
    const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(s || '').trim());
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

function splitLong(text, max = 3500) {
    const out = [];
    let rest = String(text);
    while (rest.length > max) {
        let cut = rest.lastIndexOf('\n', max);
        if (cut < max * 0.5) cut = max;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut);
    }
    if (rest) out.push(rest);
    return out;
}

module.exports = {
    TZ, brand, banner, unwrap, getText, getArgs, getRest, getContextInfo, getQuoted, getQuotedText,
    getMediaTarget, downloadMedia, getSenderId, getSenderCandidates, normJid, normDigits, ownerJid, reply, react,
    isOwnerOrSudo, requireOwner, getGroupMeta, getGroupContext, participantMatches, getParticipantIds,
    formatBytes, sleep, pick, tzNow, parseHHMM, splitLong
};
