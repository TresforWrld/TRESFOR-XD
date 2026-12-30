/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/autostatus.js
 * Description : Manages auto status viewing and auto status reactions for the
 *               owner/sudo, processes status@broadcast updates, and formats
 *               command output in TRESFOR-XD banner style.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

const STATUS_REACTION_EMOJIS = ['❤️', '🔥', '👏', '😮', '😂', '🙏', '💯', '✨', '🎉', '💚', '😍', '👍'];
let statusReactionCursor = Math.floor(Math.random() * STATUS_REACTION_EMOJIS.length);
function pickStatusReactionEmoji(seed = '') {
    let hash = 0;
    const str = String(seed || '');
    for (let i = 0; i < str.length; i++) hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
    statusReactionCursor = (statusReactionCursor + 1) % STATUS_REACTION_EMOJIS.length;
    return STATUS_REACTION_EMOJIS[(Math.abs(hash) + statusReactionCursor) % STATUS_REACTION_EMOJIS.length];
}

const configPath = path.join(__dirname, '../data/autoStatus.json');

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatAutoStatusBanner(lines, headerTag = '📱 𝐀𝐔𝐓𝐎 𝐒𝐓𝐀𝐓𝐔𝐒') {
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

// --- Load & Save Auto Status Config ---
function loadAutoStatusConfig() {
    try {
        const dirPath = path.dirname(configPath);
        if (!fs.existsSync(dirPath)) {
            fs.mkdirSync(dirPath, { recursive: true });
        }

        if (!fs.existsSync(configPath)) {
            const initial = { enabled: false, reactOn: false };
            fs.writeFileSync(configPath, JSON.stringify(initial, null, 2), 'utf8');
            return initial;
        }

        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        return {
            enabled: Boolean(parsed?.enabled),
            reactOn: Boolean(parsed?.reactOn)
        };
    } catch (error) {
        console.error('[AUTOSTATUS] Config load error:', error?.message || error);
        return { enabled: false, reactOn: false };
    }
}

function saveAutoStatusConfig(config) {
    const dirPath = path.dirname(configPath);
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
    const clean = {
        enabled: Boolean(config?.enabled),
        reactOn: Boolean(config?.reactOn)
    };
    fs.writeFileSync(configPath, JSON.stringify(clean, null, 2), 'utf8');
    return clean;
}

function resolveArgs(msg, args) {
    if (Array.isArray(args) && args.length > 0) {
        return args.map((a) => String(a || '').trim()).filter(Boolean);
    }
    const m = msg?.message || {};
    const rawText = (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
    if (!rawText) return [];
    return rawText.split(/\s+/).filter(Boolean).slice(1);
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- Auto Status Command Handler ---
async function autoStatusCommand(sock, chatId, msg, args) {
    try {
        if (!sock || !chatId || !msg?.key) return;

        const senderId = msg.key.participant || msg.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

        if (!msg.key.fromMe && !isOwner) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAutoStatusBanner([
                        '🚫 𝐎𝐰𝐧𝐞𝐫 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐛𝐲 𝐭𝐡𝐞 𝐨𝐰𝐧𝐞𝐫!'
                    ], '⚠️ 𝐀𝐔𝐓𝐎 𝐒𝐓𝐀𝐓𝐔𝐒 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                },
                { quoted: msg }
            );
            return;
        }

        let config = loadAutoStatusConfig();
        const cmdArgs = resolveArgs(msg, args);

        if (cmdArgs.length === 0) {
            const viewLabel = config.enabled ? '𝐄𝐧𝐚𝐛𝐥𝐞𝐝' : '𝐃𝐢𝐬𝐚𝐛𝐥𝐞𝐝';
            const reactLabel = config.reactOn ? '𝐄𝐧𝐚𝐛𝐥𝐞𝐝' : '𝐃𝐢𝐬𝐚𝐛𝐥𝐞𝐝';
            await sock.sendMessage(
                chatId,
                {
                    text: formatAutoStatusBanner([
                        '𝐀𝐮𝐭𝐨 𝐒𝐭𝐚𝐭𝐮𝐬 𝐒𝐞𝐭𝐭𝐢𝐧𝐠𝐬',
                        `📱 𝐀𝐮𝐭𝐨 𝐒𝐭𝐚𝐭𝐮𝐬 𝐕𝐢𝐞𝐰 : ${viewLabel}`,
                        `💫 𝐒𝐭𝐚𝐭𝐮𝐬 𝐑𝐞𝐚𝐜𝐭𝐢𝐨𝐧𝐬 : ${reactLabel}`,
                        '',
                        '𝐂𝐨𝐦𝐦𝐚𝐧𝐝𝐬 :',
                        '• *.𝐚𝐮𝐭𝐨𝐬𝐭𝐚𝐭𝐮𝐬 𝐨𝐧* — 𝐄𝐧𝐚𝐛𝐥𝐞 𝐚𝐮𝐭𝐨 𝐬𝐭𝐚𝐭𝐮𝐬 𝐯𝐢𝐞𝐰',
                        '• *.𝐚𝐮𝐭𝐨𝐬𝐭𝐚𝐭𝐮𝐬 𝐨𝐟𝐟* — 𝐃𝐢𝐬𝐚𝐛𝐥𝐞 𝐚𝐮𝐭𝐨 𝐬𝐭𝐚𝐭𝐮𝐬 𝐯𝐢𝐞𝐰',
                        '• *.𝐚𝐮𝐭𝐨𝐬𝐭𝐚𝐭𝐮𝐬 𝐫𝐞𝐚𝐜𝐭 𝐨𝐧* — 𝐄𝐧𝐚𝐛𝐥𝐞 𝐬𝐭𝐚𝐭𝐮𝐬 𝐫𝐞𝐚𝐜𝐭𝐢𝐨𝐧𝐬',
                        '• *.𝐚𝐮𝐭𝐨𝐬𝐭𝐚𝐭𝐮𝐬 𝐫𝐞𝐚𝐜𝐭 𝐨𝐟𝐟* — 𝐃𝐢𝐬𝐚𝐛𝐥𝐞 𝐬𝐭𝐚𝐭𝐮𝐬 𝐫𝐞𝐚𝐜𝐭𝐢𝐨𝐧𝐬',
                        '',
                        `𝐁𝐲 : ${getBrandTitle()}`
                    ], '📱 𝐀𝐔𝐓𝐎 𝐒𝐓𝐀𝐓𝐔𝐒')
                },
                { quoted: msg }
            );
            return;
        }

        const command = cmdArgs[0].toLowerCase();

        if (command === 'on') {
            config = saveAutoStatusConfig({ ...config, enabled: true });
            await sock.sendMessage(
                chatId,
                {
                    text: formatAutoStatusBanner([
                        '✅ 𝐀𝐮𝐭𝐨 𝐬𝐭𝐚𝐭𝐮𝐬 𝐯𝐢𝐞𝐰 𝐡𝐚𝐬 𝐛𝐞𝐞𝐧 𝐞𝐧𝐚𝐛𝐥𝐞𝐝!',
                        '𝐁𝐨𝐭 𝐰𝐢𝐥𝐥 𝐧𝐨𝐰 𝐚𝐮𝐭𝐨𝐦𝐚𝐭𝐢𝐜𝐚𝐥𝐥𝐲 𝐯𝐢𝐞𝐰 𝐚𝐥𝐥 𝐜𝐨𝐧𝐭𝐚𝐜𝐭 𝐬𝐭𝐚𝐭𝐮𝐬𝐞𝐬.'
                    ], '📱 𝐀𝐔𝐓𝐎 𝐒𝐓𝐀𝐓𝐔𝐒')
                },
                { quoted: msg }
            );
        } else if (command === 'off') {
            config = saveAutoStatusConfig({ ...config, enabled: false });
            await sock.sendMessage(
                chatId,
                {
                    text: formatAutoStatusBanner([
                        '❌ 𝐀𝐮𝐭𝐨 𝐬𝐭𝐚𝐭𝐮𝐬 𝐯𝐢𝐞𝐰 𝐡𝐚𝐬 𝐛𝐞𝐞𝐧 𝐝𝐢𝐬𝐚𝐛𝐥𝐞𝐝!',
                        '𝐁𝐨𝐭 𝐰𝐢𝐥𝐥 𝐧𝐨 𝐥𝐨𝐧𝐠𝐞𝐫 𝐚𝐮𝐭𝐨𝐦𝐚𝐭𝐢𝐜𝐚𝐥𝐥𝐲 𝐯𝐢𝐞𝐰 𝐬𝐭𝐚𝐭𝐮𝐬𝐞𝐬.'
                    ], '📱 𝐀𝐔𝐓𝐎 𝐒𝐓𝐀𝐓𝐔𝐒')
                },
                { quoted: msg }
            );
        } else if (command === 'react') {
            if (!cmdArgs[1]) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAutoStatusBanner([
                            '❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐬𝐩𝐞𝐜𝐢𝐟𝐲 𝐨𝐧/𝐨𝐟𝐟 𝐟𝐨𝐫 𝐫𝐞𝐚𝐜𝐭𝐢𝐨𝐧𝐬!',
                            '𝐔𝐬𝐞 : *.𝐚𝐮𝐭𝐨𝐬𝐭𝐚𝐭𝐮𝐬 𝐫𝐞𝐚𝐜𝐭 𝐨𝐧/𝐨𝐟𝐟*'
                        ], '⚠️ 𝐀𝐔𝐓𝐎 𝐒𝐓𝐀𝐓𝐔𝐒 𝐔𝐒𝐀𝐆𝐄')
                    },
                    { quoted: msg }
                );
                return;
            }

            const reactCommand = cmdArgs[1].toLowerCase();
            if (reactCommand === 'on') {
                config = saveAutoStatusConfig({ ...config, reactOn: true });
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAutoStatusBanner([
                            '💫 𝐒𝐭𝐚𝐭𝐮𝐬 𝐫𝐞𝐚𝐜𝐭𝐢𝐨𝐧𝐬 𝐡𝐚𝐯𝐞 𝐛𝐞𝐞𝐧 𝐞𝐧𝐚𝐛𝐥𝐞𝐝!',
                            '𝐁𝐨𝐭 𝐰𝐢𝐥𝐥 𝐧𝐨𝐰 𝐫𝐞𝐚𝐜𝐭 𝐭𝐨 𝐬𝐭𝐚𝐭𝐮𝐬 𝐮𝐩𝐝𝐚𝐭𝐞𝐬.'
                        ], '📱 𝐀𝐔𝐓𝐎 𝐒𝐓𝐀𝐓𝐔𝐒')
                    },
                    { quoted: msg }
                );
            } else if (reactCommand === 'off') {
                config = saveAutoStatusConfig({ ...config, reactOn: false });
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAutoStatusBanner([
                            '❌ 𝐒𝐭𝐚𝐭𝐮𝐬 𝐫𝐞𝐚𝐜𝐭𝐢𝐨𝐧𝐬 𝐡𝐚𝐯𝐞 𝐛𝐞𝐞𝐧 𝐝𝐢𝐬𝐚𝐛𝐥𝐞𝐝!',
                            '𝐁𝐨𝐭 𝐰𝐢𝐥𝐥 𝐧𝐨 𝐥𝐨𝐧𝐠𝐞𝐫 𝐫𝐞𝐚𝐜𝐭 𝐭𝐨 𝐬𝐭𝐚𝐭𝐮𝐬 𝐮𝐩𝐝𝐚𝐭𝐞𝐬.'
                        ], '📱 𝐀𝐔𝐓𝐎 𝐒𝐓𝐀𝐓𝐔𝐒')
                    },
                    { quoted: msg }
                );
            } else {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAutoStatusBanner([
                            '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐫𝐞𝐚𝐜𝐭𝐢𝐨𝐧 𝐜𝐨𝐦𝐦𝐚𝐧𝐝!',
                            '𝐔𝐬𝐞 : *.𝐚𝐮𝐭𝐨𝐬𝐭𝐚𝐭𝐮𝐬 𝐫𝐞𝐚𝐜𝐭 𝐨𝐧/𝐨𝐟𝐟*'
                        ], '⚠️ 𝐀𝐔𝐓𝐎 𝐒𝐓𝐀𝐓𝐔𝐒 𝐔𝐒𝐀𝐆𝐄')
                    },
                    { quoted: msg }
                );
            }
        } else {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAutoStatusBanner([
                        '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐜𝐨𝐦𝐦𝐚𝐧𝐝!',
                        '𝐔𝐬𝐞 :',
                        '• *.𝐚𝐮𝐭𝐨𝐬𝐭𝐚𝐭𝐮𝐬 𝐨𝐧/𝐨𝐟𝐟* — 𝐄𝐧𝐚𝐛𝐥𝐞/𝐝𝐢𝐬𝐚𝐛𝐥𝐞 𝐚𝐮𝐭𝐨 𝐬𝐭𝐚𝐭𝐮𝐬 𝐯𝐢𝐞𝐰',
                        '• *.𝐚𝐮𝐭𝐨𝐬𝐭𝐚𝐭𝐮𝐬 𝐫𝐞𝐚𝐜𝐭 𝐨𝐧/𝐨𝐟𝐟* — 𝐄𝐧𝐚𝐛𝐥𝐞/𝐝𝐢𝐬𝐚𝐛𝐥𝐞 𝐬𝐭𝐚𝐭𝐮𝐬 𝐫𝐞𝐚𝐜𝐭𝐢𝐨𝐧𝐬'
                    ], '⚠️ 𝐀𝐔𝐓𝐎 𝐒𝐓𝐀𝐓𝐔𝐒 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: msg }
            );
        }
    } catch (error) {
        console.error('[AUTOSTATUS] Error in autostatus command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAutoStatusBanner([
                        '❌ 𝐀𝐮𝐭𝐨 𝐒𝐭𝐚𝐭𝐮𝐬 𝐄𝐫𝐫𝐨𝐫',
                        error?.message || '𝐄𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝 𝐰𝐡𝐢𝐥𝐞 𝐦𝐚𝐧𝐚𝐠𝐢𝐧𝐠 𝐚𝐮𝐭𝐨 𝐬𝐭𝐚𝐭𝐮𝐬!'
                    ], '⚠️ 𝐀𝐔𝐓𝐎 𝐒𝐓𝐀𝐓𝐔𝐒 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: msg }
            );
        } catch (_) {}
    }
}

function isAutoStatusEnabled() {
    return loadAutoStatusConfig().enabled;
}

function isStatusReactionEnabled() {
    return loadAutoStatusConfig().reactOn;
}

// --- React to Status Broadcast ---
async function reactToStatus(sock, statusKey) {
    try {
        if (!isStatusReactionEnabled() || !sock || !statusKey?.id) return;
        const participant = statusKey.participant || statusKey.remoteJid;
        const emoji = pickStatusReactionEmoji(`${participant}:${statusKey.id}`);
        // Varied emoji reactions, sent the way current Baileys expects
        // for status (sendMessage react), not a fixed green heart relay.
        await sock.sendMessage('status@broadcast', {
            react: {
                text: emoji,
                key: {
                    remoteJid: 'status@broadcast',
                    id: statusKey.id,
                    participant,
                    fromMe: false
                }
            }
        }, { statusJidList: [participant].filter(Boolean) });
    } catch (error) {
        console.error('[AUTOSTATUS] Error reacting to status:', error?.message || error);
    }
}

function extractStatusKey(status) {
    if (!status || typeof status !== 'object') return null;

    if (Array.isArray(status.messages) && status.messages.length > 0) {
        const msg = status.messages[0];
        if (msg?.key?.remoteJid === 'status@broadcast') {
            return msg.key;
        }
    }

    if (status?.key?.remoteJid === 'status@broadcast') {
        return status.key;
    }

    if (status?.reaction?.key?.remoteJid === 'status@broadcast') {
        return status.reaction.key;
    }

    return null;
}

// --- Status Update Handler ---
async function handleStatusUpdate(sock, status) {
    try {
        if (!isAutoStatusEnabled() || !sock) return;

        const statusKey = extractStatusKey(status);
        if (!statusKey) return;

        await sleep(1000);

        if (typeof sock.readMessages === 'function') {
            try {
                await sock.readMessages([statusKey]);
            } catch (err) {
                if (err?.message && err.message.includes('rate-overlimit')) {
                    console.warn('[AUTOSTATUS] Rate limit hit, waiting before retrying...');
                    await sleep(2000);
                    await sock.readMessages([statusKey]);
                } else {
                    throw err;
                }
            }
        }

        await reactToStatus(sock, statusKey);
    } catch (error) {
        console.error('[AUTOSTATUS] Error in auto status view:', error?.message || error);
    }
}

module.exports = {
    autoStatusCommand,
    handleStatusUpdate,
    pickStatusReactionEmoji,
    STATUS_REACTION_EMOJIS
};
