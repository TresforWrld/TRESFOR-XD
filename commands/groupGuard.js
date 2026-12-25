/* ============================================================================
 * TRESFOR-XD  |  commands/groupGuard.js
 * Extra group protection + utilities.
 *
 * Commands : antibot antispam slowmode antifakenumber antichannelfwd
 *            acceptall rejectall listrequest lockat unlockat cancellock
 *            cancelunlock kickall rules afk poll tagadmins
 *
 * Hooks (call these from main.js):
 *   runGuards(sock, message)              every incoming group message; returns true if it was removed
 *   onParticipantsUpdate(sock, update)    on 'group-participants.update' (antifakenumber)
 *   initSchedulers(sock)                  once, when the connection opens (lockat/unlockat)
 *
 * The bot must be a group admin for delete/kick/lock actions.
 * ========================================================================== */
const fs = require('fs');
const path = require('path');
const { createStore } = require('../lib/store');

function antiChannelOverride(chatId) {
    try {
        const data = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data', 'alwaysOnGuards.json'), 'utf8'));
        return data?.[chatId]?.antichannel;
    } catch (_) { return undefined; }
}
function writeAntiChannelOverride(chatId, value) {
    try {
        const file = path.join(process.cwd(), 'data', 'alwaysOnGuards.json');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        let data = {};
        try { data = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (_) {}
        data[chatId] = { ...(data[chatId] || {}), antichannel: value };
        fs.writeFileSync(file, JSON.stringify(data, null, 2));
    } catch (_) {}
}
const {
    banner, getArgs, getRest, getContextInfo, getGroupContext, getGroupMeta,
    isOwnerOrSudo, getSenderId, getSenderCandidates, participantMatches,
    normJid, reply, react, sleep, tzNow, parseHHMM
} = require('../lib/botKit');

const store = createStore('groupguard', { groups: {}, afk: {}, schedules: [] });
const cfg = (chatId) => {
    if (!store.data.groups[chatId]) store.data.groups[chatId] = {};
    return store.data.groups[chatId];
};

const spamMap = new Map();          // `${chatId}:${senderKey}` -> Array<{ sig, key, time }>
const spamFlaggedMap = new Map();   // `${chatId}:${senderKey}:${sig}` -> expiresAt
const slowMap = new Map();
const deleteQueueByChat = new Map();

function bareNum(jid) {
    return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '') || normJid(jid);
}

function bareToken(jid) {
    return String(jid || '').split('@')[0].split(':')[0].trim();
}

function collectAllSenderIds(message, gc = null) {
    const k = message?.key || {};
    return [...new Set([
        ...(Array.isArray(gc?.senderCandidates) ? gc.senderCandidates : []),
        ...(Array.isArray(getSenderCandidates(message)) ? getSenderCandidates(message) : []),
        gc?.sender,
        getSenderId(message),
        k.participant,
        k.participantAlt,
        k.participantPn,
        k.senderPn,
        message?.participant
    ].map((v) => String(v || '').trim()).filter(Boolean))];
}

function isAdmRole(p) {
    return Boolean(p && (p.admin === 'admin' || p.admin === 'superadmin'));
}

function participantMatchesAnyCandidate(p, candidates) {
    if (!p || !candidates.length) return false;
    const pFields = [p.id, p.jid, p.lid, p.phoneNumber, p.phone_number].filter(Boolean);
    const pTokens = new Set(pFields.map(bareToken).filter(Boolean));
    const pDigits = new Set(pFields.map((f) => String(f).split('@')[0].split(':')[0].replace(/\D/g, '')).filter(Boolean));

    for (const c of candidates) {
        if (participantMatches(p, c)) return true;
        const cTok = bareToken(c);
        const cDig = String(c).split('@')[0].split(':')[0].replace(/\D/g, '');
        if (cTok && pTokens.has(cTok)) return true;
        if (cDig && pDigits.has(cDig)) return true;
    }
    return false;
}

async function isBotAdminInGroup(sock, chatId, meta = null) {
    if (!sock || !chatId || !String(chatId).endsWith('@g.us')) return false;
    const botCandidates = [sock?.user?.id, sock?.user?.lid]
        .map((v) => String(v || '').trim())
        .filter(Boolean);
    if (!botCandidates.length) return false;

    try {
        const groupMeta = meta || (await getGroupMeta(sock, chatId));
        const participants = Array.isArray(groupMeta?.participants) ? groupMeta.participants : [];
        return participants.some((p) => isAdmRole(p) && participantMatchesAnyCandidate(p, botCandidates));
    } catch (_) {
        return false;
    }
}

async function checkIsGroupAdmin(sock, chatId, message, gc = null) {
    if (gc?.isAdmin || gc?.isCreator) return true;
    if (!String(chatId || '').endsWith('@g.us')) return false;

    const candidates = collectAllSenderIds(message, gc);
    if (!candidates.length) return false;

    try {
        const meta = gc?.meta || (await getGroupMeta(sock, chatId));
        const participants = Array.isArray(meta?.participants) ? meta.participants : [];
        if (participants.some((p) => isAdmRole(p) && participantMatchesAnyCandidate(p, candidates))) {
            return true;
        }
    } catch (_) {}

    return false;
}

async function isPrivilegedSender(sock, chatId, message) {
    if (message?.key?.fromMe) return true;
    const candidates = collectAllSenderIds(message);
    for (const sender of candidates) {
        try {
            if (await isOwnerOrSudo(sender, sock, chatId)) return true;
        } catch (_) {}
    }
    return false;
}

function resolveUserDisplayAndMention(message, gc = null) {
    const sp = gc?.senderParticipant;
    const candidates = [
        sp?.phoneNumber,
        sp?.phone_number,
        sp?.jid,
        sp?.id,
        sp?.lid,
        ...collectAllSenderIds(message, gc)
    ].filter(Boolean);

    const bestJid =
        candidates.find((j) => String(j).endsWith('@s.whatsapp.net')) ||
        candidates.find((j) => String(j).endsWith('@lid')) ||
        candidates.find((j) => String(j).includes('@')) ||
        '';

    const cleanNum =
        (sp?.phoneNumber && bareNum(sp.phoneNumber)) ||
        (sp?.phone_number && bareNum(sp.phone_number)) ||
        (bestJid && !String(bestJid).endsWith('@lid') && bareNum(bestJid)) ||
        (bestJid && bareToken(bestJid)) ||
        (candidates[0] && normJid(candidates[0])) ||
        '';

    const mentionJid =
        bestJid ||
        (cleanNum ? `${cleanNum}@s.whatsapp.net` : '');

    return {
        label: cleanNum ? `@${cleanNum}` : '@member',
        mentionJid
    };
}

// ---------------------------------------------------------------- gates
async function adminGate(sock, chatId, message, { needBot = false } = {}) {
    if (!chatId.endsWith('@g.us')) {
        await reply(sock, chatId, message, banner('⚠️ GROUP ONLY', ['This command works in groups only.']));
        return null;
    }
    const gc = await getGroupContext(sock, chatId, message);
    const isAdm = await checkIsGroupAdmin(sock, chatId, message, gc);
    const privileged = await isPrivilegedSender(sock, chatId, message);
    if (!isAdm && !privileged) {
        await reply(sock, chatId, message, banner('🔒 ADMINS ONLY', ['Only group admins can use this command.']));
        return null;
    }
    if (needBot && !gc.isBotAdmin) {
        await reply(sock, chatId, message, banner('⚠️ BOT NOT ADMIN', ['Please make the bot a group admin first.']));
        return null;
    }
    return { ...gc, isAdmin: isAdm };
}

const onOff = (v) => ({ on: true, off: false }[String(v || '').toLowerCase()]);
const actionOf = (v, def) => (['delete', 'kick'].includes(String(v || '').toLowerCase()) ? String(v).toLowerCase() : def);

// ---------------------------------------------------------------- detection
function looksLikeBot(message) {
    const id = message?.key?.id || '';
    return (id.startsWith('BAE5') && id.length === 16) || (id.startsWith('3EB0') && (id.length === 20 || id.length === 40));
}

function isChannelForward(message) {
    const ci = getContextInfo(message);
    return Boolean(ci?.forwardedNewsletterMessageInfo);
}

function extractComparableText(message) {
    const m = message?.message || {};
    const raw =
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        m.documentMessage?.caption ||
        '';
    return String(raw || '').trim();
}

function normalizeSpamSignature(message) {
    const text = extractComparableText(message);
    if (text) {
        const cleaned = text
            .toLowerCase()
            .replace(/https?:\/\/\S+/gi, '[url]')
            .replace(/[^\p{L}\p{N}\s]/gu, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (cleaned) return `txt:${cleaned.slice(0, 180)}`;
    }
    const m = message?.message || {};
    if (m.stickerMessage) return `stk:${m.stickerMessage.fileSha256 ? Buffer.from(m.stickerMessage.fileSha256).toString('base64').slice(0, 24) : 'sticker'}`;
    if (m.imageMessage) return 'img';
    if (m.videoMessage) return 'vid';
    if (m.audioMessage) return 'aud';
    return '';
}

function enqueueDelete(chatId, fn) {
    const prev = deleteQueueByChat.get(chatId) || Promise.resolve();
    const next = prev.then(fn, fn);
    deleteQueueByChat.set(chatId, next.catch(() => {}));
    return next;
}

async function deleteMessageKeys(sock, chatId, keys) {
    const unique = [];
    const seen = new Set();
    for (const k of keys || []) {
        if (!k?.id) continue;
        if (seen.has(k.id)) continue;
        seen.add(k.id);
        unique.push(k);
    }
    if (!unique.length) return;

    await enqueueDelete(chatId, async () => {
        for (let i = 0; i < unique.length; i += 5) {
            const batch = unique.slice(i, i + 5);
            await Promise.allSettled(
                batch.map((key) => sock.sendMessage(chatId, { delete: key }))
            );
            if (i + 5 < unique.length) await sleep(150);
        }
    });
}

async function punish(sock, chatId, message, action, reason, gc = null, extraKeys = []) {
    const { label, mentionJid } = resolveUserDisplayAndMention(message, gc);
    const keysToDelete = [message.key, ...extraKeys].filter(Boolean);

    await deleteMessageKeys(sock, chatId, keysToDelete);

    if (action === 'kick' && mentionJid) {
        try { await sock.groupParticipantsUpdate(chatId, [mentionJid], 'remove'); } catch (_) {}
        await sock.sendMessage(chatId, {
            text: `🚫 ${label} was removed. ${reason}`,
            ...(mentionJid ? { mentions: [mentionJid] } : {})
        });
    } else if (mentionJid) {
        await sock.sendMessage(chatId, {
            text: `⚠️ ${label} ${reason}`,
            ...(mentionJid ? { mentions: [mentionJid] } : {})
        });
    } else {
        await sock.sendMessage(chatId, { text: `⚠️ ${reason}` });
    }
}

// ---------------------------------------------------------------- AFK hook
async function afkHook(sock, chatId, message) {
    const afk = store.data.afk;
    const sender = getSenderId(message);
    const key = bareNum(sender) || normJid(sender);

    if (key && afk[key]) {
        const mins = Math.max(1, Math.round((Date.now() - afk[key].since) / 60000));
        delete afk[key];
        store.save();
        const mentions = sender && sender.includes('@') ? [sender] : [`${key}@s.whatsapp.net`];
        await sock.sendMessage(
            chatId,
            { text: `👋 Welcome back @${key}! You were AFK for ${mins} min.`, mentions },
            { quoted: message }
        );
        return;
    }

    const ci = getContextInfo(message);
    const rawTargets = [...(ci?.mentionedJid || []), ci?.participant].filter(Boolean);
    for (const rawTarget of rawTargets) {
        const t = bareNum(rawTarget) || normJid(rawTarget);
        if (t && afk[t]) {
            const mins = Math.max(1, Math.round((Date.now() - afk[t].since) / 60000));
            const mentionJid = String(rawTarget).includes('@') ? String(rawTarget) : `${t}@s.whatsapp.net`;
            await sock.sendMessage(
                chatId,
                { text: `💤 @${t} is AFK (${mins} min). Reason: ${afk[t].reason}`, mentions: [mentionJid] },
                { quoted: message }
            );
            break;
        }
    }
}

// ---------------------------------------------------------------- guard runner
async function runGuards(sock, message) {
    try {
        const chatId = message?.key?.remoteJid;
        if (!chatId || !chatId.endsWith('@g.us') || message.key.fromMe) return false;

        await afkHook(sock, chatId, message);

        const gc = await getGroupContext(sock, chatId, message);
        if (!gc.isBotAdmin) return false;

        const isAdm = await checkIsGroupAdmin(sock, chatId, message, gc);
        const privileged = await isPrivilegedSender(sock, chatId, message);
        if (isAdm || privileged) return false;

        const g = store.data.groups[chatId];
        if (!g) return false;

        const sender = gc.sender || getSenderId(message);
        const k = `${chatId}:${bareNum(sender) || normJid(sender)}`;
        const now = Date.now();
        let violation = null;
        let extraDeleteKeys = [];

        if (g.antibot?.on && looksLikeBot(message)) {
            violation = { action: g.antibot.action || 'delete', reason: 'Bots are not allowed in this group.' };
        } else if (g.antichfwd?.on && antiChannelOverride(chatId) !== false && isChannelForward(message)) {
            violation = { action: g.antichfwd.action || 'delete', reason: 'Forwarding channel posts is not allowed here.' };
        }

        if (!violation && g.antispam?.on) {
            const win = Math.max((g.antispam.seconds || 15) * 1000, 15_000);
            const threshold = Math.max(g.antispam.similarMin || 3, 3);
            const sig = normalizeSpamSignature(message);

            let history = (spamMap.get(k) || []).filter((item) => now - item.time < win);
            if (sig) {
                history.push({ sig, key: message.key, time: now });
                if (history.length > 60) history = history.slice(-60);
            }
            spamMap.set(k, history);

            const flagKey = `${k}:${sig}`;
            const flaggedUntil = spamFlaggedMap.get(flagKey) || 0;

            const matchingItems = sig ? history.filter((item) => item.sig === sig) : [];

            if (sig && (flaggedUntil > now || matchingItems.length >= threshold)) {
                spamFlaggedMap.set(flagKey, now + 30_000);
                extraDeleteKeys = matchingItems.map((item) => item.key);
                spamMap.set(k, history.filter((item) => item.sig !== sig));
                violation = {
                    action: g.antispam.action || 'delete',
                    reason: `Repeated/similar spam (${matchingItems.length || threshold}+ messages) removed.`
                };
            } else {
                const burstWin = (g.antispam.seconds || 8) * 1000;
                const recentCount = history.filter((item) => now - item.time < burstWin).length;
                if (recentCount > (g.antispam.max || 6)) {
                    violation = { action: g.antispam.action || 'delete', reason: 'Please slow down, no spamming.' };
                    spamMap.set(k, []);
                }
            }
        }

        if (!violation && g.slowmode?.seconds) {
            const last = slowMap.get(k) || 0;
            if (now - last < g.slowmode.seconds * 1000) {
                violation = { action: 'silent', reason: '' };
            } else {
                slowMap.set(k, now);
            }
        }

        if (!violation) return false;

        if (violation.action === 'silent') {
            await deleteMessageKeys(sock, chatId, [message.key]);
        } else {
            await punish(sock, chatId, message, violation.action, violation.reason, gc, extraDeleteKeys);
        }
        return true;
    } catch (err) {
        console.error('[GROUPGUARD] runGuards:', err?.message || err);
        return false;
    }
}

// ---------------------------------------------------------------- join hook
async function onParticipantsUpdate(sock, update) {
    try {
        const { id: chatId, participants, action } = update || {};
        const g = store.data.groups[chatId];
        if (action !== 'add' || !g?.antifake?.on) return;

        const meta = await getGroupMeta(sock, chatId, true);
        if (!(await isBotAdminInGroup(sock, chatId, meta))) return;

        const allowed = g.antifake.prefixes || [];
        const remove = [];
        for (const raw of participants || []) {
            const jid = typeof raw === 'string' ? raw : raw?.id;
            if (!jid) continue;
            let phone = normJid(jid);
            if (String(jid).endsWith('@lid')) {
                const p = (meta?.participants || []).find((x) => participantMatches(x, jid));
                phone = normJid(p?.phoneNumber || p?.phone_number || p?.jid || '');
                if (!phone) continue;
            }
            if (!allowed.some((pre) => phone.startsWith(pre))) remove.push(jid);
        }
        if (remove.length) {
            await sock.groupParticipantsUpdate(chatId, remove, 'remove');
            await sock.sendMessage(chatId, { text: `🚫 Removed ${remove.length} member(s) with a non-allowed country code.` });
        }
    } catch (err) {
        console.error('[GROUPGUARD] onParticipantsUpdate:', err?.message || err);
    }
}

// ---------------------------------------------------------------- schedulers
const fired = new Set();
let schedulerStarted = false;
const sockets = new Map();

function initSchedulers(sock) {
    const key = bareNum(sock?.user?.id) || normJid(sock?.user?.id) || 'default';
    sockets.set(key, sock);
    if (schedulerStarted) return;
    schedulerStarted = true;
    setInterval(async () => {
        try {
            const { date, time } = tzNow();
            for (const s of store.data.schedules) {
                const id = `${s.chatId}|${s.action}|${s.time}|${date}`;
                if (s.time !== time || fired.has(id)) continue;
                fired.add(id);
                let failure;
                for (const activeSock of sockets.values()) {
                    try {
                        if (!(await isBotAdminInGroup(activeSock, s.chatId))) continue;
                        await activeSock.groupSettingUpdate(s.chatId, s.action === 'lock' ? 'announcement' : 'not_announcement');
                        await activeSock.sendMessage(s.chatId, {
                            text: s.action === 'lock' ? '🔒 Group locked. Only admins can send messages.' : '🔓 Group unlocked. Everyone can send messages.'
                        });
                        failure = null;
                        break;
                    } catch (e) {
                        failure = e;
                    }
                }
                if (failure) console.error('[GROUPGUARD] schedule failed:', failure?.message || failure);
            }
            if (fired.size > 500) fired.clear();
        } catch (_) {}
    }, 30000);
}

// ---------------------------------------------------------------- commands
const commands = {};

commands.antibot = async (sock, chatId, message) => {
    if (!(await adminGate(sock, chatId, message, { needBot: true }))) return;
    const [sub, act] = getArgs(message);
    const v = onOff(sub);
    if (v === undefined) return reply(sock, chatId, message, banner('🤖 ANTIBOT', ['Usage: `.antibot on [delete|kick]` / `.antibot off`', `Status: ${cfg(chatId).antibot?.on ? 'ON' : 'OFF'}`, '_Detection is heuristic and based on message-ID patterns._']));
    cfg(chatId).antibot = { on: v, action: actionOf(act, 'delete') };
    store.save();
    return reply(sock, chatId, message, banner('🤖 ANTIBOT', [v ? `✅ Enabled (action: ${cfg(chatId).antibot.action})` : '❌ Disabled']));
};

commands.antispam = async (sock, chatId, message) => {
    if (!(await adminGate(sock, chatId, message, { needBot: true }))) return;
    const [sub, max, secs, act] = getArgs(message);
    const v = onOff(sub);
    if (v === undefined) return reply(sock, chatId, message, banner('🌊 ANTISPAM', ['Usage: `.antispam on [msgs] [seconds] [delete|kick]`', 'Example: `.antispam on 6 8 delete`', `Status: ${cfg(chatId).antispam?.on ? 'ON' : 'OFF'}`]));
    cfg(chatId).antispam = {
        on: v,
        max: Math.min(Math.max(parseInt(max, 10) || 6, 2), 30),
        seconds: Math.min(Math.max(parseInt(secs, 10) || 8, 2), 60),
        similarMin: 3,
        action: actionOf(act, 'delete')
    };
    store.save();
    const c = cfg(chatId).antispam;
    return reply(sock, chatId, message, banner('🌊 ANTISPAM', [v ? `✅ Enabled: 3+ similar messages (or >${c.max} in ${c.seconds}s) → ${c.action}` : '❌ Disabled']));
};

commands.slowmode = async (sock, chatId, message) => {
    if (!(await adminGate(sock, chatId, message, { needBot: true }))) return;
    const a = (getArgs(message)[0] || '').toLowerCase();
    if (a === 'off') {
        delete cfg(chatId).slowmode;
        store.save();
        return reply(sock, chatId, message, banner('🐢 SLOWMODE', ['❌ Disabled']));
    }
    const s = parseInt(a, 10);
    if (!s || s < 2 || s > 3600) return reply(sock, chatId, message, banner('🐢 SLOWMODE', ['Usage: `.slowmode <seconds>` (2-3600) or `.slowmode off`', `Current: ${cfg(chatId).slowmode ? `${cfg(chatId).slowmode.seconds}s` : 'off'}`]));
    cfg(chatId).slowmode = { seconds: s };
    store.save();
    return reply(sock, chatId, message, banner('🐢 SLOWMODE', [`✅ Members can send one message every ${s}s. Admins are exempt.`]));
};

commands.antifakenumber = async (sock, chatId, message) => {
    if (!(await adminGate(sock, chatId, message, { needBot: true }))) return;
    const [sub, ...pre] = getArgs(message);
    const v = onOff(sub);
    const prefixes = pre.map((p) => p.replace(/\D/g, '')).filter(Boolean);
    if (v === undefined || (v && !prefixes.length)) {
        return reply(sock, chatId, message, banner('📵 ANTI-FAKE NUMBER', ['Usage: `.antifakenumber on <country codes>`', 'Example: `.antifakenumber on 260 27 254`', '`.antifakenumber off`', `Status: ${cfg(chatId).antifake?.on ? `ON (${cfg(chatId).antifake.prefixes.join(', ')})` : 'OFF'}`, '_New members whose number does not start with an allowed code are removed._']));
    }
    cfg(chatId).antifake = { on: v, prefixes: v ? prefixes : (cfg(chatId).antifake?.prefixes || []) };
    store.save();
    return reply(sock, chatId, message, banner('📵 ANTI-FAKE NUMBER', [v ? `✅ Allowed country codes: ${prefixes.join(', ')}` : '❌ Disabled']));
};

commands.antichannelfwd = async (sock, chatId, message) => {
    if (!(await adminGate(sock, chatId, message, { needBot: true }))) return;
    const [sub, act] = getArgs(message);
    const v = onOff(sub);
    if (v === undefined) return reply(sock, chatId, message, banner('📢 ANTI CHANNEL FORWARD', ['Usage: `.antichannelfwd on [delete|kick]` / `off`', `Status: ${cfg(chatId).antichfwd?.on ? 'ON' : 'OFF'}`]));
    cfg(chatId).antichfwd = { on: v, action: actionOf(act, 'delete') };
    store.save();
    writeAntiChannelOverride(chatId, v);
    return reply(sock, chatId, message, banner('📢 ANTI CHANNEL FORWARD', [v ? `✅ Enabled (action: ${cfg(chatId).antichfwd.action})` : '❌ Disabled']));
};

// ---- join requests
async function listRequests(sock, chatId) {
    try { return (await sock.groupRequestParticipantsList(chatId)) || []; } catch (_) { return []; }
}

commands.listrequest = async (sock, chatId, message) => {
    if (!(await adminGate(sock, chatId, message, { needBot: true }))) return;
    const list = await listRequests(sock, chatId);
    if (!list.length) return reply(sock, chatId, message, banner('📥 JOIN REQUESTS', ['No pending requests.']));
    const lines = list.slice(0, 40).map((r, i) => `${i + 1}. +${normJid(r.jid || r.phone_number || r.id)}`);
    if (list.length > 40) lines.push(`…and ${list.length - 40} more`);
    return reply(sock, chatId, message, banner(`📥 JOIN REQUESTS (${list.length})`, [...lines, '', 'Use `.acceptall` or `.rejectall`']));
};

async function bulkRequests(sock, chatId, message, decision) {
    if (!(await adminGate(sock, chatId, message, { needBot: true }))) return;
    const list = await listRequests(sock, chatId);
    if (!list.length) return reply(sock, chatId, message, banner('📥 JOIN REQUESTS', ['No pending requests.']));
    const jids = list.map((r) => r.jid || r.phone_number || r.id).filter(Boolean);
    let done = 0;
    for (let i = 0; i < jids.length; i += 20) {
        try { await sock.groupRequestParticipantsUpdate(chatId, jids.slice(i, i + 20), decision); done += Math.min(20, jids.length - i); } catch (_) {}
        await sleep(800);
    }
    return reply(sock, chatId, message, banner('📥 JOIN REQUESTS', [`${decision === 'approve' ? '✅ Approved' : '🚫 Rejected'} ${done} of ${jids.length} request(s).`]));
}
commands.acceptall = (s, c, m) => bulkRequests(s, c, m, 'approve');
commands.rejectall = (s, c, m) => bulkRequests(s, c, m, 'reject');

// ---- scheduled lock/unlock
function scheduleCmd(action) {
    return async (sock, chatId, message) => {
        if (!(await adminGate(sock, chatId, message, { needBot: true }))) return;
        const t = parseHHMM(getArgs(message)[0]);
        if (!t) return reply(sock, chatId, message, banner(action === 'lock' ? '🔒 LOCK AT' : '🔓 UNLOCK AT', [`Usage: \`.${action}at HH:MM\` (24h, ${require('../lib/botKit').TZ} time)`, `Example: \`.${action}at ${action === 'lock' ? '22:00' : '06:00'}\``, 'Repeats every day.']));
        store.data.schedules = store.data.schedules.filter((s) => !(s.chatId === chatId && s.action === action));
        store.data.schedules.push({ chatId, action, time: t });
        store.save();
        return reply(sock, chatId, message, banner(action === 'lock' ? '🔒 LOCK SCHEDULED' : '🔓 UNLOCK SCHEDULED', [`✅ Group will ${action} daily at ${t}.`]));
    };
}
function cancelCmd(action) {
    return async (sock, chatId, message) => {
        if (!(await adminGate(sock, chatId, message))) return;
        const before = store.data.schedules.length;
        store.data.schedules = store.data.schedules.filter((s) => !(s.chatId === chatId && s.action === action));
        store.save();
        return reply(sock, chatId, message, banner('⏰ SCHEDULE', [before === store.data.schedules.length ? 'Nothing was scheduled.' : `✅ Scheduled ${action} cancelled.`]));
    };
}
commands.lockat = scheduleCmd('lock');
commands.unlockat = scheduleCmd('unlock');
commands.cancellock = cancelCmd('lock');
commands.cancelunlock = cancelCmd('unlock');

// ---- kickall (restricted: bot owner/sudo or the group creator)
commands.kickall = async (sock, chatId, message) => {
    const gc = await adminGate(sock, chatId, message, { needBot: true });
    if (!gc) return;
    const privileged = await isPrivilegedSender(sock, chatId, message);
    if (!gc.isCreator && !privileged) {
        return reply(sock, chatId, message, banner('🔒 RESTRICTED', ['Only the group creator or bot owner can use `.kickall`.']));
    }
    if ((getArgs(message)[0] || '').toLowerCase() !== 'confirm') {
        return reply(sock, chatId, message, banner('⚠️ KICK ALL', ['This removes EVERY non-admin member.', 'To continue send: `.kickall confirm`']));
    }
    const botId = bareNum(sock.user?.id) || normJid(sock.user?.id);
    const targets = (gc.meta?.participants || [])
        .filter((p) => !p.admin && (bareNum(p.id) || normJid(p.id)) !== botId)
        .map((p) => p.id);
    await reply(sock, chatId, message, banner('🧹 KICK ALL', [`Removing ${targets.length} member(s)…`]));
    let removed = 0;
    for (let i = 0; i < targets.length; i += 5) {
        try { await sock.groupParticipantsUpdate(chatId, targets.slice(i, i + 5), 'remove'); removed += Math.min(5, targets.length - i); } catch (_) {}
        await sleep(2000);
    }
    return sock.sendMessage(chatId, { text: `✅ Removed ${removed} of ${targets.length} member(s).` });
};

// ---- rules
commands.rules = async (sock, chatId, message) => {
    if (!chatId.endsWith('@g.us')) return reply(sock, chatId, message, banner('⚠️ GROUP ONLY', ['Use this in a group.']));
    const rest = getRest(message);
    if (/^set\s+/i.test(rest)) {
        if (!(await adminGate(sock, chatId, message))) return;
        cfg(chatId).rules = rest.replace(/^set\s+/i, '').trim().slice(0, 2000);
        store.save();
        return reply(sock, chatId, message, banner('📜 RULES', ['✅ Rules saved.']));
    }
    if (/^clear$/i.test(rest)) {
        if (!(await adminGate(sock, chatId, message))) return;
        delete cfg(chatId).rules;
        store.save();
        return reply(sock, chatId, message, banner('📜 RULES', ['🗑️ Rules cleared.']));
    }
    const r = store.data.groups[chatId]?.rules;
    return reply(sock, chatId, message, banner('📜 GROUP RULES', [r || 'No rules set yet. Admins: `.rules set <text>`']));
};

// ---- afk
commands.afk = async (sock, chatId, message) => {
    const reason = getRest(message) || 'No reason given';
    const key = bareNum(getSenderId(message)) || normJid(getSenderId(message));
    if (key) {
        store.data.afk[key] = { reason: reason.slice(0, 200), since: Date.now() };
        store.save();
    }
    return reply(sock, chatId, message, banner('💤 AFK', [`You are now AFK: ${reason.slice(0, 200)}`, '_Send any message to come back._']));
};

// ---- poll
commands.poll = async (sock, chatId, message) => {
    const parts = getRest(message).split('|').map((s) => s.trim()).filter(Boolean);
    if (parts.length < 3 || parts.length > 13) {
        return reply(sock, chatId, message, banner('📊 POLL', ['Usage: `.poll Question | option 1 | option 2 | option 3`', 'Needs a question and 2 to 12 options.']));
    }
    const [name, ...values] = parts;
    return sock.sendMessage(chatId, { poll: { name: name.slice(0, 250), values: values.map((v) => v.slice(0, 100)), selectableCount: 1 } }, { quoted: message });
};

// ---- tagadmins
commands.tagadmins = async (sock, chatId, message) => {
    if (!chatId.endsWith('@g.us')) return reply(sock, chatId, message, banner('⚠️ GROUP ONLY', ['Use this in a group.']));
    const meta = await getGroupMeta(sock, chatId);
    const admins = (meta?.participants || []).filter((p) => p.admin);
    const text = getRest(message) || 'Admins, your attention please!';
    const lines = admins.map((p) => `• @${normJid(p.phoneNumber || p.phone_number || p.id)}`);
    return sock.sendMessage(chatId, { text: `📣 *${text}*\n\n${lines.join('\n')}`, mentions: admins.map((p) => p.id) }, { quoted: message });
};

module.exports = {
    commands,
    runGuards,
    onParticipantsUpdate,
    initSchedulers,
    menu: ['antibot', 'antispam', 'slowmode', 'antifakenumber', 'antichannelfwd', 'acceptall', 'rejectall', 'listrequest', 'lockat', 'unlockat', 'cancellock', 'cancelunlock', 'kickall', 'rules', 'afk', 'poll', 'tagadmins'],
    _test: { looksLikeBot }
};
