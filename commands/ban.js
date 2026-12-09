/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/ban.js
 * Description : Bans a mentioned or replied user in data/banned.json with
 *               group admin / private owner-sudo checks and TRESFOR-XD banner
 *               formatting.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const isAdmin = require('../lib/isAdmin');
const { isSudo } = require('../lib/index');
const settings = require('../settings');

const BANNED_DATA_PATH = path.join(__dirname, '../data/banned.json');

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatBanBanner(lines, headerTag = '🔨 𝐁𝐀𝐍 𝐌𝐀𝐍𝐀𝐆𝐄𝐌𝐄𝐍𝐓') {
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

function normalizeJid(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed.includes('@')) return trimmed;
    const [userPart, domainPart] = trimmed.split('@');
    const cleanUser = userPart.includes(':') ? userPart.split(':')[0] : userPart;
    return `${cleanUser}@${domainPart}`;
}

function extractDigits(jid) {
    const clean = normalizeJid(jid);
    if (!clean) return '';
    return clean.split('@')[0].replace(/\D/g, '');
}

function loadBannedUsers() {
    try {
        if (!fs.existsSync(BANNED_DATA_PATH)) {
            return [];
        }
        const parsed = JSON.parse(fs.readFileSync(BANNED_DATA_PATH, 'utf8'));
        return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string' && item.trim()) : [];
    } catch (error) {
        console.error('[BAN] Failed to load banned.json:', error?.message || error);
        return [];
    }
}

function saveBannedUsers(list) {
    const dirPath = path.dirname(BANNED_DATA_PATH);
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
    fs.writeFileSync(BANNED_DATA_PATH, JSON.stringify(list, null, 2), 'utf8');
}

function resolveTargetUser(message) {
    const m = message?.message || {};
    const ctxInfo =
        m.extendedTextMessage?.contextInfo ||
        m.imageMessage?.contextInfo ||
        m.videoMessage?.contextInfo ||
        {};

    const mentionedList = Array.isArray(ctxInfo.mentionedJid) ? ctxInfo.mentionedJid : [];
    const rawTarget = mentionedList[0] || ctxInfo.participant || '';
    return normalizeJid(rawTarget);
}

// --- Main Ban Command Handler ---
async function banCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const isGroup = String(chatId).endsWith('@g.us');
        const senderId = normalizeJid(message.key.participant || message.key.remoteJid || '');

        if (isGroup) {
            const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);
            if (!isBotAdmin) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatBanBanner([
                            '⚠️ 𝐁𝐨𝐭 𝐀𝐝𝐦𝐢𝐧 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                            '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐚𝐤𝐞 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐭𝐨 𝐮𝐬𝐞 *.𝐛𝐚𝐧*'
                        ], '⚠️ 𝐁𝐀𝐍 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                    },
                    { quoted: message }
                );
                return;
            }
            if (!isSenderAdmin && !message.key.fromMe) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatBanBanner([
                            '🚫 𝐀𝐝𝐦𝐢𝐧 𝐎𝐧𝐥𝐲',
                            '𝐎𝐧𝐥𝐲 𝐠𝐫𝐨𝐮𝐩 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐮𝐬𝐞 *.𝐛𝐚𝐧*'
                        ], '⚠️ 𝐁𝐀𝐍 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                    },
                    { quoted: message }
                );
                return;
            }
        } else {
            const senderIsSudo = await isSudo(senderId);
            if (!message.key.fromMe && !senderIsSudo) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatBanBanner([
                            '🚫 𝐎𝐰𝐧𝐞𝐫 / 𝐒𝐮𝐝𝐨 𝐎𝐧𝐥𝐲',
                            '𝐎𝐧𝐥𝐲 𝐨𝐰𝐧𝐞𝐫/𝐬𝐮𝐝𝐨 𝐜𝐚𝐧 𝐮𝐬𝐞 *.𝐛𝐚𝐧* 𝐢𝐧 𝐩𝐫𝐢𝐯𝐚𝐭𝐞 𝐜𝐡𝐚𝐭'
                        ], '⚠️ 𝐁𝐀𝐍 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                    },
                    { quoted: message }
                );
                return;
            }
        }

        const userToBan = resolveTargetUser(message);
        if (!userToBan) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatBanBanner([
                        '⚠️ 𝐍𝐨 𝐓𝐚𝐫𝐠𝐞𝐭 𝐒𝐞𝐥𝐞𝐜𝐭𝐞𝐝',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐞𝐧𝐭𝐢𝐨𝐧 𝐭𝐡𝐞 𝐮𝐬𝐞𝐫 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐭𝐡𝐞𝐢𝐫 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐭𝐨 𝐛𝐚𝐧!'
                    ], '⚠️ 𝐁𝐀𝐍 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        // Prevent banning the bot itself
        const botJid = normalizeJid(sock?.user?.id || '');
        const botLid = normalizeJid(sock?.user?.lid || '');
        const botDigits = extractDigits(botJid || botLid);
        const targetDigits = extractDigits(userToBan);

        if (
            (botJid && userToBan.toLowerCase() === botJid.toLowerCase()) ||
            (botLid && userToBan.toLowerCase() === botLid.toLowerCase()) ||
            (botDigits && targetDigits && botDigits === targetDigits)
        ) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatBanBanner([
                        '🚫 𝐀𝐜𝐭𝐢𝐨𝐧 𝐃𝐞𝐧𝐢𝐞𝐝',
                        '𝐘𝐨𝐮 𝐜𝐚𝐧𝐧𝐨𝐭 𝐛𝐚𝐧 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐚𝐜𝐜𝐨𝐮𝐧𝐭.'
                    ], '⚠️ 𝐁𝐀𝐍 𝐒𝐀𝐅𝐄𝐓𝐘')
                },
                { quoted: message }
            );
            return;
        }

        const bannedUsers = loadBannedUsers();
        const targetNumber = extractDigits(userToBan) || userToBan.split('@')[0];
        const alreadyBanned = bannedUsers.some((entry) => {
            const cleanEntry = normalizeJid(entry);
            if (!cleanEntry) return false;
            if (cleanEntry.toLowerCase() === userToBan.toLowerCase()) return true;
            const entryDigits = extractDigits(cleanEntry);
            return Boolean(entryDigits && targetDigits && entryDigits === targetDigits);
        });

        if (!alreadyBanned) {
            bannedUsers.push(userToBan);
            saveBannedUsers(bannedUsers);

            await sock.sendMessage(
                chatId,
                {
                    text: formatBanBanner([
                        '✅ 𝐔𝐬𝐞𝐫 𝐁𝐚𝐧𝐧𝐞𝐝',
                        `𝐓𝐚𝐫𝐠𝐞𝐭 : @${targetNumber}`,
                        `𝐁𝐲     : ${getBrandTitle()}`
                    ], '🔨 𝐁𝐀𝐍 𝐂𝐎𝐍𝐅𝐈𝐑𝐌𝐄𝐃'),
                    mentions: [userToBan]
                },
                { quoted: message }
            );
        } else {
            await sock.sendMessage(
                chatId,
                {
                    text: formatBanBanner([
                        'ℹ️ 𝐀𝐥𝐫𝐞𝐚𝐝𝐲 𝐁𝐚𝐧𝐧𝐞𝐝',
                        `@${targetNumber} 𝐢𝐬 𝐚𝐥𝐫𝐞𝐚𝐝𝐲 𝐛𝐚𝐧𝐧𝐞𝐝!`
                    ], '🔨 𝐁𝐀𝐍 𝐒𝐓𝐀𝐓𝐔𝐒'),
                    mentions: [userToBan]
                },
                { quoted: message }
            );
        }
    } catch (error) {
        console.error('[BAN] Error in ban command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatBanBanner([
                        '❌ 𝐁𝐚𝐧 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐛𝐚𝐧 𝐮𝐬𝐞𝐫!'
                    ], '⚠️ 𝐁𝐀𝐍 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[BAN] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = banCommand;
