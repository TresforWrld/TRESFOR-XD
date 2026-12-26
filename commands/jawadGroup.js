/* ============================================================================
 * TRESFOR-XD | commands/jawadGroup.js
 * JAWAD-MD-style group / settings / owner commands that were missing or
 * stubbed in extraCommands.js. Routed BEFORE those stubs by the coordinator.
 *
 * Plain-text replies get the universal Unicode frame automatically, so this
 * module replies with plain lines (no banner of its own).
 *
 * Decisions where the JAWAD original is ambiguous:
 *  - .end          .mute already does announce-only, so .end is the named
 *                  "close this chat" variant: admin-only, announce-only,
 *                  and `.end open` (or .unmute) reopens. Same mechanism,
 *                  clearer intent for ending a session/game discussion.
 *  - .chreact(2)   A user cannot make the bot react to an arbitrary channel
 *                  post from a group/DM: Baileys needs the post's message
 *                  key inside that @newsletter chat. If the command is run
 *                  in the channel itself replying to a post, it reacts for
 *                  real; otherwise it explains the existing auto-react
 *                  (lib/universalStyle.js reactToChannelPostSafely, hooked
 *                  on messages.upsert, deduped per post).
 *  - .gcstatus(2)  Posts a WhatsApp Status visible to this group's members
 *                  (status@broadcast + statusJidList of participant phone
 *                  JIDs, same mechanism as commands/tostatus.js). The sent
 *                  key is remembered so .delgcstatus can delete the bot's
 *                  own status; other people's statuses cannot be deleted.
 *  - .antigcstatus Persisted toggle + isAntiGroupStatus() export. Group
 *                  status posts arrive as status@broadcast, not as group
 *                  messages, so groupGuard.runGuards cannot delete them;
 *                  main.js wiring (status handler) is still needed and even
 *                  then WhatsApp does not let the bot delete others' status.
 *  - .anticallmsg  Stores `message` in data/anticall.json next to `enabled`.
 *                  commands/anticall.js currently ignores that field (and
 *                  its writeState overwrites the file with {enabled} only),
 *                  so anticall.js wiring is needed: preserve `message` in
 *                  readState/writeState and use it in handleIncomingCall.
 *                  getAnticallMessage() is exported for that.
 *  - .fs1 / .fs2   No clues in repo/settings: fs1 = full stats report,
 *                  fs2 = file stats (data/ file sizes, names only).
 *  - .un1 / .un2   No clues in repo/settings: un1 = unban shortcut
 *                  (removes target from data/banned.json), un2 = unblock
 *                  shortcut (updateBlockStatus 'unblock'). Owner-only.
 *  - .paymsg       No payment/bank details exist in settings, so none are
 *                  invented: the template uses settings.botOwner and the
 *                  configured owner number only (or settings.paymentInfo /
 *                  paymentNumber if the owner ever adds them).
 * Skipped on purpose: .afk (real, with mention hook, in groupGuard.js),
 * .remind/.reminders (commands/reminders.js), .setgname/.setgdesc/.setgpp
 * (real in main.js/groupmanage.js; .updategname/.updategdesc/.gcpp here are
 * the JAWAD-named equivalents), .level/.rank (no XP system in the repo;
 * gameScores.json is quiz points, waifu rank is internal to that game).
 * ========================================================================== */

const fs = require('fs');
const path = require('path');
const isAdmin = require('../lib/isAdmin');
const settings = require('../settings');
const { getMediaTarget, downloadMedia, getSenderCandidates, normJid, normDigits } = require('../lib/botKit');

const COMMANDS = [
    'end', 'gcpp', 'accept', 'reject', 'requests', 'vote', 'vote2',
    'chreact', 'chreact2', 'gcstatus', 'gcstatus2', 'delgcstatus',
    'antigcstatus', 'antigroupstatus', 'updategname', 'updategdesc',
    'setwelcome', 'setgoodbye', 'anticallmsg',
    'status', 'status2', 'paymsg', 'fs1', 'fs2', 'un1', 'un2',
    'grouplink', 'warnlist', 'note', 'notes'
];

const BOOT_AT = Date.now();
const DEFAULT_ANTICALL_MSG = '🚫 Calls are not allowed. Your call was automatically rejected and you have been blocked.';

// TRESFOR_DATA_DIR override exists so tests never touch the real data/.
function dataDir() {
    return process.env.TRESFOR_DATA_DIR || path.join(__dirname, '..', 'data');
}
function dataFile(name) {
    return path.join(dataDir(), name);
}
function readJson(file, fallback) {
    try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (_) {
        return fallback;
    }
}
function writeJson(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

// ------------------------------------------------------------------ helpers
async function reply(sock, chatId, message, text, mentions) {
    return sock.sendMessage(
        chatId,
        { text, ...(mentions && mentions.length ? { mentions } : {}) },
        { quoted: message }
    );
}

function senderJid(message) {
    const k = message?.key || {};
    return k.participant || k.participantPn || k.participantAlt || message?.participant || k.remoteJid || '';
}
function senderKey(message) {
    const cands = getSenderCandidates(message);
    for (const c of cands) {
        const d = normDigits(c);
        if (d) return d;
    }
    return normJid(senderJid(message));
}
function tag(jid) {
    return `@${normJid(jid)}`;
}
function isGroup(chatId) {
    return String(chatId || '').endsWith('@g.us');
}

async function ownerCheck(sock, chatId, message, ctx) {
    if (ctx?.isOwner || ctx?.isOwnerOrSudo || message?.key?.fromMe) return true;
    if (ctx && ('isOwner' in ctx || 'isOwnerOrSudo' in ctx)) return false;
    try {
        const { isOwnerOrSudo } = require('../lib/botKit');
        return Boolean(await isOwnerOrSudo(sock, chatId, message));
    } catch (_) {
        return false;
    }
}

// Returns { meta } when allowed, otherwise replies and returns null.
// Owner bypasses the sender-admin check, never the bot-admin requirement.
async function adminGate(sock, chatId, message, ctx, { needBot = false } = {}) {
    if (!isGroup(chatId)) {
        await reply(sock, chatId, message, '👥 Group only command.');
        return null;
    }
    let isSenderAdmin = false;
    let isBotAdmin = false;
    for (const cand of getSenderCandidates(message)) {
        const r = await isAdmin(sock, chatId, cand).catch(() => ({}));
        isSenderAdmin = isSenderAdmin || Boolean(r?.isSenderAdmin);
        isBotAdmin = isBotAdmin || Boolean(r?.isBotAdmin);
        if (isSenderAdmin && isBotAdmin) break;
    }
    if (!isSenderAdmin && !(await ownerCheck(sock, chatId, message, ctx))) {
        await reply(sock, chatId, message, '🔒 Admins only. Only group admins can use this command.');
        return null;
    }
    if (needBot && !isBotAdmin) {
        await reply(sock, chatId, message, '⚠️ Bot not admin. Please make the bot a group admin first.');
        return null;
    }
    let meta = null;
    try { meta = await sock.groupMetadata(chatId); } catch (_) {}
    return { meta, isSenderAdmin, isBotAdmin };
}

async function ownerGate(sock, chatId, message, ctx) {
    if (await ownerCheck(sock, chatId, message, ctx)) return true;
    await reply(sock, chatId, message, '🔒 Owner only. This command is for the bot owner.');
    return false;
}

function targetFromArg(message, arg) {
    const ci = message?.message?.extendedTextMessage?.contextInfo
        || message?.message?.imageMessage?.contextInfo
        || message?.message?.videoMessage?.contextInfo;
    if (ci?.mentionedJid?.length) return ci.mentionedJid[0];
    if (ci?.participant) return ci.participant;
    const digits = String(arg || '').replace(/\D/g, '');
    if (digits.length >= 7) return `${digits}@s.whatsapp.net`;
    return '';
}

function fmtUptime(ms) {
    const sec = Math.floor(ms / 1000);
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${d ? `${d}d ` : ''}${h}h ${m}m ${s}s`;
}
function fmtBytes(n) {
    if (!Number.isFinite(n)) return 'N/A';
    const u = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let v = n;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
    return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
}
function botMode() {
    const mode = readJson(dataFile('messageCount.json'), {});
    if (typeof mode.isPublic === 'boolean') return mode.isPublic ? 'Public' : 'Private';
    return settings?.commandMode ? String(settings.commandMode) : 'Public';
}

// ------------------------------------------------------------------- group
async function cmdEnd(sock, chatId, message, arg, ctx) {
    if (!(await adminGate(sock, chatId, message, ctx, { needBot: true }))) return;
    const sub = String(arg || '').trim().toLowerCase();
    if (sub === 'open' || sub === 'off' || sub === 'unlock') {
        await sock.groupSettingUpdate(chatId, 'not_announcement');
        return reply(sock, chatId, message, '🔓 Chat reopened. Everyone can send messages again.');
    }
    if (sub && sub !== 'close' && sub !== 'on' && sub !== 'lock') {
        return reply(sock, chatId, message, '🏁 Usage: `.end` closes the chat (admins only can send), `.end open` reopens it. Same lock as `.mute` / `.unmute`.');
    }
    await sock.groupSettingUpdate(chatId, 'announcement');
    return reply(sock, chatId, message, '🏁 Chat closed. Only admins can send messages now.\nUse `.end open` or `.unmute` to reopen.');
}

async function cmdGcpp(sock, chatId, message, arg, ctx) {
    if (!(await adminGate(sock, chatId, message, ctx, { needBot: true }))) return;
    const target = getMediaTarget(message, ['image', 'sticker']);
    if (!target) {
        return reply(sock, chatId, message, '🖼️ Reply to an image or sticker with `.gcpp` to set it as the group profile picture.');
    }
    const buffer = await downloadMedia(target, 10 * 1024 * 1024);
    if (!buffer?.length) throw new Error('Downloaded media was empty');
    const tmpDir = path.join(process.cwd(), 'tmp');
    fs.mkdirSync(tmpDir, { recursive: true });
    const imgPath = path.join(tmpDir, `gcpp_${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`);
    try {
        fs.writeFileSync(imgPath, buffer);
        await sock.updateProfilePicture(chatId, { url: imgPath });
    } finally {
        try { fs.unlinkSync(imgPath); } catch (_) {}
    }
    return reply(sock, chatId, message, '✅ Group profile picture updated.');
}

// ----------------------------------------------------------- join requests
function requestJid(r) {
    return r?.jid || r?.phone_number || r?.phoneNumber || r?.id || '';
}
async function listPending(sock, chatId) {
    try {
        const list = await sock.groupRequestParticipantsList(chatId);
        return Array.isArray(list) ? list : [];
    } catch (_) {
        return null;
    }
}

async function cmdRequests(sock, chatId, message, arg, ctx) {
    if (!(await adminGate(sock, chatId, message, ctx, { needBot: true }))) return;
    const list = await listPending(sock, chatId);
    if (list === null) return reply(sock, chatId, message, '❌ Could not fetch join requests. The bot must be admin and join approval must be on.');
    if (!list.length) return reply(sock, chatId, message, '📥 No pending join requests.');
    const lines = list.slice(0, 40).map((r, i) => {
        const jid = requestJid(r);
        const when = r?.request_time ? ` (${new Date(Number(r.request_time) * 1000).toLocaleString('en-GB')})` : '';
        return `${i + 1}. +${normJid(jid)}${when}`;
    });
    if (list.length > 40) lines.push(`…and ${list.length - 40} more`);
    return reply(sock, chatId, message,
        `📥 Pending join requests (${list.length}):\n${lines.join('\n')}\n\nApprove: \`.accept @user\` / \`.accept #1\` / \`.accept all\`\nReject: \`.reject @user\` / \`.reject #1\` / \`.reject all\``);
}

async function cmdAcceptReject(sock, chatId, message, arg, ctx, decision) {
    if (!(await adminGate(sock, chatId, message, ctx, { needBot: true }))) return;
    const verb = decision === 'approve' ? 'accept' : 'reject';
    const list = await listPending(sock, chatId);
    if (list === null) return reply(sock, chatId, message, '❌ Could not fetch join requests. The bot must be admin and join approval must be on.');
    if (!list.length) return reply(sock, chatId, message, '📥 No pending join requests.');

    const raw = String(arg || '').trim();
    let targets = [];
    if (/^all$/i.test(raw)) {
        targets = list.map(requestJid).filter(Boolean);
    } else if (/^#\d+$/.test(raw)) {
        const idx = Number(raw.slice(1)) - 1;
        if (list[idx]) targets = [requestJid(list[idx])];
    } else {
        const wanted = targetFromArg(message, raw);
        const wantedDigits = normDigits(wanted);
        const wantedToken = normJid(wanted);
        const match = list.find((r) => {
            const jid = requestJid(r);
            return jid === wanted
                || (wantedToken && normJid(jid) === wantedToken)
                || (wantedDigits && normDigits(jid).endsWith(wantedDigits));
        });
        if (match) targets = [requestJid(match)];
        else if (wanted) {
            return reply(sock, chatId, message, `⚠️ ${tag(wanted)} has no pending join request here. Use \`.requests\` to see who is waiting.`, [wanted]);
        }
    }
    if (!targets.length) {
        return reply(sock, chatId, message, `📥 Usage: \`.${verb} @user\`, \`.${verb} <number>\`, \`.${verb} #<position from .requests>\` or \`.${verb} all\` (${list.length} pending).`);
    }
    let done = 0;
    for (let i = 0; i < targets.length; i += 20) {
        const batch = targets.slice(i, i + 20);
        try {
            await sock.groupRequestParticipantsUpdate(chatId, batch, decision);
            done += batch.length;
        } catch (_) {}
    }
    const label = decision === 'approve' ? '✅ Approved' : '🚫 Rejected';
    if (targets.length === 1) {
        return reply(sock, chatId, message, done ? `${label} ${tag(targets[0])}.` : `❌ Could not ${verb} ${tag(targets[0])}.`, [targets[0]]);
    }
    return reply(sock, chatId, message, `${label} ${done} of ${targets.length} join request(s).`);
}

// -------------------------------------------------------------------- polls
async function cmdVote(sock, chatId, message, arg) {
    const parts = String(arg || '').split('|').map((s) => s.trim()).filter(Boolean);
    if (parts.length < 3 || parts.length > 13) {
        return reply(sock, chatId, message, '📊 Usage: `.vote Question | option 1 | option 2 | option 3`\nNeeds a question and 2 to 12 options. For a quick yes/no vote use `.vote2 <question>`.');
    }
    const [name, ...values] = parts;
    return sock.sendMessage(chatId, {
        poll: { name: name.slice(0, 250), values: values.map((v) => v.slice(0, 100)), selectableCount: 1 }
    }, { quoted: message });
}

async function cmdVote2(sock, chatId, message, arg) {
    const question = String(arg || '').trim();
    if (!question) {
        return reply(sock, chatId, message, '📊 Usage: `.vote2 <question>` — starts a Yes/No poll.\nExample: `.vote2 Movie night on Friday?`');
    }
    return sock.sendMessage(chatId, {
        poll: { name: question.slice(0, 250), values: ['Yes ✅', 'No ❌'], selectableCount: 1 }
    }, { quoted: message });
}

// ------------------------------------------------------------- channel react
async function cmdChreact(sock, chatId, message, arg, variant) {
    const emoji = (String(arg || '').trim().split(/\s+/)[0] || (variant === 2 ? '🔥' : '❤️')).slice(0, 8);
    const ci = message?.message?.extendedTextMessage?.contextInfo;
    // Real path: run inside the channel, replying to the post to react to.
    if (String(chatId).endsWith('@newsletter') && ci?.stanzaId) {
        await sock.sendMessage(chatId, {
            react: { text: emoji, key: { remoteJid: chatId, id: ci.stanzaId, fromMe: false } }
        });
        return reply(sock, chatId, message, `✅ Reacted ${emoji} to that channel post.`);
    }
    return reply(sock, chatId, message, [
        `📢 Channel react ${emoji}`,
        'The bot already auto-reacts to new posts on its channel: every incoming channel post gets a reaction automatically (once per post, no command needed).',
        'Reacting to a specific older post on demand is not possible from a group/DM — WhatsApp only allows it inside the channel itself, replying to that post with `.chreact <emoji>`.'
    ].join('\n'));
}

// -------------------------------------------------------------- group status
function statusRecipients(meta) {
    const out = [];
    for (const p of meta?.participants || []) {
        const jid = [p.phoneNumber, p.phone_number, p.jid, p.id]
            .find((j) => typeof j === 'string' && j.endsWith('@s.whatsapp.net'));
        if (jid && !out.includes(jid)) out.push(jid);
    }
    return out;
}
function rememberGroupStatus(chatId, sent) {
    if (!sent?.key) return;
    const file = dataFile('groupStatus.json');
    const data = readJson(file, {});
    data[chatId] = { key: sent.key, at: Date.now() };
    try { writeJson(file, data); } catch (_) {}
}

async function cmdGcstatus(sock, chatId, message, arg, ctx, variant) {
    const gate = await adminGate(sock, chatId, message, ctx);
    if (!gate) return;
    const recipients = statusRecipients(gate.meta);
    const opts = recipients.length ? { statusJidList: recipients } : {};
    const caption = String(arg || '').trim();

    if (variant === 2) {
        const target = getMediaTarget(message, ['image', 'video', 'audio']);
        if (!target) {
            return reply(sock, chatId, message, '📲 Usage: reply to an image/video/audio with `.gcstatus2 [caption]` to post it as a status for this group\'s members. For text use `.gcstatus <text>`.');
        }
        const buffer = await downloadMedia(target, 60 * 1024 * 1024);
        if (!buffer?.length) throw new Error('Downloaded media was empty');
        const content = target.kind === 'image'
            ? { image: buffer, caption }
            : target.kind === 'video'
                ? { video: buffer, mimetype: target.mimetype || 'video/mp4', caption }
                : { audio: buffer, mimetype: target.mimetype || 'audio/mp4', ptt: Boolean(target.node?.ptt) };
        const sent = await sock.sendMessage('status@broadcast', content, opts);
        rememberGroupStatus(chatId, sent);
        return reply(sock, chatId, message, `✅ ${target.kind[0].toUpperCase()}${target.kind.slice(1)} status posted for ${recipients.length || 'the default list of'} group member(s).`);
    }

    const text = caption || String(message?.message?.extendedTextMessage?.contextInfo?.quotedMessage?.conversation || '').trim();
    if (!text) {
        return reply(sock, chatId, message, '📲 Usage: `.gcstatus <text>` posts a text status visible to this group\'s members. Reply to media with `.gcstatus2` for image/video/audio.');
    }
    const sent = await sock.sendMessage('status@broadcast', { text, backgroundColor: '#1E1E2E', font: 1 }, opts);
    rememberGroupStatus(chatId, sent);
    return reply(sock, chatId, message, `✅ Text status posted for ${recipients.length || 'the default list of'} group member(s).`);
}

async function cmdDelGcstatus(sock, chatId, message, arg, ctx) {
    if (!(await adminGate(sock, chatId, message, ctx))) return;
    const file = dataFile('groupStatus.json');
    const data = readJson(file, {});
    const entry = data[chatId];
    if (!entry?.key) {
        return reply(sock, chatId, message, '🗑️ No bot-posted group status to delete. Only a status the bot itself posted with `.gcstatus`/`.gcstatus2` can be deleted — other people\'s statuses cannot be removed by the bot.');
    }
    try {
        await sock.sendMessage('status@broadcast', { delete: entry.key });
        delete data[chatId];
        writeJson(file, data);
        return reply(sock, chatId, message, '🗑️ The bot\'s last group status was deleted.');
    } catch (_) {
        return reply(sock, chatId, message, '❌ Could not delete that status (it may have already expired — statuses last 24h).');
    }
}

function isAntiGroupStatus(chatId) {
    const data = readJson(dataFile('antiGroupStatus.json'), {});
    return Boolean(data?.[chatId]?.enabled);
}

async function cmdAntiGcstatus(sock, chatId, message, arg, ctx) {
    if (!(await adminGate(sock, chatId, message, ctx))) return;
    const sub = String(arg || '').trim().toLowerCase();
    const file = dataFile('antiGroupStatus.json');
    const data = readJson(file, {});
    if (sub !== 'on' && sub !== 'off') {
        return reply(sock, chatId, message, `🚫 Anti-group-status is currently *${isAntiGroupStatus(chatId) ? 'ON' : 'OFF'}* for this group.\nUsage: \`.antigcstatus on\` / \`.antigcstatus off\`\nNote: WhatsApp does not let the bot delete other members' statuses, so this records the group's policy; enforcement wiring in the status handler is still pending.`);
    }
    data[chatId] = { enabled: sub === 'on', by: senderKey(message), at: Date.now() };
    writeJson(file, data);
    return reply(sock, chatId, message, sub === 'on'
        ? '🚫 Anti-group-status *enabled* for this group (policy saved; see `.antigcstatus` for the WhatsApp limitation).'
        : '✅ Anti-group-status *disabled* for this group.');
}

// --------------------------------------------------------- group name / desc
async function cmdUpdateGname(sock, chatId, message, arg, ctx) {
    if (!(await adminGate(sock, chatId, message, ctx, { needBot: true }))) return;
    const name = String(arg || '').trim();
    if (!name) return reply(sock, chatId, message, '✏️ Usage: `.updategname <new group name>`');
    await sock.groupUpdateSubject(chatId, name.slice(0, 100));
    return reply(sock, chatId, message, `✅ Group name updated to: ${name.slice(0, 100)}`);
}

async function cmdUpdateGdesc(sock, chatId, message, arg, ctx) {
    if (!(await adminGate(sock, chatId, message, ctx, { needBot: true }))) return;
    const desc = String(arg || '').trim();
    if (!desc) return reply(sock, chatId, message, '✏️ Usage: `.updategdesc <new group description>`');
    await sock.groupUpdateDescription(chatId, desc.slice(0, 2048));
    return reply(sock, chatId, message, '✅ Group description updated.');
}

// ------------------------------------------------------------ welcome/goodbye
async function cmdSetWelcomeGoodbye(sock, chatId, message, arg, ctx, kind) {
    if (!(await adminGate(sock, chatId, message, ctx))) return;
    const lib = require('../lib/index');
    const isWelcome = kind === 'welcome';
    const cmdName = isWelcome ? 'setwelcome' : 'setgoodbye';
    const getMsg = isWelcome ? lib.getWelcome : lib.getGoodbye;
    const isOn = isWelcome ? lib.isWelcomeOn : lib.isGoodByeOn;
    const add = isWelcome ? lib.addWelcome : lib.addGoodbye;
    const del = isWelcome ? lib.delWelcome : lib.delGoodBye;
    const label = isWelcome ? 'Welcome' : 'Goodbye';
    const fallback = isWelcome ? 'Welcome {user} to {group}! 🎉' : 'Goodbye {user} 👋';

    const raw = String(arg || '').trim();
    const lower = raw.toLowerCase();
    if (!raw) {
        const current = await getMsg(chatId);
        const on = await isOn(chatId);
        return reply(sock, chatId, message, [
            `${isWelcome ? '📥' : '📤'} ${label} message: *${on ? 'ON' : 'OFF'}*`,
            `Current: ${current || '(none set)'}`,
            '',
            `Set: \`.${cmdName} <message>\``,
            `Off/reset: \`.${cmdName} off\``,
            'Placeholders: {user} mentions the member, {group} is the group name' + (isWelcome ? ', {description} is the group description.' : '.')
        ].join('\n'));
    }
    if (lower === 'off' || lower === 'reset' || lower === 'disable') {
        await del(chatId);
        return reply(sock, chatId, message, `✅ ${label} messages *disabled* for this group.`);
    }
    if (lower === 'on' || lower === 'enable') {
        const current = await getMsg(chatId);
        await add(chatId, true, current || fallback);
        return reply(sock, chatId, message, `✅ ${label} messages *enabled*.`);
    }
    const template = raw.replace(/^set\s+/i, '').trim().slice(0, 2000);
    await add(chatId, true, template);
    return reply(sock, chatId, message, `✅ ${label} message set and enabled:\n${template}`);
}

// ------------------------------------------------------------------ anticall
function readAnticallState() {
    return readJson(dataFile('anticall.json'), {});
}
function getAnticallMessage() {
    const msg = readAnticallState()?.message;
    return typeof msg === 'string' && msg.trim() ? msg : DEFAULT_ANTICALL_MSG;
}

async function cmdAnticallMsg(sock, chatId, message, arg, ctx) {
    if (!(await ownerGate(sock, chatId, message, ctx))) return;
    const raw = String(arg || '').trim();
    const state = readAnticallState();
    if (!raw) {
        return reply(sock, chatId, message, [
            `📞 Anticall: *${state.enabled ? 'ON' : 'OFF'}* (toggle with \`.anticall on/off\`)`,
            `Rejection message: ${getAnticallMessage()}`,
            '',
            'Set: `.anticallmsg <message>`',
            'Reset: `.anticallmsg reset`'
        ].join('\n'));
    }
    if (/^(reset|off|clear|default)$/i.test(raw)) {
        delete state.message;
        writeJson(dataFile('anticall.json'), { enabled: Boolean(state.enabled) });
        return reply(sock, chatId, message, '✅ Anticall message reset to the default.');
    }
    const text = raw.replace(/^set\s+/i, '').trim().slice(0, 1000);
    writeJson(dataFile('anticall.json'), { enabled: Boolean(state.enabled), message: text });
    return reply(sock, chatId, message, `✅ Anticall rejection message saved:\n${text}`);
}

// -------------------------------------------------------------- owner / stats
function statusLines(sock, chatId) {
    const mem = process.memoryUsage();
    const lines = [
        `🤖 ${settings?.botName || 'TRESFOR-XD'} v${settings?.version || '2.0'}`,
        '✅ Status: Online',
        `⏱️ Uptime: ${fmtUptime(Date.now() - BOOT_AT)} (process ${fmtUptime(process.uptime() * 1000)})`,
        `🌐 Mode: ${botMode()}`,
        `💾 Memory: ${fmtBytes(mem.rss)} RSS / ${fmtBytes(mem.heapUsed)} heap`,
        `🟢 Node: ${process.version} (${process.platform})`
    ];
    const chats = sock?.store?.chats;
    const chatCount = chats ? (typeof chats.all === 'function' ? chats.all().length : Object.keys(chats).length) : null;
    if (chatCount !== null) lines.push(`💬 Chats in store: ${chatCount}`);
    if (isGroup(chatId)) lines.push('👥 This chat: group');
    return lines;
}

async function cmdStatus(sock, chatId, message, arg, ctx, variant) {
    if (variant === 2) {
        const toggle = (file) => (readJson(dataFile(file), {}).enabled ? 'ON' : 'OFF');
        return reply(sock, chatId, message, [
            `✅ Online • ⏱️ ${fmtUptime(Date.now() - BOOT_AT)} • 🌐 ${botMode()}`,
            `📞 Anticall: ${toggle('anticall.json')} • 📲 Auto-status: ${toggle('autoStatus.json')} • 👀 Autoread: ${toggle('autoread.json')} • ⌨️ Autotyping: ${toggle('autotyping.json')}`,
            'Full report: `.status` (owner extras: `.fs1`, `.fs2`)'
        ].join('\n'));
    }
    return reply(sock, chatId, message, statusLines(sock, chatId).join('\n'));
}

async function cmdPaymsg(sock, chatId, message, arg, ctx) {
    if (!(await ownerGate(sock, chatId, message, ctx))) return;
    const raw = String(arg || '').trim();
    if (!raw) {
        return reply(sock, chatId, message, '💳 Usage: `.paymsg <amount> [note]`\nExample: `.paymsg 500 Website deposit`\nNo bank details are configured in settings, so the message uses the owner name/number only.');
    }
    const [amount, ...rest] = raw.split(/\s+/);
    const note = rest.join(' ').trim();
    const payInfo = settings?.paymentInfo || settings?.paymentDetails || '';
    const payNumber = settings?.paymentNumber || settings?.ownerNumber || '';
    const lines = [
        '💳 Payment Request',
        `Amount: ${amount}`,
        ...(note ? [`For: ${note}`] : []),
        `To: ${settings?.botOwner || 'TRESFOR-XD'}${payNumber ? ` (${payNumber})` : ''}`,
        ...(payInfo ? [String(payInfo)] : []),
        'Please send proof of payment after paying. Thank you! 🙏'
    ];
    return reply(sock, chatId, message, lines.join('\n'));
}

function dataFileStats() {
    let names = [];
    try { names = fs.readdirSync(dataDir()); } catch (_) {}
    const stats = [];
    for (const name of names) {
        try {
            const st = fs.statSync(path.join(dataDir(), name));
            if (st.isFile()) stats.push({ name, size: st.size });
        } catch (_) {}
    }
    return stats.sort((a, b) => b.size - a.size);
}

async function cmdFs(sock, chatId, message, arg, ctx, variant) {
    if (!(await ownerGate(sock, chatId, message, ctx))) return;
    const stats = dataFileStats();
    const total = stats.reduce((sum, f) => sum + f.size, 0);
    if (variant === 2) {
        const lines = stats.slice(0, 15).map((f) => `• ${f.name}: ${fmtBytes(f.size)}`);
        return reply(sock, chatId, message, [
            `🗂️ File stats (data/): ${stats.length} file(s), ${fmtBytes(total)} total`,
            ...(lines.length ? lines : ['(no data files yet)']),
            ...(stats.length > 15 ? [`…and ${stats.length - 15} more`] : [])
        ].join('\n'));
    }
    const load = require('os').loadavg().map((n) => n.toFixed(2)).join(' / ');
    return reply(sock, chatId, message, [
        '📊 Full stats',
        ...statusLines(sock, chatId),
        `🧮 Load average: ${load}`,
        `🗂️ Data files: ${stats.length} (${fmtBytes(total)}) — details: \`.fs2\``,
        `🧩 This module: ${COMMANDS.length} commands`
    ].join('\n'));
}

async function cmdUn(sock, chatId, message, arg, ctx, variant) {
    if (!(await ownerGate(sock, chatId, message, ctx))) return;
    const target = targetFromArg(message, arg);
    if (!target) {
        return reply(sock, chatId, message, variant === 1
            ? '✅ Usage: `.un1 @user` (or number / reply) — unban shortcut, removes the user from the bot ban list.'
            : '✅ Usage: `.un2 @user` (or number / reply) — unblock shortcut, unblocks the user on WhatsApp.');
    }
    if (variant === 2) {
        if (typeof sock.updateBlockStatus !== 'function') throw new Error('updateBlockStatus not available');
        await sock.updateBlockStatus(target, 'unblock');
        return reply(sock, chatId, message, `✅ Unblocked ${tag(target)}.`, [target]);
    }
    const file = dataFile('banned.json');
    const banned = readJson(file, []);
    if (Array.isArray(banned)) {
        const idx = banned.indexOf(target);
        if (idx === -1) return reply(sock, chatId, message, `ℹ️ ${tag(target)} is not banned.`, [target]);
        banned.splice(idx, 1);
        writeJson(file, banned);
    } else if (banned && typeof banned === 'object' && banned[target]) {
        delete banned[target];
        writeJson(file, banned);
    } else {
        return reply(sock, chatId, message, `ℹ️ ${tag(target)} is not banned.`, [target]);
    }
    return reply(sock, chatId, message, `✅ Unbanned ${tag(target)}.`, [target]);
}

// --------------------------------------------------------------- quality adds
async function cmdGrouplink(sock, chatId, message) {
    if (!isGroup(chatId)) return reply(sock, chatId, message, '👥 Group only command.');
    try {
        const code = await sock.groupInviteCode(chatId);
        if (!code) throw new Error('no code');
        return reply(sock, chatId, message, `🔗 Group link:\nhttps://chat.whatsapp.com/${code}`);
    } catch (_) {
        return reply(sock, chatId, message, '❌ Could not get the group link. The bot must be a group admin.');
    }
}

async function cmdWarnlist(sock, chatId, message) {
    if (!isGroup(chatId)) return reply(sock, chatId, message, '👥 Group only command.');
    const all = readJson(dataFile('warnings.json'), {});
    const groupWarns = (all && typeof all[chatId] === 'object' && all[chatId]) ? all[chatId] : {};
    const entries = Object.entries(groupWarns)
        .filter(([, n]) => Number(n) > 0)
        .sort((a, b) => Number(b[1]) - Number(a[1]));
    if (!entries.length) return reply(sock, chatId, message, '✅ No warnings in this group.');
    const shown = entries.slice(0, 30);
    const lines = shown.map(([jid, n], i) => `${i + 1}. ${tag(jid)} — ${n} warning(s)`);
    if (entries.length > 30) lines.push(`…and ${entries.length - 30} more`);
    return reply(sock, chatId, message, `⚠️ Warnings in this group (${entries.length}):\n${lines.join('\n')}`,
        shown.map(([jid]) => jid));
}

async function cmdNote(sock, chatId, message, arg, listOnly) {
    const file = dataFile('notes.json');
    const data = readJson(file, {});
    const key = senderKey(message);
    if (!key) return reply(sock, chatId, message, '📝 Could not identify you for notes.');
    if (!Array.isArray(data[key])) data[key] = [];
    const notes = data[key];
    const raw = String(arg || '').trim();
    const lower = raw.toLowerCase();

    const showList = () => reply(sock, chatId, message, notes.length
        ? `📝 Your notes (${notes.length}):\n${notes.map((n, i) => `${i + 1}. ${n.text}`).join('\n')}\n\nDelete: \`.note del <number>\` • Clear: \`.note clear\``
        : '📝 You have no notes yet. Save one with `.note <text>`.');

    if (listOnly || !raw || lower === 'list') return showList();
    if (lower === 'clear' || lower === 'clearall') {
        data[key] = [];
        writeJson(file, data);
        return reply(sock, chatId, message, '🗑️ All your notes cleared.');
    }
    const delMatch = /^(?:del|delete|remove)\s+#?(\d+)$/i.exec(raw);
    if (delMatch) {
        const idx = Number(delMatch[1]) - 1;
        if (!notes[idx]) return reply(sock, chatId, message, `⚠️ No note #${delMatch[1]}. You have ${notes.length} note(s).`);
        const [removed] = notes.splice(idx, 1);
        writeJson(file, data);
        return reply(sock, chatId, message, `🗑️ Deleted note: ${removed.text}`);
    }
    const text = raw.replace(/^add\s+/i, '').trim().slice(0, 500);
    if (!text) return showList();
    if (notes.length >= 50) return reply(sock, chatId, message, '⚠️ Note limit reached (50). Delete some with `.note del <number>`.');
    notes.push({ text, at: Date.now() });
    writeJson(file, data);
    return reply(sock, chatId, message, `📝 Note saved (#${notes.length}): ${text}\nSee all with \`.notes\`.`);
}

// ------------------------------------------------------------------- router
async function handle(sock, chatId, message, cmd, arg, ctx = {}) {
    const name = String(cmd || '').trim().toLowerCase().replace(/^[.!#/\\]/, '');
    if (!COMMANDS.includes(name)) return false;
    const text = typeof arg === 'string' ? arg : (Array.isArray(arg) ? arg.join(' ') : '');
    try {
        switch (name) {
            case 'end': await cmdEnd(sock, chatId, message, text, ctx); break;
            case 'gcpp': await cmdGcpp(sock, chatId, message, text, ctx); break;
            case 'requests': await cmdRequests(sock, chatId, message, text, ctx); break;
            case 'accept': await cmdAcceptReject(sock, chatId, message, text, ctx, 'approve'); break;
            case 'reject': await cmdAcceptReject(sock, chatId, message, text, ctx, 'reject'); break;
            case 'vote': await cmdVote(sock, chatId, message, text); break;
            case 'vote2': await cmdVote2(sock, chatId, message, text); break;
            case 'chreact': await cmdChreact(sock, chatId, message, String(text || '').trim() === '2' ? '' : text, String(text || '').trim() === '2' ? 2 : 1); break;
            case 'chreact2': await cmdChreact(sock, chatId, message, text, 2); break;
            case 'gcstatus': await cmdGcstatus(sock, chatId, message, text, ctx, 1); break;
            case 'gcstatus2': await cmdGcstatus(sock, chatId, message, text, ctx, 2); break;
            case 'delgcstatus': await cmdDelGcstatus(sock, chatId, message, text, ctx); break;
            case 'antigcstatus':
            case 'antigroupstatus': await cmdAntiGcstatus(sock, chatId, message, text, ctx); break;
            case 'updategname': await cmdUpdateGname(sock, chatId, message, text, ctx); break;
            case 'updategdesc': await cmdUpdateGdesc(sock, chatId, message, text, ctx); break;
            case 'setwelcome': await cmdSetWelcomeGoodbye(sock, chatId, message, text, ctx, 'welcome'); break;
            case 'setgoodbye': await cmdSetWelcomeGoodbye(sock, chatId, message, text, ctx, 'goodbye'); break;
            case 'anticallmsg': await cmdAnticallMsg(sock, chatId, message, text, ctx); break;
            case 'status': await cmdStatus(sock, chatId, message, text, ctx, 1); break;
            case 'status2': await cmdStatus(sock, chatId, message, text, ctx, 2); break;
            case 'paymsg': await cmdPaymsg(sock, chatId, message, text, ctx); break;
            case 'fs1': await cmdFs(sock, chatId, message, text, ctx, 1); break;
            case 'fs2': await cmdFs(sock, chatId, message, text, ctx, 2); break;
            case 'un1': await cmdUn(sock, chatId, message, text, ctx, 1); break;
            case 'un2': await cmdUn(sock, chatId, message, text, ctx, 2); break;
            case 'grouplink': await cmdGrouplink(sock, chatId, message); break;
            case 'warnlist': await cmdWarnlist(sock, chatId, message); break;
            case 'note': await cmdNote(sock, chatId, message, text, false); break;
            case 'notes': await cmdNote(sock, chatId, message, text, true); break;
            default: return false;
        }
    } catch (err) {
        console.error(`[JAWADGROUP] .${name}:`, err?.message || err);
        try {
            await reply(sock, chatId, message, `❌ .${name} failed: ${String(err?.message || err).slice(0, 200)}`);
        } catch (_) {}
    }
    return true;
}

module.exports = { handle, COMMANDS, isAntiGroupStatus, getAnticallMessage };
