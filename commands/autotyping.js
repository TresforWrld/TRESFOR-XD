/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/autotyping.js
 * Description : Manages per-bot autotyping toggle state and displays fake
 *               typing presence indicators for messages and commands in
 *               TRESFOR-XD banner style.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

const configPath = path.join(__dirname, '..', 'data', 'autotyping.json');

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatAutotypingBanner(lines, headerTag = '⌨️ 𝐀𝐔𝐓𝐎𝐓𝐘𝐏𝐈𝐍𝐆') {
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

// --- Initialize or Read Autotyping Config ---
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
        console.error('[AUTOTYPING] Config init/read error:', error?.message || error);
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

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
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
    const parts = rawText.split(/\s+/).filter(Boolean);
    return parts.slice(1);
}

// --- Toggle Autotyping Command Handler ---
async function autotypingCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const senderId = message.key.participant || message.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

        if (!message.key.fromMe && !isOwner) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAutotypingBanner([
                        '🚫 𝐎𝐰𝐧𝐞𝐫 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐢𝐬 𝐨𝐧𝐥𝐲 𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞 𝐟𝐨𝐫 𝐭𝐡𝐞 𝐨𝐰𝐧𝐞𝐫!'
                    ], '⚠️ 𝐀𝐔𝐓𝐎𝐓𝐘𝐏𝐈𝐍𝐆 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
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
                        text: formatAutotypingBanner([
                            '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐎𝐩𝐭𝐢𝐨𝐧',
                            '𝐔𝐬𝐞 : *.𝐚𝐮𝐭𝐨𝐭𝐲𝐩𝐢𝐧𝐠 𝐨𝐧/𝐨𝐟𝐟*'
                        ], '⚠️ 𝐀𝐔𝐓𝐎𝐓𝐘𝐏𝐈𝐍𝐆 𝐔𝐒𝐀𝐆𝐄')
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
                text: formatAutotypingBanner([
                    `✅ 𝐀𝐮𝐭𝐨-𝐭𝐲𝐩𝐢𝐧𝐠 𝐡𝐚𝐬 𝐛𝐞𝐞𝐧 *${config.enabled ? '𝐞𝐧𝐚𝐛𝐥𝐞𝐝' : '𝐝𝐢𝐬𝐚𝐛𝐥𝐞𝐝'}*!`,
                    `𝐁𝐲 : ${getBrandTitle()}`
                ], '⌨️ 𝐀𝐔𝐓𝐎𝐓𝐘𝐏𝐈𝐍𝐆')
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[AUTOTYPING] Error in autotyping command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAutotypingBanner([
                        '❌ 𝐂𝐨𝐦𝐦𝐚𝐧𝐝 𝐄𝐫𝐫𝐨𝐫',
                        '𝐄𝐫𝐫𝐨𝐫 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐜𝐨𝐦𝐦𝐚𝐧𝐝!'
                    ], '⚠️ 𝐀𝐔𝐓𝐎𝐓𝐘𝐏𝐈𝐍𝐆 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (_) {}
    }
}

// --- Check Autotyping State ---
function isAutotypingEnabled() {
    try {
        const config = initConfig();
        return Boolean(config?.enabled);
    } catch (error) {
        console.error('[AUTOTYPING] Error checking status:', error?.message || error);
        return false;
    }
}

// --- Fake Typing For Regular Messages ---
async function handleAutotypingForMessage(sock, chatId, userMessage = '') {
    if (!isAutotypingEnabled()) return false;
    if (!sock || !chatId) return false;

    try {
        if (typeof sock.presenceSubscribe === 'function') {
            await sock.presenceSubscribe(chatId);
        }

        if (typeof sock.sendPresenceUpdate === 'function') {
            await sock.sendPresenceUpdate('available', chatId);
            await sleep(500);

            await sock.sendPresenceUpdate('composing', chatId);
            const msgLen = typeof userMessage === 'string' ? userMessage.length : 20;
            const typingDelay = Math.max(3000, Math.min(8000, msgLen * 150));
            await sleep(typingDelay);

            await sock.sendPresenceUpdate('composing', chatId);
            await sleep(1500);

            await sock.sendPresenceUpdate('paused', chatId);
        }

        return true;
    } catch (error) {
        console.error('[AUTOTYPING] Error sending typing indicator:', error?.message || error);
        return false;
    }
}

// --- Fake Typing For Commands (Before Execution) ---
async function handleAutotypingForCommand(sock, chatId) {
    if (!isAutotypingEnabled()) return false;
    if (!sock || !chatId) return false;

    try {
        if (typeof sock.presenceSubscribe === 'function') {
            await sock.presenceSubscribe(chatId);
        }

        if (typeof sock.sendPresenceUpdate === 'function') {
            await sock.sendPresenceUpdate('available', chatId);
            await sleep(500);

            await sock.sendPresenceUpdate('composing', chatId);
            await sleep(3000);

            await sock.sendPresenceUpdate('composing', chatId);
            await sleep(1500);

            await sock.sendPresenceUpdate('paused', chatId);
        }

        return true;
    } catch (error) {
        console.error('[AUTOTYPING] Error sending command typing indicator:', error?.message || error);
        return false;
    }
}

// --- Brief Typing Status After Command Execution ---
async function showTypingAfterCommand(sock, chatId) {
    if (!isAutotypingEnabled()) return false;
    if (!sock || !chatId) return false;

    try {
        if (typeof sock.presenceSubscribe === 'function') {
            await sock.presenceSubscribe(chatId);
        }

        if (typeof sock.sendPresenceUpdate === 'function') {
            await sock.sendPresenceUpdate('composing', chatId);
            await sleep(1000);
            await sock.sendPresenceUpdate('paused', chatId);
        }

        return true;
    } catch (error) {
        console.error('[AUTOTYPING] Error sending post-command typing indicator:', error?.message || error);
        return false;
    }
}

module.exports = {
    autotypingCommand,
    isAutotypingEnabled,
    handleAutotypingForMessage,
    handleAutotypingForCommand,
    showTypingAfterCommand
};
