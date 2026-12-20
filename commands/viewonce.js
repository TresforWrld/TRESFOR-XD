/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/viewonce.js
 * Description : Caches view-once images, videos, and voice notes/audio as they
 *               arrive and unlocks/resends them when triggered with .vv.
 * ============================================================================ */
const fs = require('fs');
const path = require('path');
const { unwrapViewOnce, logNoKey, NO_KEY_TEXT, getViewOnceMedia } = require('../lib/viewOnce');

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'antivv.json');
const POWERED_LINE = 'Powered by ANICADE Tech';

function loadAntiVVState() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            const data = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
            return !!data.enabled;
        }
    } catch (e) {
        console.error('[antivv] Failed to read config:', e.message);
    }
    return false;
}

function saveAntiVVState(enabled) {
    try {
        fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
        fs.writeFileSync(CONFIG_PATH, JSON.stringify({ enabled: !!enabled }, null, 2));
    } catch (e) {
        console.error('[antivv] Failed to save config:', e.message);
    }
}

let antiVVEnabled = loadAntiVVState();

function normalizeJid(jid) {
    return String(jid || '').replace(/:\d+@/, '@');
}

function getOwnerJid(sock) {
    const raw = sock?.user?.id || '';
    if (!raw) return null;
    const number = raw.split(':')[0].split('@')[0];
    return `${number}@s.whatsapp.net`;
}

function dmJid(message, senderId) {
    let jid = senderId || message.key?.participant || message.key?.remoteJid || '';
    if (String(jid).endsWith('@g.us')) {
        jid = message.key?.participant || '';
    }
    return normalizeJid(jid);
}

function getQuotedContext(message) {
    const m = message.message;
    return m?.extendedTextMessage?.contextInfo
        || m?.imageMessage?.contextInfo
        || m?.videoMessage?.contextInfo
        || m?.buttonsResponseMessage?.contextInfo
        || m?.listResponseMessage?.contextInfo;
}

function isViewOnce(q) {
    return !!(q?.viewOnceMessageV2 || q?.viewOnceMessageV2Extension || q?.viewOnceMessage || q?.viewOnce
        || q?.imageMessage?.viewOnce || q?.videoMessage?.viewOnce || q?.audioMessage?.viewOnce);
}

function appendPoweredBy(caption = '') {
    const clean = String(caption || '').trim();
    if (/powered by anicade tech/i.test(clean)) return clean;
    return clean ? `${clean}\n\n${POWERED_LINE}` : POWERED_LINE;
}

function toPayload({ buffer, mtype, caption }) {
    const poweredCaption = appendPoweredBy(caption);
    if (/video/.test(mtype)) return { video: buffer, caption: poweredCaption, mimetype: 'video/mp4' };
    if (/image/.test(mtype)) return { image: buffer, caption: poweredCaption, mimetype: 'image/jpeg' };
    return { audio: buffer, ptt: true, mimetype: 'audio/ogg; codecs=opus' };
}

/** Shared by .vv and .vv2: the quoted view-once's media, or sends the error and returns null */
async function resolveViewOnce(sock, chatId, message, cmd) {
    const fail = (text) => sock.sendMessage(chatId, { text }, { quoted: message }).then(() => null);
    const ctx = getQuotedContext(message);
    if (!ctx?.quotedMessage || !ctx?.stanzaId) {
        return fail(cmd === 'vv2'
            ? '🗑️ Reply to a *view-once* message.\nIt will be sent to your DM.'
            : '🗑️ Reply to a *view-once* message to reveal it.');
    }
    if (!isViewOnce(ctx.quotedMessage)) return fail('❌ This is not a view-once message!');

    const { actualMsg, mtype } = unwrapViewOnce(ctx.quotedMessage);
    const got = await getViewOnceMedia(ctx, actualMsg, mtype);
    if (!got && !mtype) return fail('❌ Unsupported view-once message type.');
    if (!got) {
        logNoKey(cmd, message, ctx, actualMsg[mtype]);
        return fail(NO_KEY_TEXT.replace('.vv', '.' + cmd));
    }
    return got;
}

async function viewonceCommand(sock, chatId, message) {
    try {
        const got = await resolveViewOnce(sock, chatId, message, 'vv');
        if (got) {
            const payload = toPayload(got);
            await sock.sendMessage(chatId, payload, { quoted: message });
            if (/audio/.test(got.mtype)) {
                await sock.sendMessage(chatId, { text: POWERED_LINE }, { quoted: message });
            }
        }
    } catch (error) {
        console.error('[vv]', error?.message || error);
        await sock.sendMessage(chatId, { text: '❌ Error processing view-once message: ' + (error.message || 'Unknown error') }, { quoted: message });
    }
}

async function vv2Command(sock, chatId, message, senderId) {
    const fail = (text) => sock.sendMessage(chatId, { text }, { quoted: message });

    try {
        const dest = dmJid(message, senderId);
        if (!dest || dest.endsWith('@g.us') || dest.endsWith('@broadcast')) {
            return fail('❌ Could not find your DM.');
        }

        const got = await resolveViewOnce(sock, chatId, message, 'vv2');
        if (!got) return;

        await sock.sendMessage(dest, toPayload(got));
        if (/audio/.test(got.mtype)) {
            await sock.sendMessage(dest, { text: POWERED_LINE });
        }

        if (normalizeJid(dest) !== normalizeJid(chatId)) {
            await sock.sendMessage(chatId, { text: `✅ Sent to your DM.\n${POWERED_LINE}` }, { quoted: message });
        }
    } catch (error) {
        console.error('[vv2]', error?.message || error);
        await fail('❌ Error processing view-once message: ' + (error.message || 'Unknown error'));
    }
}

/** Toggle command: .antivv on | off  (or .antiviewonce on | off) */
async function antiViewOnceCommand(sock, chatId, message, args = []) {
    try {
        const arg = (Array.isArray(args) ? args[0] : String(args || '')).toLowerCase().trim();

        if (arg === 'on' || arg === 'enable') {
            antiVVEnabled = true;
            saveAntiVVState(true);
            return await sock.sendMessage(chatId, {
                text: `✅ *Anti-ViewOnce* is now *ON*.\nIncoming view-once media will be automatically sent to your DM.\n${POWERED_LINE}`
            }, { quoted: message });
        }

        if (arg === 'off' || arg === 'disable') {
            antiVVEnabled = false;
            saveAntiVVState(false);
            return await sock.sendMessage(chatId, {
                text: `🛑 *Anti-ViewOnce* is now *OFF*.\n${POWERED_LINE}`
            }, { quoted: message });
        }

        return await sock.sendMessage(chatId, {
            text: `⚙️ *Anti-ViewOnce Status:* ${antiVVEnabled ? 'ON ✅' : 'OFF ❌'}\n\nUsage:\n• *.antivv on* — Enable auto-send to DM\n• *.antivv off* — Disable auto-send to DM\n\n${POWERED_LINE}`
        }, { quoted: message });
    } catch (error) {
        console.error('[antivv]', error?.message || error);
        await sock.sendMessage(chatId, { text: '❌ Error toggling anti-viewonce: ' + (error.message || 'Unknown error') }, { quoted: message });
    }
}

/**
 * Auto-interceptor: call this in main.js inside handleMessagesInner
 * Automatically unlocks incoming view-once messages and sends them to the user's own DM.
 */
async function handleAntiViewOnce(sock, message) {
    try {
        if (!antiVVEnabled) return;
        if (!message?.message || message.key?.fromMe) return;

        const m = message.message;
        if (!isViewOnce(m)) return;

        const ownerJid = getOwnerJid(sock);
        if (!ownerJid) return;

        const { actualMsg, mtype } = unwrapViewOnce(m);
        if (!actualMsg || !mtype) return;

        const fakeCtx = {
            stanzaId: message.key.id,
            participant: message.key.participant || message.key.remoteJid,
            quotedMessage: m
        };

        const got = await getViewOnceMedia(fakeCtx, actualMsg, mtype);
        if (!got) {
            logNoKey('antivv', message, fakeCtx, actualMsg[mtype]);
            return;
        }

        const fromChat = message.key.remoteJid || '';
        const sender = message.key.participant || fromChat;
        const senderNum = sender.split('@')[0];
        const infoLine = fromChat.endsWith('@g.us')
            ? `🔓 *Anti-ViewOnce* from @${senderNum} in group`
            : `🔓 *Anti-ViewOnce* from @${senderNum}`;

        const payload = toPayload({
            ...got,
            caption: got.caption ? `${infoLine}\n\n${got.caption}` : infoLine
        });

        await sock.sendMessage(ownerJid, {
            ...payload,
            mentions: [sender]
        });

        if (/audio/.test(got.mtype)) {
            await sock.sendMessage(ownerJid, {
                text: `${infoLine}\n${POWERED_LINE}`,
                mentions: [sender]
            });
        }
    } catch (error) {
        console.error('[antivv:auto]', error?.message || error);
    }
}

module.exports = viewonceCommand;
module.exports.vv2Command = vv2Command;
module.exports.resolveViewOnce = resolveViewOnce;
module.exports.toPayload = toPayload;
module.exports.antiViewOnceCommand = antiViewOnceCommand;
module.exports.handleAntiViewOnce = handleAntiViewOnce;
