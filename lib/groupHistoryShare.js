/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/groupHistoryShare.js
 * Description : Caches recent group messages and shares group history to new
 *               members automatically when the bot is admin or permitted.
 * ============================================================================ */

const MAX_STORED_PER_GROUP = 80;
const MAX_BUNDLE_MESSAGES = 50;
const MAX_SHARED_PER_GROUP = 500;

const groupMessageStore = new Map(); // groupJid -> WAMessage[]
const sharedHistoryLog = new Map();  // groupJid -> Set<string>

function cleanJid(jid) {
    return String(jid || '').trim();
}

function bareUser(jid) {
    return cleanJid(jid).split(':')[0].split('@')[0];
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

function getBotIdentitySet(sock) {
    const set = new Set();
    for (const raw of [sock?.user?.id, sock?.user?.lid]) {
        const c = cleanJid(raw);
        if (!c) continue;
        set.add(c);
        const b = bareUser(c);
        if (b) set.add(b);
    }
    return set;
}

async function checkHistorySharePermission(sock, groupJid) {
    if (typeof sock?.groupMetadata !== 'function') {
        return { canShare: false, isBotAdmin: false };
    }
    try {
        const meta = await sock.groupMetadata(groupJid);
        const participants = Array.isArray(meta?.participants) ? meta.participants : [];
        const botIds = getBotIdentitySet(sock);

        const botEntry = participants.find((p) => {
            const pid = cleanJid(p?.id);
            const plid = cleanJid(p?.lid);
            const pjid = cleanJid(p?.jid);
            return (
                botIds.has(pid) ||
                botIds.has(plid) ||
                botIds.has(pjid) ||
                botIds.has(bareUser(pid)) ||
                botIds.has(bareUser(plid)) ||
                botIds.has(bareUser(pjid))
            );
        });

        const isBotAdmin = Boolean(botEntry?.admin); // 'admin' or 'superadmin'
        const mode = meta?.memberShareGroupHistoryMode;
        const canShare = isBotAdmin || mode === 'all_member_share';

        return { canShare, isBotAdmin };
    } catch (_) {
        return { canShare: false, isBotAdmin: false };
    }
}

async function autoShareGroupHistoryOnJoin(sock, groupJid, participants = []) {
    const gJid = cleanJid(groupJid);
    if (!gJid.endsWith('@g.us')) return false;
    if (typeof sock?.sendGroupHistory !== 'function') return false;

    const historyMsgs = (groupMessageStore.get(gJid) || []).slice(-MAX_BUNDLE_MESSAGES);
    if (!historyMsgs.length) return false;

    const perm = await checkHistorySharePermission(sock, gJid);
    if (!perm.canShare) return false;

    const botIds = getBotIdentitySet(sock);
    let sentSet = sharedHistoryLog.get(gJid);
    if (!sentSet) {
        sentSet = new Set();
        sharedHistoryLog.set(gJid, sentSet);
    }

    const seenNow = new Set();
    const targets = (Array.isArray(participants) ? participants : [])
        .map((p) => (typeof p === 'string' ? p : (p?.phoneNumber || p?.jid || p?.id || p?.lid || '')))
        .map(cleanJid)
        .filter(Boolean)
        .filter((jid) => {
            const b = bareUser(jid);
            if (botIds.has(jid) || (b && botIds.has(b))) return false;
            if (seenNow.has(jid)) return false;
            seenNow.add(jid);
            return true;
        });

    if (!targets.length) return false;

    try {
        await sock.sendGroupHistory(gJid, targets, historyMsgs);
        for (const t of targets) {
            if (sentSet.size >= MAX_SHARED_PER_GROUP) {
                const oldest = sentSet.values().next().value;
                sentSet.delete(oldest);
            }
            sentSet.add(t);
            const b = bareUser(t);
            if (b) sentSet.add(b);
        }
        return true;
    } catch (err) {
        console.warn('[HISTORY-SHARE] Failed to share group history:', err?.message || err);
        return false;
    }
}

module.exports = {
    cacheGroupMessage,
    autoShareGroupHistoryOnJoin,
    checkHistorySharePermission
};
