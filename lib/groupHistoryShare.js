/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/groupHistoryShare.js
 * Description : WhatsApp native "Send message history" for new group
 *               members. Caches recent raw group WAMessages and, on join,
 *               sends them with Baileys sock.sendGroupHistory (the
 *               MessageHistoryBundle + MessageHistoryNotice protocol,
 *               Baileys >= 7.2): the bundle goes only to the new members
 *               and the bot's other devices, WhatsApp shows the native
 *               history UI + system notice. No text history is posted
 *               into the group and nobody is DM'd a transcript.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');

const MAX_STORED_PER_GROUP = 100;
const MAX_BUNDLE_MESSAGES = 100;
const MAX_SHARED_PER_GROUP = 500;

const groupMessageStore = new Map(); // groupJid -> WAMessage[]
const sharedHistoryLog = new Map();  // groupJid -> Set<string> receiver keys

function cleanJid(jid) {
    return String(jid || '').trim();
}

function bareUser(jid) {
    return cleanJid(jid).split(':')[0].split('@')[0].replace(/\D/g, '');
}

function participantKeys(p) {
    if (!p) return [];
    const values = typeof p === 'string'
        ? [p]
        : [p.id, p.lid, p.jid, p.phoneNumber, p.phone_number];
    return [...new Set(values.filter(Boolean).flatMap((v) => [cleanJid(v), bareUser(v)]).filter(Boolean))];
}

function isValidHistoryMessage(msg) {
    const m = msg?.message;
    if (!m || !msg?.key?.id) return false;
    if (m.protocolMessage || m.senderKeyDistributionMessage || m.messageHistoryBundle || m.messageHistoryNotice) {
        return false;
    }
    const inner = m.ephemeralMessage?.message || m;
    if (
        inner.viewOnceMessage ||
        inner.viewOnceMessageV2 ||
        inner.viewOnceMessageV2Extension ||
        inner.liveLocationMessage
    ) {
        return false;
    }
    return true;
}

function cacheGroupMessage(msg) {
    const groupJid = cleanJid(msg?.key?.remoteJid);
    if (!groupJid.endsWith('@g.us')) return;
    if (!isValidHistoryMessage(msg)) return;

    const list = groupMessageStore.get(groupJid) || [];
    const idx = list.findIndex((item) => item?.key?.id === msg.key.id);
    if (idx >= 0) {
        list[idx] = msg;
    } else {
        list.push(msg);
    }

    if (list.length > MAX_STORED_PER_GROUP) {
        list.splice(0, list.length - MAX_STORED_PER_GROUP);
    }
    groupMessageStore.set(groupJid, list);
}

// Raw messages persisted by the lightweight Baileys store, used when the
// in-memory cache is cold (bot restarted after the messages arrived).
function storedGroupMessages(groupJid) {
    try {
        const storePath = path.join(process.cwd(), 'baileys_store.json');
        if (!fs.existsSync(storePath)) return [];
        const store = JSON.parse(fs.readFileSync(storePath, 'utf8'));
        const raw = store?.messages?.[groupJid];
        const msgs = Array.isArray(raw) ? raw : Object.values(raw || {});
        return msgs.filter(isValidHistoryMessage);
    } catch (_) {
        return [];
    }
}

function getBotIdentitySet(sock) {
    const set = new Set();
    for (const raw of [sock?.user?.id, sock?.user?.lid, sock?.user?.phoneNumber]) {
        for (const key of participantKeys(raw)) set.add(key);
    }
    return set;
}

async function checkHistorySharePermission(sock, groupJid) {
    if (typeof sock?.groupMetadata !== 'function') {
        return { canShare: false, isBotAdmin: false, participants: [] };
    }
    try {
        const meta = await sock.groupMetadata(groupJid);
        const participants = Array.isArray(meta?.participants) ? meta.participants : [];
        const botIds = getBotIdentitySet(sock);

        const botEntry = participants.find((p) => participantKeys(p).some((k) => botIds.has(k)));
        const isBotAdmin = Boolean(botEntry?.admin); // 'admin' or 'superadmin'
        const mode = meta?.memberShareGroupHistoryMode;
        // Admins always may share; members only in all_member_share mode.
        const canShare = isBotAdmin || mode === 'all_member_share';

        return { canShare, isBotAdmin, participants, memberShareGroupHistoryMode: mode };
    } catch (_) {
        return { canShare: false, isBotAdmin: false, participants: [] };
    }
}

/**
 * Send native message history to newly joined members.
 * Returns true only when WhatsApp accepted the bundle.
 */
async function autoShareGroupHistoryOnJoin(sock, groupJid, participants = []) {
    const gJid = cleanJid(groupJid);
    if (!gJid.endsWith('@g.us')) return false;
    if (typeof sock?.sendGroupHistory !== 'function') {
        console.warn('[HISTORY-SHARE] sock.sendGroupHistory unavailable (needs Baileys >= 7.2); skipping native history.');
        return false;
    }

    const perm = await checkHistorySharePermission(sock, gJid);
    if (!perm.canShare) return false;

    let historyMsgs = (groupMessageStore.get(gJid) || []).slice(-MAX_BUNDLE_MESSAGES);
    if (!historyMsgs.length) historyMsgs = storedGroupMessages(gJid).slice(-MAX_BUNDLE_MESSAGES);
    if (!historyMsgs.length) return false;

    const botIds = getBotIdentitySet(sock);
    let sentSet = sharedHistoryLog.get(gJid);
    if (!sentSet) {
        sentSet = new Set();
        sharedHistoryLog.set(gJid, sentSet);
    }

    // Receivers must be addressed the way the group addresses them
    // (participant.id — @lid in LID groups); Baileys drops receivers
    // that are not group participants.
    const targets = [];
    const targetKeys = [];
    const seenNow = new Set();
    for (const entry of Array.isArray(participants) ? participants : []) {
        const keys = participantKeys(entry);
        if (!keys.length || keys.some((k) => botIds.has(k))) continue;
        if (keys.some((k) => sentSet.has(k))) continue; // already received it
        const matched = perm.participants.find((p) => participantKeys(p).some((k) => keys.includes(k)));
        const receiver = cleanJid(matched?.id || (typeof entry === 'string' ? entry : (entry?.id || entry?.lid || entry?.phoneNumber || '')));
        if (!receiver || seenNow.has(receiver)) continue;
        seenNow.add(receiver);
        targets.push(receiver);
        // Remember every identity form (lid + phone) so a rejoin under
        // the other form is still recognised as already served.
        targetKeys.push(...keys, ...participantKeys(matched));
    }
    if (!targets.length) return false;

    try {
        const result = await sock.sendGroupHistory(gJid, targets, historyMsgs, {
            limit: MAX_BUNDLE_MESSAGES
        });
        // Record who WhatsApp actually accepted, per Baileys guidance.
        const accepted = result?.bundle?.message?.messageHistoryBundle
            ?.messageHistoryMetadata?.historyReceivers;
        const recordKeys = [
            ...(Array.isArray(accepted) && accepted.length ? accepted : targets)
                .flatMap((r) => participantKeys(typeof r === 'string' ? r : (r?.jid || r?.id || r))),
            ...targetKeys
        ];
        for (const key of recordKeys) {
            if (sentSet.size >= MAX_SHARED_PER_GROUP) {
                const oldest = sentSet.values().next().value;
                sentSet.delete(oldest);
            }
            sentSet.add(key);
        }
        return true;
    } catch (err) {
        console.warn('[HISTORY-SHARE] Native history bundle failed:', err?.message || err);
        return false;
    }
}

module.exports = {
    cacheGroupMessage,
    autoShareGroupHistoryOnJoin,
    checkHistorySharePermission
};
