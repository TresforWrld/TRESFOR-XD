/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/pmblocker.js
 * Description : Configures direct-message (PM) blocker state and warning text
 *               for TRESFOR-XD in TRESFOR-XD banner style.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

const DATA_DIR = path.join(process.cwd(), 'data');
const PMBLOCKER_PATH = path.join(DATA_DIR, 'pmblocker.json');
const DEFAULT_PM_MESSAGE =
    '⚠️ Direct messages are blocked!\nYou cannot DM this bot. Please contact the owner in group chats only.';

function formatPmBlockerBanner(lines, headerTag = '🚫 𝐏𝐌 𝐁𝐋𝐎𝐂𝐊𝐄𝐑') {
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function normalizeArgsString(args) {
    if (Array.isArray(args)) return args.join(' ').trim();
    if (typeof args === 'string') return args.trim();
    return '';
}

function readState() {
    try {
        if (!fs.existsSync(PMBLOCKER_PATH)) {
            return { enabled: false, message: DEFAULT_PM_MESSAGE };
        }
        const raw = fs.readFileSync(PMBLOCKER_PATH, 'utf8');
        const data = JSON.parse(raw || '{}');
        const customMsg = typeof data?.message === 'string' && data.message.trim()
            ? data.message
            : DEFAULT_PM_MESSAGE;

        return {
            enabled: Boolean(data?.enabled),
            message: customMsg
        };
    } catch (_) {
        return { enabled: false, message: DEFAULT_PM_MESSAGE };
    }
}

function writeState(enabled, customMessage) {
    try {
        if (!fs.existsSync(DATA_DIR)) {
            fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        const current = readState();
        const payload = {
            enabled: Boolean(enabled),
            message: typeof customMessage === 'string' && customMessage.trim()
                ? customMessage
                : current.message
        };
        fs.writeFileSync(PMBLOCKER_PATH, JSON.stringify(payload, null, 2));
    } catch (err) {
        console.error('[PMBLOCKER] Failed to write state:', err?.message || err);
    }
}

async function pmblockerCommand(sock, chatId, message, args) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Owner / Sudo Check ---
        const senderId = message.key.participant || message.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

        if (!message.key.fromMe && !isOwner) {
            await sock.sendMessage(chatId, {
                text: formatPmBlockerBanner([
                    '🔒 𝐎𝐰𝐧𝐞𝐫 / 𝐒𝐮𝐝𝐨 𝐎𝐧𝐥𝐲',
                    '𝐎𝐧𝐥𝐲 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐨𝐰𝐧𝐞𝐫 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                ], '⚠️ 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃')
            }, { quoted: message });
            return;
        }

        // --- Subcommand Parsing ---
        const argStr = normalizeArgsString(args);
        const parts = argStr ? argStr.split(/\s+/) : [];
        const sub = (parts[0] || '').toLowerCase();
        const rest = parts.slice(1);
        const state = readState();

        if (!sub || !['on', 'off', 'status', 'setmsg'].includes(sub)) {
            await sock.sendMessage(chatId, {
                text: formatPmBlockerBanner([
                    '🚫 𝐏𝐌 𝐁𝐥𝐨𝐜𝐤𝐞𝐫 (𝐎𝐰𝐧𝐞𝐫 𝐎𝐧𝐥𝐲)',
                    '• *.𝐩𝐦𝐛𝐥𝐨𝐜𝐤𝐞𝐫 𝐨𝐧* — 𝐄𝐧𝐚𝐛𝐥𝐞 𝐏𝐌 𝐛𝐥𝐨𝐜𝐤𝐞𝐫',
                    '• *.𝐩𝐦𝐛𝐥𝐨𝐜𝐤𝐞𝐫 𝐨𝐟𝐟* — 𝐃𝐢𝐬𝐚𝐛𝐥𝐞 𝐏𝐌 𝐛𝐥𝐨𝐜𝐤𝐞𝐫',
                    '• *.𝐩𝐦𝐛𝐥𝐨𝐜𝐤𝐞𝐫 𝐬𝐭𝐚𝐭𝐮𝐬* — 𝐕𝐢𝐞𝐰 𝐜𝐮𝐫𝐫𝐞𝐧𝐭 𝐬𝐭𝐚𝐭𝐞',
                    '• *.𝐩𝐦𝐛𝐥𝐨𝐜𝐤𝐞𝐫 𝐬𝐞𝐭𝐦𝐬𝐠 <𝐭𝐞𝐱𝐭>* — 𝐒𝐞𝐭 𝐏𝐌 𝐧𝐨𝐭𝐢𝐜𝐞'
                ], '🚫 𝐏𝐌 𝐁𝐋𝐎𝐂𝐊𝐄𝐑')
            }, { quoted: message });
            return;
        }

        if (sub === 'status') {
            await sock.sendMessage(chatId, {
                text: formatPmBlockerBanner([
                    `𝐒𝐭𝐚𝐭𝐮𝐬  : ${state.enabled ? '𝐎𝐍 (𝐄𝐧𝐚𝐛𝐥𝐞𝐝)' : '𝐎𝐅𝐅 (𝐃𝐢𝐬𝐚𝐛𝐥𝐞𝐝)'}`,
                    `𝐍𝐨𝐭𝐢𝐜𝐞  : ${state.message}`,
                    `𝐁𝐲      : ${botName}`
                ], '📊 𝐏𝐌 𝐁𝐋𝐎𝐂𝐊𝐄𝐑 𝐒𝐓𝐀𝐓𝐔𝐒')
            }, { quoted: message });
            return;
        }

        if (sub === 'setmsg') {
            const newMsg = rest.join(' ').trim();
            if (!newMsg) {
                await sock.sendMessage(chatId, {
                    text: formatPmBlockerBanner([
                        '⚠️ 𝐌𝐞𝐬𝐬𝐚𝐠𝐞 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                        '𝐔𝐬𝐚𝐠𝐞 : *.𝐩𝐦𝐛𝐥𝐨𝐜𝐤𝐞𝐫 𝐬𝐞𝐭𝐦𝐬𝐠 <𝐲𝐨𝐮𝐫 𝐦𝐞𝐬𝐬𝐚𝐠𝐞>*'
                    ], '⚠️ 𝐏𝐌 𝐁𝐋𝐎𝐂𝐊𝐄𝐑 𝐔𝐒𝐀𝐆𝐄')
                }, { quoted: message });
                return;
            }

            writeState(state.enabled, newMsg);
            await sock.sendMessage(chatId, {
                text: formatPmBlockerBanner([
                    '✅ 𝐏𝐌 𝐍𝐨𝐭𝐢𝐜𝐞 𝐔𝐩𝐝𝐚𝐭𝐞𝐝',
                    `𝐍𝐞𝐰 𝐌𝐬𝐠 : ${newMsg}`,
                    `𝐁𝐲      : ${botName}`
                ], '🚫 𝐏𝐌 𝐁𝐋𝐎𝐂𝐊𝐄𝐑')
            }, { quoted: message });
            return;
        }

        const enable = sub === 'on';
        writeState(enable, state.message);

        await sock.sendMessage(chatId, {
            text: formatPmBlockerBanner([
                `𝐏𝐌 𝐁𝐥𝐨𝐜𝐤𝐞𝐫 : ${enable ? '𝐄𝐍𝐀𝐁𝐋𝐄𝐃 ✅' : '𝐃𝐈𝐒𝐀𝐁𝐋𝐄𝐃 ❌'}`,
                `𝐁𝐲         : ${botName}`
            ], '🚫 𝐏𝐌 𝐁𝐋𝐎𝐂𝐊𝐄𝐑')
        }, { quoted: message });
    } catch (error) {
        console.error('[PMBLOCKER] Error in pmblocker command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatPmBlockerBanner([
                    '❌ 𝐂𝐨𝐦𝐦𝐚𝐧𝐝 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐮𝐩𝐝𝐚𝐭𝐞 𝐏𝐌 𝐁𝐥𝐨𝐜𝐤𝐞𝐫 𝐬𝐞𝐭𝐭𝐢𝐧𝐠𝐬.'
                ], '⚠️ 𝐏𝐌 𝐁𝐋𝐎𝐂𝐊𝐄𝐑 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
        } catch (sendErr) {
            console.error('[PMBLOCKER] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { pmblockerCommand, readState };
