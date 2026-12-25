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
const { unwrapViewOnce, logNoKey, NO_KEY_TEXT, getViewOnceMedia, cacheViewOnceMedia } = require('../lib/viewOnce');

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
    // The .vv command can arrive wrapped (ephemeral) or as any message
    // type carrying a contextInfo, so search instead of listing types.
    const queue = [m];
    const seen = new Set();
    while (queue.length) {
        const node = queue.shift();
        if (!node || typeof node !== 'object' || seen.has(node)) continue;
        seen.add(node);
        if (node.contextInfo?.quotedMessage || node.contextInfo?.stanzaId) {
            return node.contextInfo;
        }
        for (const value of Object.values(node)) {
            if (value && typeof value === 'object' && !Buffer.isBuffer(value)) {
                queue.push(value);
            }
        }
    }
    return null;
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
// IDs WhatsApp first delivered as empty placeholders (no message body).
// index.js reports these via notePlaceholder(); the real view-once body
// usually follows in a later upsert and is cached by cacheViewOnce().
const placeholderIds = new Set();

function notePlaceholder(id) {
    if (!id) return;
    placeholderIds.add(String(id));
    if (placeholderIds.size > MAX_CACHE_SIZE) {
        placeholderIds.delete(placeholderIds.values().next().value);
    }
}

function cacheViewOnceMessage(message) {
    try {
        const id = message?.key?.id;
        if (!id || !message?.message) return Promise.resolve(null);
        const { mtype, isViewOnce } = unwrapViewOnce(message.message);
        // Only genuine view-once media. Normal group photos/videos must
        // never be cached or auto-forwarded by antivv.
        if (!isViewOnce || !mtype) return Promise.resolve(null);

        placeholderIds.delete(String(id));
        const entry = { message, cachedAt: Date.now() };
        // Key by chat + id (ids are only unique per chat in practice),
        // and keep a bare-id entry so older lookups still hit.
        const chatId = message.key.remoteJid;
        if (chatId) viewOnceCache.set(`${chatId}:${id}`, entry);
        viewOnceCache.set(id, entry);

        while (viewOnceCache.size > MAX_CACHE_SIZE * 2) {
            const oldestKey = viewOnceCache.keys().next().value;
            viewOnceCache.delete(oldestKey);
        }

        // Download the buffer now, while the media key WhatsApp just
        // delivered is still usable. .vv then serves it from cache.
        return cacheViewOnceMedia(message);
    } catch (_) {
        return Promise.resolve(null);
    }
}

async function resolveTargetMedia(ctx, message) {
    const stanzaId = ctx?.stanzaId;
    const chatId = message?.key?.remoteJid;
    const cachedEntry = stanzaId
        ? (viewOnceCache.get(`${chatId}:${stanzaId}`) || viewOnceCache.get(stanzaId))
        : null;
    const cachedMsg = cachedEntry?.message || null;

    if (!ctx?.quotedMessage && !cachedMsg) {
        return { error: '❌ Reply to a view-once image, video, or voice note.' };
    }

    // A quoted normal photo/video is not view-once; say so instead of
    // resending it or claiming it could not be decrypted.
    const quoted = ctx?.quotedMessage ? unwrapViewOnce(ctx.quotedMessage) : null;
    if (quoted && !quoted.isViewOnce && !cachedMsg) {
        return { error: '❌ This is not a view-once message.' };
    }

    // Arrival-cached buffer first: a quoted view-once message usually
    // has its media key stripped by WhatsApp, so it cannot be decrypted,
    // while the copy downloaded on arrival is already unlocked.
    const sources = [
        cachedMsg?.message,
        ctx?.quotedMessage
    ].filter(Boolean);

    let lastMsg = null;
    let lastType = null;

    for (const src of sources) {
        const { actualMsg, mtype, isViewOnce } = unwrapViewOnce(src);
        if (!isViewOnce || !mtype || !actualMsg?.[mtype]) continue;
        lastMsg = actualMsg;
        lastType = mtype;

        try {
            const media = await getViewOnceMedia(
                { stanzaId, key: { id: stanzaId, remoteJid: chatId } },
                actualMsg,
                mtype
            );
            if (media?.buffer) {
                const authorJid = resolveSenderJid(message, ctx, cachedMsg);
                return { media, authorJid, cachedMsg };
            }
        } catch (_) {}
    }

    if (!lastType) {
        return { error: '❌ Reply to a view-once image, video, or voice note.' };
    }

    logNoKey('vv', message, ctx, lastMsg?.[lastType]);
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
        const isPtt = Boolean(media.ptt);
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
                    statusLabel: 'View-once sent to owner DM'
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
    // Starts the arrival download for genuine view-once media only;
    // normal group media returns null and is never forwarded.
    const arrivalMedia = cacheViewOnceMessage(message);
    if (!antiVVEnabled || !message?.message || !message?.key) return;

    const msgId = message.key.id;
    const chatId = message.key.remoteJid;
    if (!msgId || !chatId) return;

    const { actualMsg, mtype, isViewOnce } = unwrapViewOnce(message.message);
    if (!isViewOnce || !mtype || !actualMsg?.[mtype]) return;

    const ownerJid = getOwnerJid(sock);
    if (!ownerJid) return;

    const dedupKey = `${chatId}:${msgId}`;
    if (forwardedMessageIds.has(dedupKey)) return;

    try {
        const media = (await arrivalMedia) || await getViewOnceMedia(message, actualMsg, mtype);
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
// Names index.js imports; keep both spellings working.
module.exports.cacheViewOnce = cacheViewOnceMessage;
module.exports.notePlaceholder = notePlaceholder;
module.exports.isAntiViewOnceEnabled = () => antiVVEnabled;
