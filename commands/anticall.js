/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/anticall.js
 * Description : Manages anticall toggle state for the owner/sudo, handles
 *               incoming call rejection/blocking, and formats banners in
 *               TRESFOR-XD style.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

const ANTICALL_PATH = path.join(__dirname, '../data/anticall.json');

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatAnticallBanner(lines, headerTag = '📞 𝐀𝐍𝐓𝐈𝐂𝐀𝐋𝐋') {
    const brand = getBrandTitle();
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

// --- Read & Write Anticall State ---
function readState() {
    try {
        if (!fs.existsSync(ANTICALL_PATH)) {
            return { enabled: false };
        }
        const raw = fs.readFileSync(ANTICALL_PATH, 'utf8');
        const data = JSON.parse(raw || '{}');
        return { enabled: Boolean(data?.enabled), message: typeof data?.message === 'string' ? data.message : '' };
    } catch (error) {
        console.error('[ANTICALL] Error reading state:', error?.message || error);
        return { enabled: false };
    }
}

function writeState(enabled) {
    try {
        const dirPath = path.dirname(ANTICALL_PATH);
        if (!fs.existsSync(dirPath)) {
            fs.mkdirSync(dirPath, { recursive: true });
        }
        const prev = readState();
        fs.writeFileSync(
            ANTICALL_PATH,
            JSON.stringify({ enabled: Boolean(enabled), ...(prev.message ? { message: prev.message } : {}) }, null, 2),
            'utf8'
        );
        return true;
    } catch (error) {
        console.error('[ANTICALL] Error writing state:', error?.message || error);
        return false;
    }
}

function resolveSubcommand(message, args) {
    if (Array.isArray(args)) {
        return args.join(' ').trim().toLowerCase();
    }
    if (typeof args === 'string' && args.trim()) {
        return args.trim().toLowerCase();
    }

    const m = message?.message || {};
    const rawText = (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();

    if (!rawText) return '';
    return rawText.replace(/^[.!#/\\]?anticall\b/i, '').trim().toLowerCase();
}

// --- Anticall Command Handler ---
async function anticallCommand(sock, chatId, message, args) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const senderId = message.key.participant || message.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

        if (!message.key.fromMe && !isOwner) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAnticallBanner([
                        '🚫 𝐎𝐰𝐧𝐞𝐫 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐢𝐬 𝐨𝐧𝐥𝐲 𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞 𝐟𝐨𝐫 𝐭𝐡𝐞 𝐨𝐰𝐧𝐞𝐫!'
                    ], '⚠️ 𝐀𝐍𝐓𝐈𝐂𝐀𝐋𝐋 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                },
                { quoted: message }
            );
            return;
        }

        const prefix = settings?.prefix || '.';
        const state = readState();
        const sub = resolveSubcommand(message, args);

        if (!sub || (sub !== 'on' && sub !== 'off' && sub !== 'status')) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAnticallBanner([
                        '𝐀𝐍𝐓𝐈𝐂𝐀𝐋𝐋 𝐒𝐄𝐓𝐔𝐏',
                        '',
                        `• *${prefix}anticall on* — 𝐄𝐧𝐚𝐛𝐥𝐞 𝐚𝐮𝐭𝐨-𝐛𝐥𝐨𝐜𝐤 𝐨𝐧 𝐢𝐧𝐜𝐨𝐦𝐢𝐧𝐠 𝐜𝐚𝐥𝐥𝐬`,
                        `• *${prefix}anticall off* — 𝐃𝐢𝐬𝐚𝐛𝐥𝐞 𝐚𝐧𝐭𝐢𝐜𝐚𝐥𝐥`,
                        `• *${prefix}anticall status* — 𝐒𝐡𝐨𝐰 𝐜𝐮𝐫𝐫𝐞𝐧𝐭 𝐬𝐭𝐚𝐭𝐮𝐬`,
                        '',
                        `𝐁𝐲 : ${getBrandTitle()}`
                    ], '📞 𝐀𝐍𝐓𝐈𝐂𝐀𝐋𝐋 𝐒𝐄𝐓𝐔𝐏')
                },
                { quoted: message }
            );
            return;
        }

        if (sub === 'status') {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAnticallBanner([
                        `𝐀𝐧𝐭𝐢𝐜𝐚𝐥𝐥 𝐢𝐬 𝐜𝐮𝐫𝐫𝐞𝐧𝐭𝐥𝐲 *${state.enabled ? '𝐎𝐍' : '𝐎𝐅𝐅'}*.`
                    ], '📞 𝐀𝐍𝐓𝐈𝐂𝐀𝐋𝐋 𝐒𝐓𝐀𝐓𝐔𝐒')
                },
                { quoted: message }
            );
            return;
        }

        const enable = sub === 'on';
        const saved = writeState(enable);

        await sock.sendMessage(
            chatId,
            {
                text: formatAnticallBanner([
                    saved
                        ? `𝐀𝐧𝐭𝐢𝐜𝐚𝐥𝐥 𝐢𝐬 𝐧𝐨𝐰 *${enable ? '𝐄𝐍𝐀𝐁𝐋𝐄𝐃' : '𝐃𝐈𝐒𝐀𝐁𝐋𝐄𝐃'}*.`
                        : '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐬𝐚𝐯𝐞 𝐚𝐧𝐭𝐢𝐜𝐚𝐥𝐥 𝐬𝐭𝐚𝐭𝐞.'
                ], '📞 𝐀𝐍𝐓𝐈𝐂𝐀𝐋𝐋')
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[ANTICALL] Error in anticall command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAnticallBanner([
                        '❌ 𝐀𝐧𝐭𝐢𝐜𝐚𝐥𝐥 𝐄𝐫𝐫𝐨𝐫',
                        '𝐄𝐫𝐫𝐨𝐫 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐚𝐧𝐭𝐢𝐜𝐚𝐥𝐥 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                    ], '⚠️ 𝐀𝐍𝐓𝐈𝐂𝐀𝐋𝐋 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (_) {}
    }
}

// --- Incoming Call Rejection & Auto-Block Handler ---
async function handleIncomingCall(sock, calls) {
    try {
        const state = readState();
        if (!state.enabled || !sock || !Array.isArray(calls)) return;

        for (const call of calls) {
            if (!call || call.status !== 'offer') continue;

            const callerJid = call.from || call.chatId || '';
            const callId = call.id || '';

            if (callId && callerJid && typeof sock.rejectCall === 'function') {
                try {
                    await sock.rejectCall(callId, callerJid);
                } catch (_) {}
            }

            if (callerJid) {
                try {
                    await sock.sendMessage(callerJid, {
                        text: formatAnticallBanner([
                            '🚫 𝐂𝐚𝐥𝐥𝐬 𝐀𝐫𝐞 𝐍𝐨𝐭 𝐀𝐥𝐥𝐨𝐰𝐞𝐝',
                            '𝐘𝐨𝐮𝐫 𝐜𝐚𝐥𝐥 𝐰𝐚𝐬 𝐚𝐮𝐭𝐨𝐦𝐚𝐭𝐢𝐜𝐚𝐥𝐥𝐲 𝐫𝐞𝐣𝐞𝐜𝐭𝐞𝐝 𝐚𝐧𝐝 𝐲𝐨𝐮 𝐡𝐚𝐯𝐞 𝐛𝐞𝐞𝐧 𝐛𝐥𝐨𝐜𝐤𝐞𝐝.'
                        ], '📞 𝐀𝐍𝐓𝐈𝐂𝐀𝐋𝐋 𝐁𝐋𝐎𝐂𝐊')
                    });
                } catch (_) {}

                if (typeof sock.updateBlockStatus === 'function') {
                    try {
                        await sock.updateBlockStatus(callerJid, 'block');
                    } catch (_) {}
                }
            }
        }
    } catch (error) {
        console.error('[ANTICALL] Error handling incoming call:', error?.message || error);
    }
}

module.exports = {
    anticallCommand,
    readState,
    handleIncomingCall
};
