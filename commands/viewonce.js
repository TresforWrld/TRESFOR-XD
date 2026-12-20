/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/viewonce.js
 * Description : Caches view-once images, videos, and voice notes/audio as they
 *               arrive and unlocks/resends them via .vv, .vv2, .antivv, and
 *               .antiviewonce.
 * ============================================================================ */
const fs = require('fs');
const path = require('path');
const { unwrapViewOnce, logNoKey, NO_KEY_TEXT, getViewOnceMedia } = require('../lib/viewOnce');

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'antivv.json');
const FOOTER_LINE = 'Here you go 👀';

function loadAntiVVState() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            const data = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
            return !!data.enabled;
        }
    } catch (e) {
        console.error('[antivv] Failed to read config:', e.message);
    }
    return false;
}

function saveAntiVVState(enabled) {
    try {
        fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
        fs.writeFileSync(CONFIG_PATH, JSON.stringify({ enabled: !!enabled }, null, 2));
    } catch (e) {
        console.error('[antivv] Failed to save config:', e.message);
    }
}

let antiVVEnabled = loadAntiVVState();

function normalizeJid(jid) {
    return String(jid || '').replace(/:\d+@/, '@');
}

function getOwnerJid(sock) {
    const raw = sock?.user?.id || '';
    if (!raw) return null;
    const number = raw.split(':')[0].split('@')[0];
    return `${number}@s.whatsapp.net`;
}

function dmJid(message, senderId) {
    let jid = senderId || message.key?.participant || message.key?.remoteJid || '';
    if (String(jid).endsWith('@g.us')) {
        jid = message.key?.participant || '';
    }
    return normalizeJid(jid);
}

function getQuotedContext(message) {
    const m = message?.message;
    return (
        m?.extendedTextMessage?.contextInfo ||
        m?.imageMessage?.contextInfo ||
        m?.videoMessage?.contextInfo ||
        m?.audioMessage?.contextInfo ||
        m?.documentMessage?.contextInfo ||
        null
    );
}

function buildViewOnceFrame({
    userDisplay = '@User',
    statusLabel = 'View-once unlocked',
    caption = ''
}) {
    const lines = [
        `╭┅┅┅『 *TRESFOR-XD* 』┅┅┅┈⊷`,
        `┃ ⌬ 𝐔𝐬𝐞𝐫   : ${userDisplay}`,
        `┃ ⌬ 𝐒𝐭𝐚𝐭𝐮𝐬 : ${statusLabel}`
    ];

    if (caption && String(caption).trim()) {
        lines.push(`┃ ⌬ 𝐂𝐚𝐩𝐭𝐢𝐨𝐧: ${String(caption).trim()}`);
    }

    lines.push(`┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`);
    lines.push(FOOTER_LINE);
    return lines.join('\n');
}

function resolveSenderDisplay(message) {
    const senderJid = message?.key?.participant || message?.key?.remoteJid || '';
    const num = String(senderJid).split('@')[0].split(':')[0];
    return num ? `@${num}` : '@User';
}

const viewOnceCache = new Map();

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
        if (viewOnceCache.size > 500) {
            const oldestKey = viewOnceCache.keys().next().value;
            viewOnceCache.delete(oldestKey);
        }
    } catch (_) {}
}

async function resolveTargetMedia(ctx, message) {
    const stanzaId = ctx?.stanzaId;
    const cached = stanzaId ? viewOnceCache.get(stanzaId)?.message : null;

    const quotedSource = ctx?.quotedMessage || cached?.message || null;
    if (!quotedSource) {
        return { error: '❌ Reply to a view-once image, video, or voice note.' };
    }

    const { actualMsg, mtype } = unwrapViewOnce(quotedSource);
    if (!mtype) {
        return { error: '❌ That message is not a supported view-once media type.' };
    }

    try {
        const media = await getViewOnceMedia(ctx, actualMsg, mtype);
        if (!media) {
            logNoKey('vv', message, ctx, actualMsg[mtype]);
            return { error: NO_KEY_TEXT };
        }
        return { media };
    } catch (err) {
        logNoKey('vv', message, ctx, actualMsg[mtype]);
        return { error: NO_KEY_TEXT };
    }
}

async function sendUnlockedMedia(sock, targetJid, media, statusLabel, userDisplay, quoted = null) {
    const frameText = buildViewOnceFrame({
        userDisplay,
        statusLabel,
        caption: media.caption || ''
    });

    if (media.mtype === 'imageMessage') {
        await sock.sendMessage(
            targetJid,
            { image: media.buffer, caption: frameText },
            quoted ? { quoted } : undefined
        );
        return;
    }

    if (media.mtype === 'videoMessage') {
        await sock.sendMessage(
            targetJid,
            { video: media.buffer, caption: frameText },
            quoted ? { quoted } : undefined
        );
        return;
    }

    if (media.mtype === 'audioMessage') {
        await sock.sendMessage(
            targetJid,
            { audio: media.buffer, ptt: true, mimetype: 'audio/ogg; codecs=opus' },
            quoted ? { quoted } : undefined
        );
        await sock.sendMessage(targetJid, { text: frameText });
    }
}

async function handleViewOnceCommand(sock, chatId, message, { toOwnerDm = false } = {}) {
    const ctx = getQuotedContext(message);
    const userDisplay = resolveSenderDisplay(message);
    const statusLabel = toOwnerDm ? 'View-once unlocked (DM)' : 'View-once unlocked';

    const { media, error } = await resolveTargetMedia(ctx, message);
    if (error) {
        await sock.sendMessage(chatId, { text: error }, { quoted: message });
        return;
    }

    const destination = toOwnerDm ? (getOwnerJid(sock) || chatId) : chatId;
    await sendUnlockedMedia(
        sock,
        destination,
        media,
        statusLabel,
        userDisplay,
        toOwnerDm ? null : message
    );

    if (toOwnerDm && destination !== chatId) {
        await sock.sendMessage(
            chatId,
            {
                text: buildViewOnceFrame({
                    userDisplay,
                    statusLabel: 'View-once sent to owner DM'
                })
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
    const userDisplay = resolveSenderDisplay(message);

    if (arg === 'on' || arg === 'enable' || arg === '1') {
        antiVVEnabled = true;
        saveAntiVVState(true);
    } else if (arg === 'off' || arg === 'disable' || arg === '0') {
        antiVVEnabled = false;
        saveAntiVVState(false);
    }

    const statusLabel = antiVVEnabled
        ? 'Anti-view-once enabled (unlocked)'
        : 'Anti-view-once disabled';

    await sock.sendMessage(
        chatId,
        {
            text: buildViewOnceFrame({
                userDisplay,
                statusLabel
            })
        },
        { quoted: message }
    );
}

async function handleIncomingViewOnce(sock, message) {
    cacheViewOnceMessage(message);
    if (!antiVVEnabled || !message?.message) return;

    const { actualMsg, mtype } = unwrapViewOnce(message.message);
    if (!mtype) return;

    const ownerJid = getOwnerJid(sock);
    if (!ownerJid) return;

    try {
        const media = await getViewOnceMedia(message.key, actualMsg, mtype);
        if (!media) return;
        const sender = dmJid(message, message.key?.participant);
        await sendUnlockedMedia(
            sock,
            ownerJid,
            media,
            'Anti-view-once captured',
            sender ? `@${sender.split('@')[0]}` : '@User'
        );
    } catch (e) {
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
