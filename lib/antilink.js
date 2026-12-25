/* ============================================================================
 * TRESFOR-XD | lib/antilink.js
 * ON by default in every group. Deletes every message containing a link,
 * including edited messages. The bot's own messages are never touched.
 * ============================================================================ */
const { getAntilink, incrementWarningCount, resetWarningCount, isSudo } = require('./index');
const isAdmin = require('./isAdmin');
const config = require('../config');

const ALLOW_ADMINS = true; // group admins, the owner, and sudo users may post links
const WARN_COUNT = Number(config?.WARN_COUNT) || 3;
const NOTICE_COOLDOWN_MS = 15000;
const lastNotice = new Map();

const TLDS = ('com net org edu gov mil int info biz io co ai app dev me gg tv cc xyz online site store shop top live link click club ' +
    'pro tech space fun website blog news cloud digital africa page buzz icu vip win bet work art design life world today group agency ' +
    'email media studio academy school university one run lol cam love money finance loan trade date party stream download review mobi ' +
    'name asia jobs travel sbs cfd quest monster rest bar ly to gl gd is it in am so be do my no us uk za zm zw ng ke tz ug rw gh mw bw ' +
    'na mz ao cd et eg ma sn cm ci ca au nz de fr es pt nl ru cn jp kr br mx ar pk bd lk np id ph vn th sg hk tw ir iq sa ae qa il tr ' +
    'pl se fi dk ch at ie cz gr ro hu ua by kz la sh st ws fm im vc ac ag').split(' ').join('|');

const LINK_TESTS = [
    /[a-z][a-z0-9+.-]{1,15}:\/\/\S/i,                                   // https://, ftp://, tg:// ...
    /magnet:\?/i,
    /\bwww\d?\.[a-z0-9-]+\.[a-z]{2,}/i,
    /(?<![@\w.-])(?:[a-z0-9-]+\.)+[a-z]{2,24}\/\S*/i,                   // domain/path
    new RegExp(`(?<![@\\w-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${TLDS})(?![\\p{L}\\p{N}_@-])`, 'iu'),
    /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+|\/)/                              // IP address
];

function containsURL(str) {
    const s = String(str || '')
        .normalize('NFKC')
        .replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, '')              // hidden characters
        .replace(/\s*(?:\[\s*(?:\.|dot)\s*\]|\(\s*(?:\.|dot)\s*\)|\{\s*dot\s*\})\s*/gi, '.');
    return LINK_TESTS.some((re) => re.test(s));
}

const TEXT_KEYS = new Set(['conversation', 'text', 'caption', 'matchedText', 'canonicalUrl', 'description',
    'hydratedContentText', 'contentText', 'optionName', 'comment', 'joinLink']);

// Collects visible text from any message type (not quoted messages or media URLs).
function collectText(node, parent = '', out = []) {
    if (!node || typeof node !== 'object' || ArrayBuffer.isView(node)) return out;
    for (const [key, value] of Object.entries(node)) {
        if (key === 'contextInfo') {
            if (value?.externalAdReply?.sourceUrl) out.push(value.externalAdReply.sourceUrl);
        } else if (typeof value === 'string') {
            if (TEXT_KEYS.has(key) || (key === 'name' && /^(pollCreation|eventMessage)/.test(parent))) out.push(value);
        } else {
            collectText(value, Array.isArray(node) ? parent : key, out);
        }
    }
    return out;
}

const num = (jid) => String(jid || '').split('@')[0].split(':')[0];

async function deleteWithRetry(sock, chatId, key) {
    for (let i = 0; i < 3; i++) {
        try {
            await sock.sendMessage(chatId, { delete: key });
            return true;
        } catch (err) {
            console.warn('[ANTILINK] Delete failed:', err?.message || err);
            await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
        }
    }
    return false;
}

/** Returns true when a link message was deleted. */
async function Antilink(message, sock) {
    try {
        const chatId = message?.key?.remoteJid;
        if (!sock || !message?.message || message.key.fromMe || !String(chatId).endsWith('@g.us')) return false;

        const senderId = message.key.participant;
        if (!senderId) return false;

        // WhatsApp may identify the sender by LID, phone JID, or both.
        // Check every form, or a group admin posting under a LID looks
        // like a regular member and their link gets deleted.
        const senderCandidates = [...new Set([
            senderId,
            message.key.participantAlt,
            message.key.participantPn,
            message.key.senderPn,
            message.participant
        ].filter(Boolean))];

        const invite = message.message.groupInviteMessage || message.message.newsletterAdminInviteMessage;
        if (!invite && !collectText(message.message).some(containsURL)) return false;

        const settings = await getAntilink(chatId, 'on');
        if (!settings || settings.enabled === false) return false;

        const status = { isSenderAdmin: false, isBotAdmin: false };
        for (const candidate of senderCandidates) {
            const result = await isAdmin(sock, chatId, candidate).catch(() => ({}));
            if (result?.isSenderAdmin) status.isSenderAdmin = true;
            if (result?.isBotAdmin) status.isBotAdmin = true;
            if (status.isSenderAdmin && status.isBotAdmin) break;
        }
        if (ALLOW_ADMINS && status.isSenderAdmin) return false;
        const botIds = new Set([sock?.user?.id, sock?.user?.lid].map(num).filter(Boolean));
        if (ALLOW_ADMINS && senderCandidates.some((candidate) => botIds.has(num(candidate)))) return false;
        if (ALLOW_ADMINS) {
            for (const candidate of senderCandidates) {
                if (await isSudo(candidate).catch(() => false)) return false;
            }
        }

        // an edit must delete the ORIGINAL message
        const edited = message.message.protocolMessage?.key?.id;
        const key = edited ? { remoteJid: chatId, fromMe: false, id: edited, participant: senderId } : message.key;

        // Every link is deleted. The cooldown below only limits notices and penalties.
        if (!(await deleteWithRetry(sock, chatId, key))) return false;
        if (status.isBotAdmin === false) return false; // cannot delete without admin rights

        const tag = `${chatId}::${num(senderId)}`;
        if (Date.now() - (lastNotice.get(tag) || 0) < NOTICE_COOLDOWN_MS) return true;
        lastNotice.set(tag, Date.now());

        const say = (text) => sock.sendMessage(chatId, { text, mentions: [senderId] }).catch(() => {});
        const remove = () => sock.groupParticipantsUpdate(chatId, [senderId], 'remove').then(() => true).catch(() => false);
        const user = `@${num(senderId)}`;
        const action = String(settings.action || 'delete').toLowerCase();

        if (action === 'kick' && !status.isSenderAdmin) {
            if (await remove()) await say(`👢 ${user} was removed for posting a link.`);
        } else if (action === 'warn' && !status.isSenderAdmin) {
            const count = await incrementWarningCount(chatId, senderId);
            if (count >= WARN_COUNT) {
                await resetWarningCount(chatId, senderId);
                if (await remove()) await say(`👢 ${user} reached ${WARN_COUNT}/${WARN_COUNT} link warnings and was removed.`);
            } else {
                await say(`⚠️ ${user}, links are not allowed here. Warning *${count}/${WARN_COUNT}*.`);
            }
        } else {
            await say(`🚫 ${user}, links are not allowed in this group.`);
        }
        return true;
    } catch (err) {
        console.error('[ANTILINK] Detection error:', err?.message || err);
        return false;
    }
}

module.exports = { Antilink, handleLinkDetection: Antilink, containsURL };
