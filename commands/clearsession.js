/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/clearsession.js
 * Description : Clears non-credential session files from ../session for the
 *               owner/sudo while preserving creds.json and formatting output
 *               in TRESFOR-XD banner style.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

function formatSessionBanner(lines, headerTag = '🧹 𝐂𝐋𝐄𝐀𝐑 𝐒𝐄𝐒𝐒𝐈𝐎𝐍') {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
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

// --- Main Command Handler ---
async function clearSessionCommand(sock, chatId, msg) {
    try {
        if (!sock || !chatId || !msg?.key) return;

        const senderId = msg.key.participant || msg.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

        if (!msg.key.fromMe && !isOwner) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatSessionBanner([
                        '🚫 𝐎𝐰𝐧𝐞𝐫 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐛𝐲 𝐭𝐡𝐞 𝐨𝐰𝐧𝐞𝐫!'
                    ], '⚠️ 𝐒𝐄𝐒𝐒𝐈𝐎𝐍 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                },
                { quoted: msg }
            );
            return;
        }

        const sessionDir = path.join(__dirname, '../session');

        if (!fs.existsSync(sessionDir)) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatSessionBanner([
                        '❌ 𝐃𝐢𝐫𝐞𝐜𝐭𝐨𝐫𝐲 𝐍𝐨𝐭 𝐅𝐨𝐮𝐧𝐝',
                        '𝐒𝐞𝐬𝐬𝐢𝐨𝐧 𝐝𝐢𝐫𝐞𝐜𝐭𝐨𝐫𝐲 𝐧𝐨𝐭 𝐟𝐨𝐮𝐧𝐝!'
                    ], '⚠️ 𝐒𝐄𝐒𝐒𝐈𝐎𝐍 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: msg }
            );
            return;
        }

        await sock.sendMessage(
            chatId,
            {
                text: formatSessionBanner([
                    '🔍 𝐎𝐩𝐭𝐢𝐦𝐢𝐳𝐢𝐧𝐠 𝐬𝐞𝐬𝐬𝐢𝐨𝐧 𝐟𝐢𝐥𝐞𝐬 𝐟𝐨𝐫 𝐛𝐞𝐭𝐭𝐞𝐫 𝐩𝐞𝐫𝐟𝐨𝐫𝐦𝐚𝐧𝐜𝐞...'
                ], '🧹 𝐂𝐋𝐄𝐀𝐑 𝐒𝐄𝐒𝐒𝐈𝐎𝐍')
            },
            { quoted: msg }
        );

        const files = fs.readdirSync(sessionDir);
        let filesCleared = 0;
        let errors = 0;
        let appStateSyncCount = 0;
        let preKeyCount = 0;
        const errorDetails = [];

        for (const file of files) {
            if (file === 'creds.json') {
                continue;
            }

            if (file.startsWith('app-state-sync-')) appStateSyncCount++;
            if (file.startsWith('pre-key-')) preKeyCount++;

            try {
                const filePath = path.join(sessionDir, file);
                const stat = fs.lstatSync(filePath);
                if (stat.isDirectory()) {
                    fs.rmSync(filePath, { recursive: true, force: true });
                } else {
                    fs.unlinkSync(filePath);
                }
                filesCleared++;
            } catch (error) {
                errors++;
                errorDetails.push(`Failed to delete ${file}: ${error?.message || error}`);
            }
        }

        const summaryLines = [
            '✅ 𝐒𝐞𝐬𝐬𝐢𝐨𝐧 𝐟𝐢𝐥𝐞𝐬 𝐜𝐥𝐞𝐚𝐫𝐞𝐝 𝐬𝐮𝐜𝐜𝐞𝐬𝐬𝐟𝐮𝐥𝐥𝐲!',
            '',
            '📊 𝐒𝐭𝐚𝐭𝐢𝐬𝐭𝐢𝐜𝐬 :',
            `• 𝐓𝐨𝐭𝐚𝐥 𝐟𝐢𝐥𝐞𝐬 𝐜𝐥𝐞𝐚𝐫𝐞𝐝 : ${filesCleared}`,
            `• 𝐀𝐩𝐩 𝐬𝐭𝐚𝐭𝐞 𝐬𝐲𝐧𝐜 𝐟𝐢𝐥𝐞𝐬 : ${appStateSyncCount}`,
            `• 𝐏𝐫𝐞-𝐤𝐞𝐲 𝐟𝐢𝐥𝐞𝐬       : ${preKeyCount}`
        ];

        if (errors > 0) {
            summaryLines.push('');
            summaryLines.push(`⚠️ 𝐄𝐫𝐫𝐨𝐫𝐬 𝐞𝐧𝐜𝐨𝐮𝐧𝐭𝐞𝐫𝐞𝐝 : ${errors}`);
            summaryLines.push(...errorDetails.slice(0, 5));
        }

        await sock.sendMessage(
            chatId,
            {
                text: formatSessionBanner(summaryLines, '🧹 𝐂𝐋𝐄𝐀𝐑 𝐒𝐄𝐒𝐒𝐈𝐎𝐍')
            },
            { quoted: msg }
        );
    } catch (error) {
        console.error('[CLEARSESSION] Error in clearsession command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatSessionBanner([
                        '❌ 𝐒𝐞𝐬𝐬𝐢𝐨𝐧 𝐂𝐥𝐞𝐚𝐫 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐜𝐥𝐞𝐚𝐫 𝐬𝐞𝐬𝐬𝐢𝐨𝐧 𝐟𝐢𝐥𝐞𝐬!'
                    ], '⚠️ 𝐒𝐄𝐒𝐒𝐈𝐎𝐍 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: msg }
            );
        } catch (_) {}
    }
}

module.exports = clearSessionCommand;
