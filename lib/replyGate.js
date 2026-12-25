/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/replyGate.js
 * Description : Central "who may reply to which bot message" gate.
 *
 *   • Every message the bot sends while handling a command is remembered as
 *     belonging to the person who triggered it.
 *   • Reply-driven flows (song/video/tiktok menus, waifu claim, docfind format
 *     picker...) are only run when the reply quotes one of those messages AND
 *     comes from the person who started that command.
 *   • Everyone else's replies are ignored silently: no response, no hijacking.
 * ============================================================================ */

const { AsyncLocalStorage } = require('async_hooks');

const als = new AsyncLocalStorage();

const REPLY_WINDOW_MS = 10 * 60 * 1000; // a bot message accepts replies for 10 min
const MAX_ENTRIES = 3000;

// botMessageId -> { chatId, owners:Set<string>, command, expires }
const entries = new Map();

/* ------------------------------ Identity -------------------------------- */

function normalizeId(jid) {
    return String(jid || '').split('@')[0].split(':')[0];
}

// Every identifier the sender may appear under (PN and LID forms).
function senderIds(sock, message) {
    const key = message?.key || {};
    const ids = new Set();

    if (key.fromMe) {
        ids.add(normalizeId(sock?.user?.id));
        ids.add(normalizeId(sock?.user?.lid));
    } else {
        const isGroup = String(key.remoteJid || '').endsWith('@g.us');
        ids.add(normalizeId(key.participant));
        ids.add(normalizeId(key.participantAlt));
        ids.add(normalizeId(key.participantPn));
        ids.add(normalizeId(key.senderPn));
        if (!isGroup) {
            ids.add(normalizeId(key.remoteJid));
            ids.add(normalizeId(key.remoteJidAlt));
        }
    }
    ids.delete('');
    return ids;
}

/* ------------------------------ Quoted id ------------------------------- */

function unwrap(content) {
    let cur = content;
    for (let i = 0; i < 8 && cur && typeof cur === 'object'; i++) {
        const next =
            cur.ephemeralMessage?.message ||
            cur.viewOnceMessage?.message ||
            cur.viewOnceMessageV2?.message ||
            cur.deviceSentMessage?.message ||
            cur.documentWithCaptionMessage?.message ||
            cur.editedMessage?.message;
        if (!next) break;
        cur = next;
    }
    return cur;
}

function getQuotedId(message) {
    const content = unwrap(message?.message);
    if (!content || typeof content !== 'object') return null;
    for (const value of Object.values(content)) {
        if (!value || typeof value !== 'object') continue;
        const id = value.contextInfo?.stanzaId || value.stanzaId;
        if (id) return id;
    }
    return null;
}

/* -------------------------------- Registry ------------------------------- */

function prune() {
    const now = Date.now();
    for (const [id, e] of entries) {
        if (e.expires <= now) entries.delete(id);
    }
    // hard cap: drop oldest first (Map keeps insertion order)
    while (entries.size > MAX_ENTRIES) {
        entries.delete(entries.keys().next().value);
    }
}

const pruner = setInterval(prune, 60 * 1000);
if (typeof pruner.unref === 'function') pruner.unref();

function remember(botMessageId, ctx) {
    if (!botMessageId || !ctx) return;
    entries.set(botMessageId, {
        chatId: ctx.chatId,
        owners: ctx.owners,
        command: ctx.command,
        expires: Date.now() + REPLY_WINDOW_MS
    });
    if (entries.size > MAX_ENTRIES) prune();
}

/**
 * Patches sock.sendMessage (once per socket) so every message the bot sends
 * inside runWithContext(...) is remembered as belonging to that context.
 */
function installSendTracker(sock) {
    if (!sock || sock.__replyGatePatched || typeof sock.sendMessage !== 'function') return;

    const original = sock.sendMessage.bind(sock);
    sock.sendMessage = async function patchedSendMessage(jid, content, options) {
        const result = await original(jid, content, options);
        try {
            const ctx = als.getStore();
            const isNoise = content && (content.react || content.delete || content.edit);
            if (ctx && ctx.register && !isNoise && result?.key?.id) {
                remember(result.key.id, { ...ctx, chatId: jid });
            }
        } catch (_) {}
        return result;
    };
    sock.__replyGatePatched = true;
}

/**
 * Runs fn() so that every bot message sent during it (including later async
 * continuations and timers) is tracked as owned by `ctx.owners`.
 */
function runWithContext(ctx, fn) {
    return als.run(ctx, fn);
}

/**
 * Decide whether a reply may reach a reply-driven handler.
 *   families: array of command prefixes the quoted message must come from
 *             (e.g. ['.waifu','.roll']). Omit to accept any tracked message.
 * Returns { allowed, reason, entry }.
 */
function checkReply(sock, message, families) {
    const quotedId = getQuotedId(message);
    if (!quotedId) return { allowed: false, reason: 'not-a-reply' };

    const entry = entries.get(quotedId);
    if (!entry || entry.expires <= Date.now()) {
        return { allowed: false, reason: 'not-awaiting' };
    }
    if (entry.chatId !== message?.key?.remoteJid) {
        return { allowed: false, reason: 'wrong-chat' };
    }

    if (Array.isArray(families) && families.length > 0) {
        const cmd = String(entry.command || '');
        if (!families.some((prefix) => cmd.startsWith(prefix))) {
            return { allowed: false, reason: 'wrong-flow' };
        }
    }

    const mine = senderIds(sock, message);
    let isOwner = false;
    for (const id of mine) {
        if (entry.owners.has(id)) { isOwner = true; break; }
    }
    if (!isOwner) return { allowed: false, reason: 'not-owner', entry };

    return { allowed: true, reason: 'ok', entry };
}

/**
 * Remember a bot message sent outside sock.sendMessage (e.g. an
 * interactive option menu relayed directly) under the current context,
 * so button/list taps quoting it pass checkReply().
 */
function rememberCurrent(botMessageId, chatId) {
    const ctx = als.getStore();
    if (!botMessageId || !ctx || !ctx.register) return false;
    remember(botMessageId, { ...ctx, chatId });
    return true;
}

module.exports = {
    rememberCurrent,
    installSendTracker,
    runWithContext,
    checkReply,
    senderIds,
    getQuotedId,
    normalizeId
};
