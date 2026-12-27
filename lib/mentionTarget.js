/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/mentionTarget.js
 * Description : Resolve a group participant / message JID to a WhatsApp
 *               mention that renders as the member's name. Group metadata
 *               often carries a privacy @lid id plus a phoneNumber field;
 *               mentioning the raw @lid prints a long number in the chat,
 *               so prefer the phone JID (metadata, then the Baileys LID
 *               mapping) and only fall back to the @lid when WhatsApp has
 *               not given us the number.
 * ============================================================================ */

'use strict';

const ID_FIELDS = ['phoneNumber', 'phone_number', 'jid', 'id', 'lid', 'number'];
const NAME_FIELDS = ['notify', 'verifiedName', 'name', 'pushName', 'username'];

function bareId(value) {
    return String(value || '').trim().split('@')[0].split(':')[0].replace(/\D/g, '');
}

function cleanJid(value) {
    const str = String(value || '').trim();
    if (!str.includes('@')) return '';
    const [user, domain] = str.split('@');
    const cleanUser = user.split(':')[0];
    return cleanUser && domain ? `${cleanUser}@${domain}` : '';
}

function phoneJidFrom(value, { bareDigitsOk = false } = {}) {
    const str = String(value || '').trim();
    if (!str) return '';
    if (str.endsWith('@s.whatsapp.net')) {
        const digits = bareId(str);
        return digits ? `${digits}@s.whatsapp.net` : '';
    }
    if (str.includes('@')) return '';
    if (!bareDigitsOk) return '';
    const digits = str.replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 15 ? `${digits}@s.whatsapp.net` : '';
}

function lidJidFrom(value) {
    const str = String(value || '').trim();
    if (!str.endsWith('@lid')) return '';
    const digits = bareId(str);
    return digits ? `${digits}@lid` : '';
}

function candidateValues(source) {
    if (!source) return [];
    if (typeof source === 'string') return [source];
    return ID_FIELDS.map((field) => source[field]).filter(Boolean);
}

function identityKeys(source) {
    return [...new Set(candidateValues(source).map(bareId).filter(Boolean))];
}

function findParticipant(source, participants) {
    if (!Array.isArray(participants) || !participants.length) return null;
    if (source && typeof source === 'object' && participants.includes(source)) return source;
    const keys = new Set(identityKeys(source));
    if (!keys.size) return null;
    return participants.find((p) => identityKeys(p).some((key) => keys.has(key))) || null;
}

function pickName(objects, digits) {
    for (const obj of objects) {
        if (!obj || typeof obj !== 'object') continue;
        for (const field of NAME_FIELDS) {
            const name = String(obj[field] || '').trim();
            if (!name) continue;
            // A "name" that is just the number is not a display name.
            if (digits && name.replace(/\D/g, '') === digits) continue;
            return name;
        }
    }
    return '';
}

function contactStoreName(sock, jids, digits) {
    const stores = [sock?.contacts, sock?.store?.contacts].filter(Boolean);
    for (const store of stores) {
        for (const jid of jids.filter(Boolean)) {
            try {
                const entry = typeof store.get === 'function' ? store.get(jid) : store[jid];
                const name = pickName([entry], digits);
                if (name) return name;
            } catch (_) {}
        }
    }
    return '';
}

/**
 * Resolve one mention target.
 * source: participant object, JID string, or bare phone digits.
 * options: { chatId, participants } — participants are used to match an
 * @lid to its phoneNumber; when omitted and chatId is a group, metadata
 * is fetched only if the source cannot be resolved on its own.
 * Returns { jid, text, name, isLid } or null. `text` is the token to put
 * in the message body; WhatsApp replaces @<phone> with the member's
 * display name when jid is present in the mentions array.
 */
async function resolveMention(sock, source, options = {}) {
    let participants = Array.isArray(options.participants) ? options.participants : null;
    let matched = findParticipant(source, participants);
    let objects = [source, matched].filter((o) => o && typeof o === 'object');
    let values = [...candidateValues(source), ...candidateValues(matched)];

    const phoneFromValues = () => {
        // phoneNumber fields first (they may be bare digits), then any
        // explicit @s.whatsapp.net JID among the candidates.
        for (const obj of objects) {
            for (const field of ['phoneNumber', 'phone_number', 'number']) {
                const jid = phoneJidFrom(obj[field], { bareDigitsOk: true });
                if (jid) return jid;
            }
        }
        for (const value of values) {
            const jid = phoneJidFrom(value, { bareDigitsOk: typeof source === 'string' });
            if (jid) return jid;
        }
        return '';
    };

    let jid = phoneFromValues();
    let lid = values.map(lidJidFrom).find(Boolean) || '';

    if (!jid && lid && !matched && !participants && options.chatId
        && String(options.chatId).endsWith('@g.us') && typeof sock?.groupMetadata === 'function') {
        try {
            const metadata = await sock.groupMetadata(options.chatId);
            participants = Array.isArray(metadata?.participants) ? metadata.participants : [];
            matched = findParticipant(source, participants);
            if (matched) {
                objects = [source, matched].filter((o) => o && typeof o === 'object');
                values = [...candidateValues(source), ...candidateValues(matched)];
                lid = values.map(lidJidFrom).find(Boolean) || lid;
                jid = phoneFromValues();
            }
        } catch (_) {}
    }

    if (!jid && lid && typeof sock?.signalRepository?.lidMapping?.getPNForLID === 'function') {
        try {
            const pn = await sock.signalRepository.lidMapping.getPNForLID(lid);
            jid = phoneJidFrom(pn, { bareDigitsOk: true });
        } catch (_) {}
    }

    if (!jid) jid = lid;
    if (!jid) return null;

    const digits = bareId(jid);
    const name = pickName(objects, digits)
        || contactStoreName(sock, [jid, lid, ...values.map(cleanJid)], digits);
    const isLid = jid.endsWith('@lid');
    // Unresolved @lid with a known name: show the name instead of the
    // raw privacy number; the mentions array still carries the @lid.
    const text = isLid && name ? name : `@${digits}`;
    return { jid, text, name, isLid };
}

async function resolveMentions(sock, sources, options = {}) {
    const out = [];
    const seen = new Set();
    for (const source of sources || []) {
        const resolved = await resolveMention(sock, source, options);
        if (resolved && !seen.has(resolved.jid)) {
            seen.add(resolved.jid);
            out.push(resolved);
        }
    }
    return out;
}

module.exports = {
    bareId,
    cleanJid,
    identityKeys,
    resolveMention,
    resolveMentions
};

/* --------------------------------------------------------------------------
 * Central outgoing-message normalization (every command).
 * Commands historically built `@${jid.split('@')[0]}` tokens and passed
 * raw participant ids (often @lid) in mentions, so WhatsApp printed the
 * privacy UID instead of the member's name. The socket wrappers call
 * this before styling: explicit mentions and @<digits> tokens that match
 * a group participant are rewritten to the phone-JID mention (rendered
 * as the display name), and tokens missing from mentions get added.
 * ------------------------------------------------------------------------ */

const META_CACHE_TTL_MS = 60 * 1000;

async function cachedParticipants(sock, groupJid) {
    if (!sock || typeof sock.groupMetadata !== 'function') return [];
    if (!sock.__mentionMetaCache) sock.__mentionMetaCache = new Map();
    const cache = sock.__mentionMetaCache;
    const hit = cache.get(groupJid);
    if (hit && Date.now() - hit.at < META_CACHE_TTL_MS) return hit.participants;
    try {
        const metadata = await sock.groupMetadata(groupJid);
        const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];
        cache.set(groupJid, { at: Date.now(), participants });
        if (cache.size > 200) cache.delete(cache.keys().next().value);
        return participants;
    } catch (_) {
        return hit?.participants || [];
    }
}

async function normalizeMentionsInContent(sock, chatId, content) {
    try {
        if (!content || typeof content !== 'object') return content;
        if (!String(chatId || '').endsWith('@g.us')) return content;
        if (content.react || content.delete || content.edit || content.poll) return content;

        const textKeys = ['text', 'caption'].filter((k) => typeof content[k] === 'string');
        const explicit = [
            ...(Array.isArray(content.mentions) ? content.mentions : []),
            ...(Array.isArray(content.contextInfo?.mentionedJid) ? content.contextInfo.mentionedJid : [])
        ].filter(Boolean).map(String);
        const tokens = new Set();
        for (const key of textKeys) {
            for (const match of content[key].matchAll(/@(\d{7,15})\b/g)) tokens.add(match[1]);
        }
        if (!explicit.length && !tokens.size) return content;

        const needsMetadata = explicit.some((jid) => jid.endsWith('@lid'))
            || [...tokens].some((token) => token.length >= 13)
            || explicit.some((jid) => !tokens.has(bareId(jid)));
        const participants = needsMetadata ? await cachedParticipants(sock, chatId) : [];

        const replacements = new Map(); // raw token digits -> display text
        const mentions = [];
        const seen = new Set();
        const addResolved = (resolved, rawDigits) => {
            if (!resolved) return;
            if (!seen.has(resolved.jid)) {
                seen.add(resolved.jid);
                mentions.push(resolved.jid);
            }
            if (rawDigits && resolved.text !== `@${rawDigits}`) {
                replacements.set(rawDigits, resolved.text);
            }
        };

        for (const jid of [...new Set(explicit)]) {
            addResolved(await resolveMention(sock, jid, { chatId, participants }), bareId(jid));
        }
        // Tokens a command printed without listing the mention: match
        // them against participants so they render as names too.
        for (const token of tokens) {
            if (replacements.has(token)) continue;
            const participant = findParticipant(token, participants)
                || participants.find((p) => identityKeys(p).includes(token));
            if (participant) {
                addResolved(await resolveMention(sock, participant, { chatId, participants }), token);
            } else if (mentions.some((jid) => bareId(jid) === token)) {
                // Already a resolved phone mention; nothing to rewrite.
            }
        }

        if (!mentions.length && !replacements.size) return content;
        const next = { ...content };
        for (const key of textKeys) {
            let value = next[key];
            for (const [raw, display] of replacements) {
                value = value.split(`@${raw}`).join(display);
            }
            next[key] = value;
        }
        if (mentions.length) next.mentions = mentions;
        return next;
    } catch (_) {
        return content;
    }
}

module.exports.normalizeMentionsInContent = normalizeMentionsInContent;
