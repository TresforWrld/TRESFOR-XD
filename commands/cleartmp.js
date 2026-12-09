/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/cleartmp.js
 * Description : Clears temporary directories (tmp and temp) manually for the
 *               owner/sudo and automatically on a 6-hour schedule in
 *               TRESFOR-XD banner style.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

const AUTO_CLEAR_INTERVAL_MS = 6 * 60 * 60 * 1000;
let autoClearStarted = false;
let isClearing = false;

function formatClearTmpBanner(lines, headerTag = '🧹 𝐂𝐋𝐄𝐀𝐑 𝐓𝐌𝐏') {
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

// --- Clear Contents of a Single Directory ---
function clearDirectory(dirPath) {
    try {
        if (!fs.existsSync(dirPath)) {
            fs.mkdirSync(dirPath, { recursive: true });
            return {
                success: true,
                message: `Created & cleared ${path.basename(dirPath)} (0 files)`,
                count: 0
            };
        }

        const files = fs.readdirSync(dirPath);
        let deletedCount = 0;

        for (const file of files) {
            try {
                const filePath = path.join(dirPath, file);
                const stat = fs.lstatSync(filePath);
                if (stat.isDirectory()) {
                    fs.rmSync(filePath, { recursive: true, force: true });
                } else {
                    fs.unlinkSync(filePath);
                }
                deletedCount++;
            } catch (err) {
                console.error(`[CLEARTMP] Error deleting ${file}:`, err?.message || err);
            }
        }

        return {
            success: true,
            message: `Cleared ${deletedCount} files in ${path.basename(dirPath)}`,
            count: deletedCount
        };
    } catch (error) {
        console.error('[CLEARTMP] Error in clearDirectory:', error?.message || error);
        return {
            success: false,
            message: `Failed to clear files in ${path.basename(dirPath)}`,
            error: error?.message || String(error)
        };
    }
}

// --- Clear Both tmp and temp Directories ---
async function clearTmpDirectory() {
    if (isClearing) {
        return {
            success: true,
            message: 'Cleanup already in progress',
            count: 0
        };
    }

    isClearing = true;
    try {
        const tmpDir = path.join(process.cwd(), 'tmp');
        const tempDir = path.join(process.cwd(), 'temp');
        const results = [
            clearDirectory(tmpDir),
            clearDirectory(tempDir)
        ];

        const success = results.every((r) => r.success);
        const totalDeleted = results.reduce((sum, r) => sum + (r.count || 0), 0);
        const message = results.map((r) => r.message).join(' | ');

        return { success, message, count: totalDeleted };
    } finally {
        isClearing = false;
    }
}

// --- Manual Command Handler ---
async function clearTmpCommand(sock, chatId, msg) {
    try {
        if (!sock || !chatId || !msg?.key) return;

        const senderId = msg.key.participant || msg.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

        if (!msg.key.fromMe && !isOwner) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatClearTmpBanner([
                        '🚫 𝐎𝐰𝐧𝐞𝐫 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐢𝐬 𝐨𝐧𝐥𝐲 𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞 𝐟𝐨𝐫 𝐭𝐡𝐞 𝐨𝐰𝐧𝐞𝐫!'
                    ], '⚠️ 𝐂𝐋𝐄𝐀𝐑 𝐓𝐌𝐏 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                },
                { quoted: msg }
            );
            return;
        }

        const result = await clearTmpDirectory();

        if (result.success) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatClearTmpBanner([
                        '✅ 𝐓𝐞𝐦𝐩 𝐂𝐥𝐞𝐚𝐧𝐮𝐩 𝐂𝐨𝐦𝐩𝐥𝐞𝐭𝐞',
                        result.message
                    ], '🧹 𝐂𝐋𝐄𝐀𝐑 𝐓𝐌𝐏')
                },
                { quoted: msg }
            );
        } else {
            await sock.sendMessage(
                chatId,
                {
                    text: formatClearTmpBanner([
                        '❌ 𝐓𝐞𝐦𝐩 𝐂𝐥𝐞𝐚𝐧𝐮𝐩 𝐈𝐬𝐬𝐮𝐞',
                        result.message
                    ], '⚠️ 𝐂𝐋𝐄𝐀𝐑 𝐓𝐌𝐏 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: msg }
            );
        }
    } catch (error) {
        console.error('[CLEARTMP] Error in cleartmp command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatClearTmpBanner([
                        '❌ 𝐂𝐥𝐞𝐚𝐧𝐮𝐩 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐜𝐥𝐞𝐚𝐫 𝐭𝐞𝐦𝐩𝐨𝐫𝐚𝐫𝐲 𝐟𝐢𝐥𝐞𝐬!'
                    ], '⚠️ 𝐂𝐋𝐄𝐀𝐑 𝐓𝐌𝐏 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: msg }
            );
        } catch (_) {}
    }
}

// --- Automatic Clearing Every 6 Hours ---
function startAutoClear() {
    if (autoClearStarted) return;
    autoClearStarted = true;

    clearTmpDirectory().then((result) => {
        if (!result.success) {
            console.error(`[Auto Clear] ${result.message}`);
        }
    });

    const timer = setInterval(async () => {
        const result = await clearTmpDirectory();
        if (!result.success) {
            console.error(`[Auto Clear] ${result.message}`);
        }
    }, AUTO_CLEAR_INTERVAL_MS);

    if (typeof timer.unref === 'function') {
        timer.unref();
    }
}

startAutoClear();

module.exports = clearTmpCommand;
