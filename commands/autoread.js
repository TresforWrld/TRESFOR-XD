/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/autoread.js
 * Description : Manages per-bot autoread toggle state, detects bot mentions
 *               across JID/LID formats, marks unread messages when enabled,
 *               and formats command output in TRESFOR-XD banner style.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

const configPath = path.join(__dirname, '..', 'data', 'autoread.json');

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatAutoreadBanner(lines, headerTag = '👁️ 𝐀𝐔𝐓𝐎𝐑𝐄𝐀𝐃') {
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

// --- Initialize or Read Autoread Config ---
function initConfig() {
    try {
        const dirPath = path.dirname(configPath);
        if (!fs.existsSync(dirPath)) {
            fs.mkdirSync(dirPath, { recursive: true });
        }

        if (!fs.existsSync(configPath)) {
            const initial = { enabled: false };
            fs.writeFileSync(configPath, JSON.stringify(initial, null, 2), 'utf8');
            return initial;
        }

        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        return {
            enabled: Boolean(parsed?.enabled)
        };
    } catch (error) {
        console.error('[AUTOREAD] Config init/read error:', error?.message || error);
        return { enabled: false };
    }
}

function saveConfig(config) {
    const dirPath = path.dirname(configPath);
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
    fs.writeFileSync(configPath, JSON.stringify({ enabled: Boolean(config?.enabled) }, null, 2), 'utf8');
}

function extractDigits(jid) {
    if (!jid || typeof jid !== 'string') return '';
    const beforeAt = jid.trim().split('@')[0] || '';
    const beforeColon = beforeAt.includes(':') ? beforeAt.split(':')[0] : beforeAt;
    return beforeColon.replace(/\D/g, '');
}

function extractCommandArgs(message) {
    const m = message?.message || {};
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

// --- Toggle Autoread Command Handler ---
async function autoreadCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const senderId = message.key.participant || message.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

        if (!message.key.fromMe && !isOwner) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAutoreadBanner([
                        '🚫 𝐎𝐰𝐧𝐞𝐫 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐢𝐬 𝐨𝐧𝐥𝐲 𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞 𝐟𝐨𝐫 𝐭𝐡𝐞 𝐨𝐰𝐧𝐞𝐫!'
                    ], '⚠️ 𝐀𝐔𝐓𝐎𝐑𝐄𝐀𝐃 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                },
                { quoted: message }
            );
            return;
        }

        const args = extractCommandArgs(message);
        const config = initConfig();

        if (args.length > 0) {
            const action = String(args[0] || '').toLowerCase();
            if (action === 'on' || action === 'enable') {
                config.enabled = true;
            } else if (action === 'off' || action === 'disable') {
                config.enabled = false;
            } else {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAutoreadBanner([
                            '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐎𝐩𝐭𝐢𝐨𝐧',
                            '𝐔𝐬𝐞 : *.𝐚𝐮𝐭𝐨𝐫𝐞𝐚𝐝 𝐨𝐧/𝐨𝐟𝐟*'
                        ], '⚠️ 𝐀𝐔𝐓𝐎𝐑𝐄𝐀𝐃 𝐔𝐒𝐀𝐆𝐄')
                    },
                    { quoted: message }
                );
                return;
            }
        } else {
            config.enabled = !config.enabled;
        }

        saveConfig(config);

        await sock.sendMessage(
            chatId,
            {
                text: formatAutoreadBanner([
                    `✅ 𝐀𝐮𝐭𝐨-𝐫𝐞𝐚𝐝 𝐡𝐚𝐬 𝐛𝐞𝐞𝐧 *${config.enabled ? '𝐞𝐧𝐚𝐛𝐥𝐞𝐝' : '𝐝𝐢𝐬𝐚𝐛𝐥𝐞𝐝'}*!`,
                    `𝐁𝐲 : ${getBrandTitle()}`
                ], '👁️ 𝐀𝐔𝐓𝐎𝐑𝐄𝐀𝐃')
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[AUTOREAD] Error in autoread command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAutoreadBanner([
                        '❌ 𝐂𝐨𝐦𝐦𝐚𝐧𝐝 𝐄𝐫𝐫𝐨𝐫',
                        '𝐄𝐫𝐫𝐨𝐫 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐜𝐨𝐦𝐦𝐚𝐧𝐝!'
                    ], '⚠️ 𝐀𝐔𝐓𝐎𝐑𝐄𝐀𝐃 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (_) {}
    }
}

// --- Check Autoread State ---
function isAutoreadEnabled() {
    try {
        const config = initConfig();
        return Boolean(config?.enabled);
    } catch (error) {
        console.error('[AUTOREAD] Error checking autoread status:', error?.message || error);
        return false;
    }
}

// --- Check Whether Bot Is Mentioned in Message ---
function isBotMentionedInMessage(message, botNumber) {
    if (!message?.message) return false;

    const botDigits = extractDigits(botNumber);
    const messageTypes = [
        'extendedTextMessage', 'imageMessage', 'videoMessage', 'stickerMessage',
        'documentMessage', 'audioMessage', 'contactMessage', 'locationMessage'
    ];

    for (const type of messageTypes) {
        const mentionedJid = message.message[type]?.contextInfo?.mentionedJid;
        if (Array.isArray(mentionedJid)) {
            const matched = mentionedJid.some((jid) => {
                if (typeof jid !== 'string') return false;
                if (botNumber && jid.trim() === String(botNumber).trim()) return true;
                const jidDigits = extractDigits(jid);
                return Boolean(botDigits && jidDigits && botDigits === jidDigits);
            });
            if (matched) return true;
        }
    }

    const textContent = (
        message.message.conversation ||
        message.message.extendedTextMessage?.text ||
        message.message.imageMessage?.caption ||
        message.message.videoMessage?.caption ||
        ''
    ).trim();

    if (textContent) {
        if (botDigits && textContent.includes(`@${botDigits}`)) {
            return true;
        }

        const customName = typeof settings?.botName === 'string' ? settings.botName.toLowerCase() : '';
        const botNames = [
            global.botname?.toLowerCase(),
            customName,
            'bot',
            'tresfor',
            'tresfor-xd'
        ].filter(Boolean);

        const lowerText = textContent.toLowerCase();
        const words = lowerText.split(/\s+/);
        if (botNames.some((name) => words.includes(name) || (name.includes('-') && lowerText.includes(name)))) {
            return true;
        }
    }

    return false;
}

// --- Handle Autoread Presence / Read Receipt ---
async function handleAutoread(sock, message) {
    try {
        if (!isAutoreadEnabled() || !sock || !message?.key) return false;

        const botId = sock?.user?.id || sock?.user?.lid || '';
        const mentioned = isBotMentionedInMessage(message, botId);

        if (mentioned) {
            return false;
        }

        if (typeof sock.readMessages === 'function') {
            const key = {
                remoteJid: message.key.remoteJid,
                id: message.key.id,
                ...(message.key.participant ? { participant: message.key.participant } : {})
            };
            await sock.readMessages([key]);
            return true;
        }

        return false;
    } catch (error) {
        console.error('[AUTOREAD] Error marking message as read:', error?.message || error);
        return false;
    }
}

module.exports = {
    autoreadCommand,
    isAutoreadEnabled,
    isBotMentionedInMessage,
    handleAutoread
};
