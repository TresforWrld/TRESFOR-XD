/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/reminders.js
 * Description : University-section reminder system (⏰ reaction).
 *               .remind <when> <message>   -> remind this chat at a set time
 *               .reminders                  -> list pending reminders
 *               .unremind <id|all>          -> cancel reminders
 *               In groups every member is silently mentioned (use "me" to ping only
 *               yourself). Reminders persist in data/reminders.json and
 *               survive restarts.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const settings = require('../settings');

const DATA_DIR = path.join(__dirname, '../data');
const DATA_FILE = path.join(DATA_DIR, 'reminders.json');

// Zambia (CAT) = UTC+2, no daylight saving. Override with settings.tzOffsetHours.
const TZ_OFFSET_HOURS = Number.isFinite(Number(settings.tzOffsetHours)) ? Number(settings.tzOffsetHours) : 2;
const TZ_LABEL = settings.tzLabel || 'CAT';
const TZ_OFFSET_MS = TZ_OFFSET_HOURS * 3600000;

const MIN_DELAY_MS = 10 * 1000;
const MAX_DELAY_MS = 365 * 24 * 3600000;
const MAX_PER_CHAT = 25;
const MAX_TEXT_LEN = 500;
const TICK_MS = 10 * 1000;
const GROUP_REMINDERS_ADMIN_ONLY = false; // set true to let only group admins create group reminders

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

let reminders = loadReminders();
let activeSock = null;
let timer = null;

/* ------------------------------ persistence ------------------------------ */

function loadReminders() {
    try {
        if (!fs.existsSync(DATA_FILE)) return [];
        const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
        console.error('[REMIND] Failed to load reminders:', err?.message || err);
        return [];
    }
}

function saveReminders() {
    try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        const clean = reminders.map(({ sending, ...rest }) => rest);
        const tmp = `${DATA_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(clean, null, 2));
        fs.renameSync(tmp, DATA_FILE);
    } catch (err) {
        console.error('[REMIND] Failed to save reminders:', err?.message || err);
    }
}

/* -------------------------------- helpers -------------------------------- */

function box(title, lines) {
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ ${String(title).normalize('NFKC').toUpperCase()}`,
        '┗━━━━━━━━━━━━━❥❥❥',
        ...lines.map((l) => `✩ ${l}`)
    ].join('\n');
}

function pad(n) {
    return String(n).padStart(2, '0');
}

function formatLocal(ms) {
    const d = new Date(ms + TZ_OFFSET_MS);
    return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} (${TZ_LABEL})`;
}

function formatDuration(ms) {
    let s = Math.max(0, Math.round(ms / 1000));
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    const out = [];
    if (d) out.push(`${d}d`);
    if (h) out.push(`${h}h`);
    if (m) out.push(`${m}m`);
    if (!out.length || (s && !d && !h)) out.push(`${s}s`);
    return out.join(' ');
}

function numberOf(jid) {
    return String(jid || '').split('@')[0].split(':')[0];
}

function newId() {
    let id;
    do {
        id = Math.random().toString(36).slice(2, 6);
    } while (reminders.some((r) => r.id === id));
    return id;
}

function unitToMs(unit) {
    switch (String(unit)[0].toLowerCase()) {
        case 'w': return 7 * 86400000;
        case 'd': return 86400000;
        case 'h': return 3600000;
        case 'm': return 60000;
        default: return 1000;
    }
}

/**
 * Parses a time expression at the START of the input and returns the rest as
 * the message. Supported:
 *   10m | 2h | 1d | 1h30m | in 45 min          (relative)
 *   15:30 | 3pm | 3:30pm | at 8am              (clock, next occurrence)
 *   tomorrow 9am | today 18:00                 (day + clock)
 *   2026-12-25 08:00 | 25/12 08:00 | 25/12/2026 08:00
 */
function parseWhen(input, nowMs = Date.now()) {
    let s = String(input || '').trim().replace(/^(in|at)\s+/i, '');
    if (!s) return null;

    // relative durations
    const relRe = /^(\d+)\s*(weeks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])\s*/i;
    let total = 0;
    let matchedRel = false;
    let m;
    while ((m = s.match(relRe))) {
        total += parseInt(m[1], 10) * unitToMs(m[2]);
        s = s.slice(m[0].length);
        matchedRel = true;
    }
    if (matchedRel) return { dueMs: nowMs + total, rest: s.trim() };

    // absolute / clock
    const localNow = new Date(nowMs + TZ_OFFSET_MS);
    let y = localNow.getUTCFullYear();
    let mo = localNow.getUTCMonth();
    let d = localNow.getUTCDate();
    let explicitDay = false;
    let parsedAnything = false;

    if ((m = s.match(/^(today|tomorrow|tmrw|tmr)\b\s*/i))) {
        if (/^t(omorrow|mrw|mr)/i.test(m[1])) {
            const t = new Date(Date.UTC(y, mo, d + 1));
            y = t.getUTCFullYear(); mo = t.getUTCMonth(); d = t.getUTCDate();
        }
        explicitDay = true; parsedAnything = true;
        s = s.slice(m[0].length);
    } else if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\s*/))) {
        y = +m[1]; mo = +m[2] - 1; d = +m[3];
        explicitDay = true; parsedAnything = true;
        s = s.slice(m[0].length);
    } else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s+/))) {
        d = +m[1]; mo = +m[2] - 1;
        if (m[3]) {
            y = +m[3];
        } else if (Date.UTC(y, mo, d) < Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate())) {
            y += 1;
        }
        explicitDay = true; parsedAnything = true;
        s = s.slice(m[0].length);
    }

    let hour = 8;
    let minute = 0;
    const tm = s.match(/^(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?![a-z0-9])\s*/i);
    if (tm && (tm[2] !== undefined || tm[3])) {
        hour = parseInt(tm[1], 10);
        minute = tm[2] !== undefined ? parseInt(tm[2], 10) : 0;
        const ap = (tm[3] || '').toLowerCase();
        if (ap) {
            if (hour < 1 || hour > 12) return { error: 'Invalid time.' };
            if (ap === 'pm' && hour < 12) hour += 12;
            if (ap === 'am' && hour === 12) hour = 0;
        }
        if (hour > 23 || minute > 59) return { error: 'Invalid time.' };
        s = s.slice(tm[0].length);
        parsedAnything = true;
    } else if (!parsedAnything) {
        return null;
    }

    let dayShift = 0;
    const trailingDay = s.match(/^(tomorrow|tmrw|tmr)\b\s*/i);
    if (!explicitDay && parsedAnything && trailingDay) {
        dayShift = 1;
        explicitDay = true;
        s = s.slice(trailingDay[0].length);
    }

    let dueMs = Date.UTC(y, mo, d + dayShift, hour, minute) - TZ_OFFSET_MS;
    if (dueMs <= nowMs) {
        if (explicitDay) return { error: 'That time has already passed.' };
        dueMs += 86400000; // clock time only -> next occurrence
    }
    return { dueMs, rest: s.trim() };
}

async function getAdminState(sock, chatId, jid) {
    try {
        const meta = await sock.groupMetadata(chatId);
        const me = (meta.participants || []).find((p) =>
            [p.id, p.lid, p.phoneNumber].some((v) => v && numberOf(v) === numberOf(jid)));
        return { meta, isAdmin: !!(me && (me.admin === 'admin' || me.admin === 'superadmin')) };
    } catch (_) {
        return { meta: null, isAdmin: false };
    }
}

function isOwnerJid(jid) {
    try {
        const owner = String(settings.ownerNumber || '').replace(/\D/g, '');
        return !!owner && numberOf(jid) === owner;
    } catch (_) {
        return false;
    }
}

/* ------------------------------- scheduler ------------------------------- */

function startReminderScheduler(sock) {
    if (sock) activeSock = sock;
    if (timer) return;
    timer = setInterval(() => {
        tick().catch((e) => console.error('[REMIND] tick error:', e?.message || e));
    }, TICK_MS);
    if (typeof timer.unref === 'function') timer.unref();
    tick().catch(() => {});
}

async function tick() {
    if (!activeSock) return;
    const now = Date.now();
    const due = reminders.filter((r) => r.dueMs <= now && !r.sending);
    for (const r of due) {
        r.sending = true;
        try {
            await fireReminder(r, now);
            reminders = reminders.filter((x) => x.id !== r.id);
            saveReminders();
        } catch (err) {
            r.sending = false;
            r.attempts = (r.attempts || 0) + 1;
            console.error(`[REMIND] Send failed (${r.id}):`, err?.message || err);
            if (r.attempts >= 5) {
                reminders = reminders.filter((x) => x.id !== r.id);
            } else {
                r.dueMs = Date.now() + 60 * 1000;
            }
            saveReminders();
        }
    }
}

async function fireReminder(r, now) {
    const sock = activeSock;
    const lateMs = now - r.dueMs;
    const lines = [String(r.text).replace(/@(all|everyone)\b|@\d{5,}/gi, '').trim()];
    if (lateMs > 2 * 60 * 1000) lines.push(`(delayed — was due ${formatLocal(r.dueMs)})`);
    // Silent tags: people go in `mentions` only, never written in the text.
    let mentions = [r.targetJid || r.creator];

    if (r.isGroup && r.mentionAll) {
        try {
            const meta = await sock.groupMetadata(r.chatId);
            const ids = (meta.participants || []).map((p) => p.id);
            if (ids.length) mentions = ids;
        } catch (err) {
            // throw so the scheduler retries instead of sending without the tag
            if ((r.attempts || 0) < 3) throw err;
            console.warn('[REMIND] Group metadata failed, sending without full tag:', err?.message || err);
        }
    }

    await sock.sendMessage(r.chatId, {
        text: box('⏰ REMINDER', lines).replace(/\n✩ \n✩ /g, '\n\n✩ '),
        mentions
    });
}

/* -------------------------------- commands -------------------------------- */

async function reactClock(sock, chatId, message) {
    try {
        await sock.sendMessage(chatId, { react: { text: '⏰', key: message.key } });
    } catch (_) {}
}

const USAGE = [
    'Usage: *.remind <when> <message>*',
    'Examples:',
    '• .remind 30m submit assignment',
    '• .remind all 1h class moved to room 4',
    '• .remind 2h30m group meeting',
    '• .remind 15:30 lecture starts',
    '• .remind tomorrow 8am exam day',
    '• .remind 2026-12-20 09:00 project due',
    'In groups everyone is silently tagged. Use *.remind me ...* to tag only yourself.'
];

async function remindCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;
        startReminderScheduler(sock);
        await reactClock(sock, chatId, message);

        const isGroup = String(chatId).endsWith('@g.us');
        const sender = message.key.participant || message.key.remoteJid || chatId;
        let input = (Array.isArray(args) ? args.join(' ') : String(args || '')).trim();

        input = input.replace(/^@?(all|everyone)\b\s*/i, ''); // ".remind all ..." = tag everyone (the default)

        let onlyMe = false;
        if (/^me\b/i.test(input)) {
            onlyMe = true;
            input = input.replace(/^me\b\s*/i, '');
        }

        if (!input) {
            await sock.sendMessage(chatId, { text: box('⏰ REMINDER USAGE', USAGE) }, { quoted: message });
            return;
        }

        if (isGroup && GROUP_REMINDERS_ADMIN_ONLY && !onlyMe) {
            const { isAdmin } = await getAdminState(sock, chatId, sender);
            if (!isAdmin && !message.key.fromMe && !isOwnerJid(sender)) {
                await sock.sendMessage(chatId, { text: '❌ Only group admins can set group reminders. Use *.remind me ...* for a personal one.' }, { quoted: message });
                return;
            }
        }

        const parsed = parseWhen(input);
        if (!parsed) {
            await sock.sendMessage(chatId, { text: box('⚠️ TIME REQUIRED', USAGE) }, { quoted: message });
            return;
        }
        if (parsed.error) {
            await sock.sendMessage(chatId, { text: `❌ ${parsed.error}` }, { quoted: message });
            return;
        }

        const text = parsed.rest
            .replace(/@(all|everyone)\b|@\d{5,}/gi, '')
            .replace(/[ \t]{2,}/g, ' ')
            .slice(0, MAX_TEXT_LEN)
            .trim();
        if (!text) {
            await sock.sendMessage(chatId, { text: box('⚠️ MESSAGE REQUIRED', ['Tell me what to remind about.', 'Example: .remind 30m submit assignment']) }, { quoted: message });
            return;
        }

        const delay = parsed.dueMs - Date.now();
        if (delay < MIN_DELAY_MS) {
            await sock.sendMessage(chatId, { text: '❌ Reminder must be at least 10 seconds from now.' }, { quoted: message });
            return;
        }
        if (delay > MAX_DELAY_MS) {
            await sock.sendMessage(chatId, { text: '❌ Reminders can be set up to 365 days ahead.' }, { quoted: message });
            return;
        }
        if (reminders.filter((r) => r.chatId === chatId).length >= MAX_PER_CHAT) {
            await sock.sendMessage(chatId, { text: `❌ This chat already has ${MAX_PER_CHAT} pending reminders. Use *.unremind <id>* to free a slot.` }, { quoted: message });
            return;
        }

        const reminder = {
            id: newId(),
            chatId,
            isGroup,
            creator: sender,
            text,
            dueMs: parsed.dueMs,
            createdMs: Date.now(),
            mentionAll: isGroup && !onlyMe,
            targetJid: isGroup && onlyMe ? sender : null
        };
        reminders.push(reminder);
        saveReminders();

        const who = !isGroup ? 'You' : onlyMe ? 'You (silent tag)' : 'Everyone (silent tag)';
        await sock.sendMessage(
            chatId,
            {
                text: box('⏰ REMINDER SET', [
                    `ID     : ${reminder.id}`,
                    `When   : ${formatLocal(reminder.dueMs)}`,
                    `In     : ${formatDuration(delay)}`,
                    `Notify : ${who}`,
                    `Note   : ${text}`,
                    '',
                    'Cancel with *.unremind ' + reminder.id + '*'
                ]).replace(/\n✩ \n/g, '\n\n')
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[REMIND] Error:', err?.message || err);
        try {
            await sock.sendMessage(chatId, { text: '❌ Failed to set the reminder.' }, { quoted: message });
        } catch (_) {}
    }
}

async function remindersListCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;
        startReminderScheduler(sock);
        await reactClock(sock, chatId, message);

        const list = reminders
            .filter((r) => r.chatId === chatId)
            .sort((a, b) => a.dueMs - b.dueMs);

        if (!list.length) {
            await sock.sendMessage(chatId, { text: box('⏰ PENDING REMINDERS', ['No pending reminders in this chat.', 'Set one with *.remind <when> <message>*']) }, { quoted: message });
            return;
        }

        const now = Date.now();
        const lines = list.map((r) => {
            const t = r.text.length > 60 ? `${r.text.slice(0, 57)}...` : r.text;
            return `[${r.id}] ${formatLocal(r.dueMs)} — in ${formatDuration(r.dueMs - now)}\n   ↳ ${t}`;
        });
        await sock.sendMessage(chatId, { text: box(`⏰ PENDING REMINDERS (${list.length})`, lines) }, { quoted: message });
    } catch (err) {
        console.error('[REMIND] List error:', err?.message || err);
        try {
            await sock.sendMessage(chatId, { text: '❌ Failed to list reminders.' }, { quoted: message });
        } catch (_) {}
    }
}

async function unremindCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;
        await reactClock(sock, chatId, message);

        const target = (Array.isArray(args) ? args.join(' ') : String(args || '')).trim().toLowerCase();
        if (!target) {
            await sock.sendMessage(chatId, { text: 'Usage: *.unremind <id|all>*  (see ids with *.reminders*)' }, { quoted: message });
            return;
        }

        const isGroup = String(chatId).endsWith('@g.us');
        const sender = message.key.participant || message.key.remoteJid || chatId;
        let privileged = !isGroup || !!message.key.fromMe || isOwnerJid(sender);
        if (!privileged) privileged = (await getAdminState(sock, chatId, sender)).isAdmin;

        const mine = (r) => numberOf(r.creator) === numberOf(sender);
        const inChat = reminders.filter((r) => r.chatId === chatId);
        const removable = (r) => privileged || mine(r);

        let toRemove;
        if (target === 'all') {
            toRemove = inChat.filter(removable);
        } else {
            toRemove = inChat.filter((r) => r.id === target && removable(r));
            if (!toRemove.length && inChat.some((r) => r.id === target)) {
                await sock.sendMessage(chatId, { text: '❌ Only the person who set it (or a group admin) can cancel that reminder.' }, { quoted: message });
                return;
            }
        }

        if (!toRemove.length) {
            await sock.sendMessage(chatId, { text: '❌ No matching reminder found.' }, { quoted: message });
            return;
        }

        const ids = new Set(toRemove.map((r) => r.id));
        reminders = reminders.filter((r) => !ids.has(r.id));
        saveReminders();
        await sock.sendMessage(chatId, { text: `✅ Cancelled ${ids.size} reminder${ids.size > 1 ? 's' : ''}.` }, { quoted: message });
    } catch (err) {
        console.error('[REMIND] Unremind error:', err?.message || err);
        try {
            await sock.sendMessage(chatId, { text: '❌ Failed to cancel the reminder.' }, { quoted: message });
        } catch (_) {}
    }
}

module.exports = {
    remindCommand,
    remindersListCommand,
    unremindCommand,
    startReminderScheduler,
    parseWhen // exported for testing
};
