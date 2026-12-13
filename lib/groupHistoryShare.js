/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/groupHistoryShare.js
 * Description : Caches recent group messages and automatically shares group
 *               message history to newly added members when the bot is admin
 *               (or permitted by group history sharing settings).
 * ============================================================================ */

const MAX_STORED_MESSAGES_PER_GROUP = 75;
const MAX_HISTORY_BUNDLE_MESSAGES = 50;

const groupMessageCache = new Map(); // groupJid -> WAMessage[]
const sentHistoryByGroup = new Map(); // groupJid -> Set<string>

function normalizeJid(jid) {
    return String(jid || "").trim();
}

function isShareableMessage(msg) {
    const m = msg?.message;
    if (!m || !msg?.key?.id) return false;
    if (msg.key.fromMe && (m.messageHistoryBundle || m.messageHistoryNotice)) return false;
    if (m.protocolMessage || m.senderKeyDistributionMessage || m.messageHistoryBundle || m.messageHistoryNotice) {
        return false;
    }
    if (m.viewOnceMessage || m.viewOnceMessageV2 || m.viewOnceMessageV2Extension) {
        return false;
    }
    if (m.liveLocationMessage) {
        return false;
    }
    const inner = m.ephemeralMessage?.message || m;
    if (inner.viewOnceMessage || inner.viewOnceMessageV2 || inner.liveLocationMessage) {
        return false;
    }
    return true;
}

function recordGroupMessages(upsert) {
    const list = Array.isArray(upsert?.messages) ? upsert.messages : [];
    for (const msg of list) {
        const remoteJid = normalizeJid(msg?.key?.remoteJid);
        if (!remoteJid.endsWith("@g.us")) continue;
        if (!isShareableMessage(msg)) continue;

        const bucket = groupMessageCache.get(remoteJid) || [];
        const existingIndex = bucket.findIndex((item) => item?.key?.id === msg.key.id);
        if (existingIndex >= 0) {
            bucket[existingIndex] = msg;
        } else {
            bucket.push(msg);
        }

        if (bucket.length > MAX_STORED_MESSAGES_PER_GROUP) {
            bucket.splice(0, bucket.length - MAX_STORED_MESSAGES_PER_GROUP);
        }
        groupMessageCache.set(remoteJid, bucket);
    }
}

function getBotJids(sock) {
    const ids = new Set();
    const rawId = sock?.user?.id ? normalizeJid(sock.user.id) : "";
    const rawLid = sock?.user?.lid ? normalizeJid(sock.user.lid) : "";

    for (const candidate of [rawId, rawLid]) {
        if (!candidate) continue;
        ids.add(candidate);
        const bare = candidate.split(":")[0];
        const server = candidate.includes("@") ? candidate.split("@")[1] : "";
        if (bare) ids.add(bare);
        if (bare && server) ids.add(`${bare}@${server}`);
    }
    return ids;
}

function isParticipantBot(participant, botIds) {
    const pId = normalizeJid(participant?.id);
    const pLid = normalizeJid(participant?.lid);
    const pBare = pId.split(":")[0].split("@")[0];
    const pLidBare = pLid.split(":")[0].split("@")[0];

    for (const id of botIds) {
        if (!id) continue;
        const idBare = id.split(":")[0].split("@")[0];
        if (id === pId || id === pLid || (idBare && (idBare === pBare || idBare === pLidBare))) {
            return true;
        }
    }
    return false;
}

async function canBotShareHistory(sock, groupJid) {
    if (typeof sock?.sendGroupHistory !== "function") {
        return { allowed: false, reason: "sendGroupHistory not supported in current Baileys version" };
    }

    const metadata = await sock.groupMetadata(groupJid);
    const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];
    const botIds = getBotJids(sock);

    const botParticipant = participants.find((p) => isParticipantBot(p, botIds));
    const isBotAdmin = Boolean(botParticipant?.admin); // 'admin' or 'superadmin'

    const shareMode = metadata?.memberShareGroupHistoryMode;
    const allowedByMode = isBotAdmin || shareMode === "all_member_share";

    return {
        allowed: allowedByMode,
        isBotAdmin,
        shareMode: shareMode || (isBotAdmin ? "admin_share" : "restricted")
    };
}

async function shareHistoryWithNewParticipants(sock, update) {
    const groupJid = normalizeJid(update?.id);
    const action = String(update?.action || "").toLowerCase();
    if (!groupJid.endsWith("@g.us")) return;
    if (action !== "add" && action !== "join") return;

    const rawParticipants = Array.isArray(update?.participants) ? update.participants : [];
    const botIds = getBotJids(sock);

    const alreadySent = sentHistoryByGroup.get(groupJid) || new Set();
    sentHistoryByGroup.set(groupJid, alreadySent);

    const receivers = rawParticipants
        .map((p) => (typeof p === "string" ? p : p?.id || p?.lid || ""))
        .map(normalizeJid)
        .filter(Boolean)
        .filter((jid) => {
            const bare = jid.split(":")[0].split("@")[0];
            for (const bId of botIds) {
                if (bId === jid || bId.split(":")[0].split("@")[0] === bare) return false;
            }
            return !alreadySent.has(jid);
        });

    if (!receivers.length) return;

    const stored = groupMessageCache.get(groupJid) || [];
    const messagesToShare = stored.slice(-MAX_HISTORY_BUNDLE_MESSAGES);
    if (!messagesToShare.length) return;

    const permission = await canBotShareHistory(sock, groupJid);
    if (!permission.allowed) return;

    await sock.sendGroupHistory(groupJid, receivers, messagesToShare);
    for (const r of receivers) {
        alreadySent.add(r);
    }
}

function attachGroupHistoryAutoShare(sock) {
    if (!sock?.ev || typeof sock.ev.on !== "function") return;

    sock.ev.on("messages.upsert", (upsert) => {
        try {
            recordGroupMessages(upsert);
        } catch (err) {
            console.error("[GROUP-HISTORY] cache error:", err?.message || err);
        }
    });

    sock.ev.on("group-participants.update", async (update) => {
        try {
            await shareHistoryWithNewParticipants(sock, update);
        } catch (err) {
            console.error("[GROUP-HISTORY] share error:", err?.message || err);
        }
    });
}

module.exports = {
    attachGroupHistoryAutoShare,
    recordGroupMessages,
    shareHistoryWithNewParticipants
};
