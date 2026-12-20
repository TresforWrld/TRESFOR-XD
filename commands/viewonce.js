/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/viewonce.js
 * Description : Caches view-once images, videos, and voice notes/audio as they
 *               arrive and unlocks/resends them via .vv, .vv2, .antivv, and
 *               .antiviewonce (including owner-sent media & owner DM forwarding).
 * ============================================================================ */
const fs = require('fs');
const path = require('path');
const { unwrapViewOnce, logNoKey, NO_KEY_TEXT, getViewOnceMedia } = require('../lib/viewOnce');

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'antivv.json');
const FOOTER_LINE = 'Here you go 👀';
const MAX_CACHE_SIZE = 1000;

function loadAntiVVState() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            const data = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
            return Boolean(data.enabled);
        }
    } catch (e) {
        console.error('[antivv] Failed to read config:', e.message);
    }
    return false;
}

function saveAntiVVState(enabled) {
    try {
        fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
        fs.writeFileSync(CONFIG_PATH, JSON.stringify({ enabled: Boolean(enabled) }, null, 2));
    } catch (e) {
        console.error('[antivv] Failed to save config:', e.message);
    }
}

let antiVVEnabled = loadAntiVVState();

function bareNumber(jid) {
    return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

function normalizeJid(jid) {
    const s = String(jid || '').trim();
    if (!s) return '';
    if (s.endsWith('@lid')) {
        const num = bareNumber(s);
        return num ? `${num}@lid` : s;
    }
    const num = bareNumber(s);
    return num ? `${num}@s.whatsapp.net` : s.replace(/:\d+@/, '@');
}

function getOwnerJid(sock) {
    const candidates = [
        sock?.user?.id,
        sock?.user?.lid
    ].filter(Boolean);

    for (const raw of candidates) {
        const num = bareNumber(raw);
        if (num) return `${num}@s.whatsapp.net`;
    }
    return null;
}

function resolveSenderJid(message, ctx = null, cachedMsg = null) {
    const raw =
        ctx?.participant ||
        cachedMsg?.key?.participant ||
        cachedMsg?.participant ||
        message?.key?.participant ||
        message?.participant ||
        message?.key?.remoteJid ||
        '';
    return normalizeJid(raw);
}

function formatMentionDisplay(jid) {
    const num = bareNumber(jid);
    return num ? `@${num}` : '@User';
}

function getQuotedContext(message) {
    const m = message?.message;
    if (!m) return null;
    return (
        m.extendedTextMessage?.contextInfo ||
        m.imageMessage?.contextInfo ||
        m.videoMessage?.contextInfo ||
        m.audioMessage?.contextInfo ||
        m.documentMessage?.contextInfo ||
        m.stickerMessage?.contextInfo ||
        null
    );
}

function buildViewOnceFrame({
    userDisplay = '@User',
    statusLabel = 'View-once unlocked',
    caption = '',
    chatLabel = ''
}) {
    const lines = [
        `╭┅┅┅『 *TRESFOR-XD* 』┅┅┅┈⊷`,
        `┃ ⌬ 𝐔𝐬𝐞𝐫   : ${userDisplay}`,
        `┃ ⌬ 𝐒𝐭𝐚𝐭𝐮𝐬 : ${statusLabel}`
    ];

    if (chatLabel) {
        lines.push(`┃ ⌬ 𝐂𝐡𝐚𝐭   : ${chatLabel}`);
    }

    if (caption && String(caption).trim()) {
        lines.push(`┃ ⌬ 𝐂𝐚𝐩𝐭𝐢𝐨𝐧: ${String(caption).trim()}`);
    }

    lines.push(`┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`);
    lines.push(FOOTER_LINE);
    return lines.join('\n');
}

const viewOnceCache = new Map();
const forwardedMessageIds = new Set();

function cacheViewOnceMessage(message) {
    try {
        const id = message?.key?.id;
        if (!id || !message?.message) return;
        const { mtype } = unwrapViewOnce(message.message);
        if (!mtype) return;

        viewOnceCache.set(id, {
            message,
            cachedAt: Date.now()
        });

        if (viewOnceCache.size > MAX_CACHE_SIZE) {
            const oldestKey = viewOnceCache.keys().next().value;
            viewOnceCache.delete(oldestKey);
        }
    } catch (_) {}
}

async function resolveTargetMedia(ctx, message) {
    const stanzaId = ctx?.stanzaId;
    const cachedEntry = stanzaId ? viewOnceCache.get(stanzaId) : null;
    const cachedMsg = cachedEntry?.message || null;

    const quotedSource = ctx?.quotedMessage || cachedMsg?.message || null;
    if (!quotedSource) {
        return { error: '❌ Reply to a view-once image, video, or voice note.' };
    }

    const { actualMsg, mtype } = unwrapViewOnce(quotedSource);
    if (!mtype || !actualMsg?.[mtype]) {
        return { error: '❌ That message is not a supported view-once media type.' };
    }

    const sourceJid = ctx?.remoteJid || message?.key?.remoteJid || cachedMsg?.key?.remoteJid;
    const sourceParticipant = ctx?.participant || cachedMsg?.key?.participant || message?.key?.participant;

    const syntheticKey = {
        remoteJid: cachedMsg?.key?.remoteJid || sourceJid,
        fromMe: Boolean(cachedMsg?.key?.fromMe),
        id: stanzaId || cachedMsg?.key?.id || message?.key?.id,
        ...(sourceParticipant ? { participant: sourceParticipant } : {})
    };

    const keyCandidates = [
        cachedMsg?.key,
        syntheticKey,
        ctx
    ].filter(Boolean);

    for (const keyRef of keyCandidates) {
        try {
            const media = await getViewOnceMedia(keyRef, actualMsg, mtype);
            if (media?.buffer) {
                const authorJid = resolveSenderJid(message, ctx, cachedMsg);
                return { media, authorJid, cachedMsg };
            }
        } catch (_) {}
    }

    logNoKey('vv', message, ctx, actualMsg[mtype]);
    return { error: NO_KEY_TEXT };
}

async function sendUnlockedMedia(sock, targetJid, media, statusLabel, userDisplay, options = {}) {
    const { quoted = null, chatLabel = '', mentionJid = null } = options;
    const frameText = buildViewOnceFrame({
        userDisplay,
        statusLabel,
        caption: media.caption || '',
        chatLabel
    });

    const mentions = mentionJid && String(mentionJid).endsWith('@s.whatsapp.net')
        ? [mentionJid]
        : undefined;

    const sendOpts = quoted ? { quoted } : undefined;

    if (media.mtype === 'imageMessage') {
        await sock.sendMessage(
            targetJid,
            {
                image: media.buffer,
                caption: frameText,
                ...(mentions ? { mentions } : {})
            },
            sendOpts
        );
        return;
    }

    if (media.mtype === 'videoMessage') {
        await sock.sendMessage(
            targetJid,
            {
                video: media.buffer,
                caption: frameText,
                ...(mentions ? { mentions } : {})
            },
            sendOpts
        );
        return;
    }

    if (media.mtype === 'audioMessage') {
        const isPtt = Boolean(media.ptt ?? media.seconds !== undefined);
        await sock.sendMessage(
            targetJid,
            {
                audio: media.buffer,
                ptt: isPtt,
                mimetype: media.mimetype || 'audio/ogg; codecs=opus'
            },
            sendOpts
        );
        await sock.sendMessage(
            targetJid,
            {
                text: frameText,
                ...(mentions ? { mentions } : {})
            }
        );
    }
}

async function handleViewOnceCommand(sock, chatId, message, { toOwnerDm = false } = {}) {
    const ctx = getQuotedContext(message);
    const statusLabel = toOwnerDm ? 'View-once unlocked (DM)' : 'View-once unlocked';

    const { media, error, authorJid } = await resolveTargetMedia(ctx, message);
    if (error) {
        await sock.sendMessage(chatId, { text: error }, { quoted: message });
        return;
    }

    const userDisplay = formatMentionDisplay(authorJid || message?.key?.participant || message?.key?.remoteJid);
    const ownerJid = getOwnerJid(sock);
    const destination = toOwnerDm ? (ownerJid || chatId) : chatId;
    const chatLabel = toOwnerDm && chatId !== destination
        ? (chatId.endsWith('@g.us') ? 'Group' : 'DM')
        : '';

    await sendUnlockedMedia(
        sock,
        destination,
        media,
        statusLabel,
        userDisplay,
        {
            quoted: toOwnerDm ? null : message,
            chatLabel,
            mentionJid: authorJid
        }
    );

    if (toOwnerDm && destination !== chatId) {
        await sock.sendMessage(
            chatId,
            {
                text: buildViewOnceFrame({
                    userDisplay,
                    statusLabel: 'View-once sent to owner DM',
                    mentions: authorJid ? [authorJid] : undefined
                }),
                ...(authorJid ? { mentions: [authorJid] } : {})
            },
            { quoted: message }
        );
    }
}

async function viewonceCommand(sock, chatId, message) {
    await handleViewOnceCommand(sock, chatId, message, { toOwnerDm: false });
}

async function viewonceDmCommand(sock, chatId, message) {
    await handleViewOnceCommand(sock, chatId, message, { toOwnerDm: true });
}

async function antiviewonceCommand(sock, chatId, message, args = '') {
    const arg = String(args || '').trim().toLowerCase();
    const senderJid = resolveSenderJid(message);
    const userDisplay = formatMentionDisplay(senderJid);

    if (arg === 'on' || arg === 'enable' || arg === '1') {
        antiVVEnabled = true;
        saveAntiVVState(true);
    } else if (arg === 'off' || arg === 'disable' || arg === '0') {
        antiVVEnabled = false;
        saveAntiVVState(false);
    }

    const statusLabel = antiVVEnabled
        ? 'Anti-view-once enabled (auto DM to owner)'
        : 'Anti-view-once disabled';

    await sock.sendMessage(
        chatId,
        {
            text: buildViewOnceFrame({
                userDisplay,
                statusLabel
            }),
            ...(senderJid ? { mentions: [senderJid] } : {})
        },
        { quoted: message }
    );
}

async function handleIncomingViewOnce(sock, message) {
    cacheViewOnceMessage(message);
    if (!antiVVEnabled || !message?.message || !message?.key) return;

    const msgId = message.key.id;
    const chatId = message.key.remoteJid;
    if (!msgId || !chatId) return;

    const { actualMsg, mtype } = unwrapViewOnce(message.message);
    if (!mtype || !actualMsg?.[mtype]) return;

    const ownerJid = getOwnerJid(sock);
    if (!ownerJid) return;

    // Avoid forwarding our own already-unlocked DM echoes
    const dedupKey = `${chatId}:${msgId}`;
    if (forwardedMessageIds.has(dedupKey)) return;

    try {
        const media = await getViewOnceMedia(message.key, actualMsg, mtype);
        if (!media?.buffer) return;

        forwardedMessageIds.add(dedupKey);
        if (forwardedMessageIds.size > MAX_CACHE_SIZE) {
            const first = forwardedMessageIds.values().next().value;
            forwardedMessageIds.delete(first);
        }

        const senderJid = resolveSenderJid(message);
        const isSelf = Boolean(message.key.fromMe) || (senderJid && bareNumber(senderJid) === bareNumber(ownerJid));
        const userDisplay = isSelf ? `${formatMentionDisplay(ownerJid)} (Owner)` : formatMentionDisplay(senderJid);
        const chatLabel = chatId === ownerJid
            ? 'Owner DM'
            : (chatId.endsWith('@g.us') ? 'Group' : 'Private DM');

        await sendUnlockedMedia(
            sock,
            ownerJid,
            media,
            'Anti-view-once captured (DM)',
            userDisplay,
            {
                chatLabel,
                mentionJid: isSelf ? null : senderJid
            }
        );
    } catch (e) {
        forwardedMessageIds.delete(dedupKey);
        console.error('[antivv] Failed to forward view-once:', e.message);
    }
}

module.exports = viewonceCommand;
module.exports.viewonceCommand = viewonceCommand;
module.exports.viewonceDmCommand = viewonceDmCommand;
module.exports.antiviewonceCommand = antiviewonceCommand;
module.exports.handleIncomingViewOnce = handleIncomingViewOnce;
module.exports.cacheViewOnceMessage = cacheViewOnceMessage;
module.exports.isAntiViewOnceEnabled = () => antiVVEnabled;
