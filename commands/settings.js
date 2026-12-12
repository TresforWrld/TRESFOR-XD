/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/settings.js
 * Description : Displays global bot settings and per-group moderation/feature
 *               states in TRESFOR-XD banner format for owners and sudo users.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

function formatSettingsBanner(lines, headerTag = '⚙️ 𝐁𝐎𝐓 𝐒𝐄𝐓𝐓𝐈𝐍𝐆𝐒') {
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

function readJsonSafe(filePath, fallback) {
    try {
        const txt = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(txt);
        return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (_) {
        return fallback;
    }
}

async function settingsCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        const senderId = message.key.participant || message.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

        if (!message.key.fromMe && !isOwner) {
            await sock.sendMessage(chatId, {
                text: formatSettingsBanner([
                    '🔒 𝐎𝐰𝐧𝐞𝐫 / 𝐒𝐮𝐝𝐨 𝐎𝐧𝐥𝐲',
                    '𝐎𝐧𝐥𝐲 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐨𝐰𝐧𝐞𝐫 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                ], '⚠️ 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃')
            }, { quoted: message });
            return;
        }

        const isGroup = String(chatId).endsWith('@g.us');
        const dataDir = path.join(process.cwd(), 'data');

        // --- Global Bot States ---
        const mode = readJsonSafe(path.join(dataDir, 'messageCount.json'), { isPublic: true });
        const autoStatus = readJsonSafe(path.join(dataDir, 'autoStatus.json'), { enabled: false });
        const autoread = readJsonSafe(path.join(dataDir, 'autoread.json'), { enabled: false });
        const autotyping = readJsonSafe(path.join(dataDir, 'autotyping.json'), { enabled: false });
        const pmblocker = readJsonSafe(path.join(dataDir, 'pmblocker.json'), { enabled: false });
        const anticall = readJsonSafe(path.join(dataDir, 'anticall.json'), { enabled: false });
        const userGroupData = readJsonSafe(path.join(dataDir, 'userGroupData.json'), {
            antilink: {},
            antibadword: {},
            welcome: {},
            goodbye: {},
            chatbot: {},
            antitag: {}
        });
        const autoReaction = Boolean(userGroupData.autoReaction);

        const lines = [
            `𝐁𝐨𝐭         : ${botName}`,
            `𝐌𝐨𝐝𝐞        : ${mode.isPublic !== false ? 'Public' : 'Private'}`,
            `𝐀𝐮𝐭𝐨 𝐒𝐭𝐚𝐭𝐮𝐬 : ${autoStatus.enabled ? 'ON' : 'OFF'}`,
            `𝐀𝐮𝐭𝐨𝐫𝐞𝐚𝐝    : ${autoread.enabled ? 'ON' : 'OFF'}`,
            `𝐀𝐮𝐭𝐨𝐭𝐲𝐩𝐢𝐧𝐠  : ${autotyping.enabled ? 'ON' : 'OFF'}`,
            `𝐏𝐌 𝐁𝐥𝐨𝐜𝐤𝐞𝐫 : ${pmblocker.enabled ? 'ON' : 'OFF'}`,
            `𝐀𝐧𝐭𝐢𝐜𝐚𝐥𝐥    : ${anticall.enabled ? 'ON' : 'OFF'}`,
            `𝐀𝐮𝐭𝐨 𝐑𝐞𝐚𝐜𝐭 : ${autoReaction ? 'ON' : 'OFF'}`
        ];

        // --- Per-Group Feature States ---
        if (isGroup) {
            const groupId = chatId;
            const al = userGroupData.antilink && userGroupData.antilink[groupId];
            const ab = userGroupData.antibadword && userGroupData.antibadword[groupId];
            const welcomeOn = Boolean(userGroupData.welcome && userGroupData.welcome[groupId]);
            const goodbyeOn = Boolean(userGroupData.goodbye && userGroupData.goodbye[groupId]);
            const chatbotOn = Boolean(userGroupData.chatbot && userGroupData.chatbot[groupId]);
            const antitagCfg = userGroupData.antitag && userGroupData.antitag[groupId];

            lines.push('');
            lines.push('🛡️ 𝐆𝐫𝐨𝐮𝐩 𝐂𝐨𝐧𝐟𝐢𝐠');
            lines.push(`𝐆𝐫𝐨𝐮𝐩       : ${groupId}`);

            if (!al || al.enabled !== false) {
                lines.push(`𝐀𝐧𝐭𝐢𝐥𝐢𝐧𝐤    : ON (${al?.action || 'delete'})`);
            } else {
                lines.push('𝐀𝐧𝐭𝐢𝐥𝐢𝐧𝐤    : OFF');
            }

            if (ab && ab.enabled !== false) {
                lines.push(`𝐀𝐧𝐭𝐢𝐛𝐚𝐝𝐰𝐨𝐫𝐝 : ON (${ab.action || 'delete'})`);
            } else {
                lines.push('𝐀𝐧𝐭𝐢𝐛𝐚𝐝𝐰𝐨𝐫𝐝 : OFF');
            }

            lines.push(`𝐖𝐞𝐥𝐜𝐨𝐦𝐞     : ${welcomeOn ? 'ON' : 'OFF'}`);
            lines.push(`𝐆𝐨𝐨𝐝𝐛𝐲𝐞     : ${goodbyeOn ? 'ON' : 'OFF'}`);
            lines.push(`𝐂𝐡𝐚𝐭𝐛𝐨𝐭     : ${chatbotOn ? 'ON' : 'OFF'}`);

            if (antitagCfg && antitagCfg.enabled) {
                lines.push(`𝐀𝐧𝐭𝐢𝐭𝐚𝐠     : ON (${antitagCfg.action || 'delete'})`);
            } else {
                lines.push('𝐀𝐧𝐭𝐢𝐭𝐚𝐠     : OFF');
            }
        } else {
            lines.push('');
            lines.push('ℹ️ 𝐏𝐞𝐫-𝐠𝐫𝐨𝐮𝐩 𝐬𝐞𝐭𝐭𝐢𝐧𝐠𝐬 𝐚𝐩𝐩𝐞𝐚𝐫 𝐰𝐡𝐞𝐧 𝐫𝐮𝐧 𝐢𝐧 𝐚 𝐠𝐫𝐨𝐮𝐩.');
        }

        await sock.sendMessage(chatId, {
            text: formatSettingsBanner(lines, '⚙️ 𝐁𝐎𝐓 𝐒𝐄𝐓𝐓𝐈𝐍𝐆𝐒')
        }, { quoted: message });
    } catch (error) {
        console.error('[SETTINGS] Error in settings command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatSettingsBanner([
                    '❌ 𝐑𝐞𝐚𝐝 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐫𝐞𝐚𝐝 𝐛𝐨𝐭 𝐬𝐞𝐭𝐭𝐢𝐧𝐠𝐬.'
                ], '⚠️ 𝐒𝐄𝐓𝐓𝐈𝐍𝐆𝐒 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
        } catch (sendErr) {
            console.error('[SETTINGS] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = settingsCommand;
