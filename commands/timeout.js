/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/timeout.js
 * Description : Group member timeout/untimeout manager with automatic message
 *               removal, active timeout list, and WhatsApp contact card sender.
 * ============================================================================ */

const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

// Key: `${chatId}:${userJid}` -> { chatId, userJid, expiresAt, timer }
const activeTimeouts = new Map();

function getTargetJid(message) {
    const ctx = message?.message?.extendedTextMessage?.contextInfo || {};
    const mentioned = Array.isArray(ctx.mentionedJid) ? ctx.mentionedJid : [];
    return mentioned[0] || ctx.participant || '';
}

function clearTimeoutEntry(key) {
    const entry = activeTimeouts.get(key);
    if (entry?.timer) clearTimeout(entry.timer);
    activeTimeouts.delete(key);
}

async function timeoutCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const prefix = settings?.prefix || '.';

        if (!chatId.endsWith('@g.us')) {
            await sock.sendMessage(chatId, { text: '❌ Timeout commands can only be used in groups.' }, { quoted: message });
            return;
        }

        const targetJid = getTargetJid(message);
        const mins = Number(args.find((a) => /^\d+$/.test(a)) || 10);

        if (!targetJid) {
            await sock.sendMessage(
                chatId,
                { text: `⚠️ Usage: *${prefix}timeout @user [minutes]* (or reply to a user)` },
                { quoted: message }
            );
            return;
        }

        const safeMins = Math.min(Math.max(1, mins), 1440);
        const durationMs = safeMins * 60 * 1000;
        const expiresAt = Date.now() + durationMs;
        const key = `${chatId}:${targetJid}`;

        clearTimeoutEntry(key);

        const timer = setTimeout(async () => {
            activeTimeouts.delete(key);
            try {
                await sock.sendMessage(chatId, {
                    text: `✅ Timeout ended for @${String(targetJid).split('@')[0]} (${formatCatTime()}).`,
                    mentions: [targetJid]
                });
            } catch (_) {}
        }, durationMs);

        activeTimeouts.set(key, { chatId, userJid: targetJid, expiresAt, timer });

        const tag = `@${String(targetJid).split('@')[0]}`;
        const text = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ⏱️ 𝐌𝐄𝐌𝐁𝐄𝐑 𝐓𝐈𝐌𝐄𝐎𝐔𝐓
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐔𝐬𝐞𝐫     : ${tag}
✩ 𝐃𝐮𝐫𝐚𝐭𝐢𝐨𝐧 : ${safeMins} minute(s)
✩ 𝐒𝐭𝐚𝐭𝐮𝐬   : Messages auto-deleted during timeout
✩ 𝐓𝐢𝐦𝐞     : ${formatCatTime()}

✩ Brought to you by ANICADE Tech

🚘 ❄️🌹${brand}🌹❄️
`.trim();

        await sock.sendMessage(chatId, { text, mentions: [targetJid] }, { quoted: message });
    } catch (err) {
        console.error('[TIMEOUT] Error setting timeout:', err?.message || err);
        await sock.sendMessage(chatId, { text: '❌ Failed to set member timeout.' }, { quoted: message });
    }
}

async function untimeoutCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const prefix = settings?.prefix || '.';
        const targetJid = getTargetJid(message);

        if (!targetJid) {
            await sock.sendMessage(chatId, { text: `⚠️ Usage: *${prefix}untimeout @user*` }, { quoted: message });
            return;
        }

        const key = `${chatId}:${targetJid}`;
        if (!activeTimeouts.has(key)) {
            await sock.sendMessage(chatId, { text: `ℹ️ @${String(targetJid).split('@')[0]} is not currently timed out.`, mentions: [targetJid] }, { quoted: message });
            return;
        }

        clearTimeoutEntry(key);
        await sock.sendMessage(
            chatId,
            { text: `✅ Removed timeout for @${String(targetJid).split('@')[0]}.`, mentions: [targetJid] },
            { quoted: message }
        );
    } catch (err) {
        console.error('[TIMEOUT] Error removing timeout:', err?.message || err);
    }
}

async function listTimeoutsCommand(sock, chatId, message) {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const now = Date.now();
    const list = [];

    for (const [key, entry] of activeTimeouts.entries()) {
        if (entry.chatId !== chatId) continue;
        if (entry.expiresAt <= now) {
            clearTimeoutEntry(key);
            continue;
        }
        const leftMins = Math.ceil((entry.expiresAt - now) / 60000);
        list.push(`✩ @${String(entry.userJid).split('@')[0]} — ${leftMins}m left`);
    }

    const text = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 📋 𝐀𝐂𝐓𝐈𝐕𝐄 𝐓𝐈𝐌𝐄𝐎𝐔𝐓𝐒
┗━━━━━━━━━━━━━❥❥❥

${list.length ? list.join('\n') : '✩ No active timeouts in this group.'}
✩ 𝐓𝐢𝐦𝐞 : ${formatCatTime()}

✩ Brought to you by ANICADE Tech

🚘 ❄️🌹${brand}🌹❄️
`.trim();

    const mentions = list.map((l) => l.match(/@(\d+)/)?.[1]).filter(Boolean).map((d) => `${d}@s.whatsapp.net`);
    await sock.sendMessage(chatId, { text, mentions }, { quoted: message });
}

async function sendContactCardCommand(sock, chatId, message) {
    const targetJid = getTargetJid(message) || message?.key?.participant || message?.key?.remoteJid || '';
    const digits = String(targetJid).split('@')[0].replace(/\D+/g, '');
    if (!digits) {
        await sock.sendMessage(chatId, { text: '❌ Could not find a valid phone number for that user.' }, { quoted: message });
        return;
    }

    const displayName = `WA User +${digits}`;
    const vcard = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${displayName}`,
        `TEL;type=CELL;type=VOICE;waid=${digits}:+${digits}`,
        'END:VCARD'
    ].join('\n');

    await sock.sendMessage(
        chatId,
        {
            contacts: {
                displayName,
                contacts: [{ vcard }]
            }
        },
        { quoted: message }
    );
}

async function handleTimedOutMessage(sock, chatId, senderJid, message) {
    if (!chatId?.endsWith('@g.us') || !senderJid || message?.key?.fromMe) return false;
    const key = `${chatId}:${senderJid}`;
    const entry = activeTimeouts.get(key);
    if (!entry) return false;

    if (Date.now() >= entry.expiresAt) {
        clearTimeoutEntry(key);
        return false;
    }

    try {
        await sock.sendMessage(chatId, { delete: message.key });
    } catch (_) {}
    return true;
}

module.exports = {
    timeoutCommand,
    untimeoutCommand,
    listTimeoutsCommand,
    sendContactCardCommand,
    handleTimedOutMessage
};
