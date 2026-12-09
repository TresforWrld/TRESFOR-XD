/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/info.js
 * Description : Explains what TRESFOR-XD is, introduces first-time users to
 *               WhatsApp bots, and details collector/player ranks.
 * ============================================================================ */

const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

async function infoCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const botName = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const version = settings?.version || '2.0';
        const owner = settings?.botOwner || '𝐓𝐫𝐞𝐬𝐟𝐨𝐫𝐖𝐫𝐥𝐝';
        const prefix = settings?.prefix || '.';

        const infoText = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${botName}🌹❄️
┃ ℹ️ 𝐁𝐎𝐓 & 𝐑𝐀𝐍𝐊 𝐆𝐔𝐈𝐃𝐄
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐖𝐡𝐚𝐭 𝐈𝐬 ${botName}?
✩ ${botName} (v${version}) by ${owner} is a multi-purpose WhatsApp automation, moderation, AI, media, and interactive 339-character Waifu Trade bot built for groups and communities.

━━━━━━━━━━━━━━━━━━━━

✩ 𝐍𝐞𝐰 𝐭𝐨 𝐖𝐡𝐚𝐭𝐬𝐀𝐩𝐩 𝐁𝐨𝐭𝐬?
✩ A WhatsApp bot is an automated program connected to a WhatsApp account that listens for commands starting with "${prefix}" (such as ${prefix}help, ${prefix}waifu, or ${prefix}add) and replies automatically 24/7.
✩ Tip: Reply *claim* within 2 minutes after ${prefix}waifu spawns a character to add it to your collection.

━━━━━━━━━━━━━━━━━━━━

✩ ${botName} 𝐑𝐚𝐧𝐤𝐢𝐧𝐠 𝐓𝐢𝐞𝐫𝐬
✩ Rank points are earned from your Waifu collection size (30 pts per card) plus your wallet balance (1 pt per ¥50):
✩ 🌱 𝐍𝐞𝐰 𝐂𝐨𝐥𝐥𝐞𝐜𝐭𝐨𝐫     : < 45 pts
✩ ⚡ 𝐑𝐢𝐬𝐢𝐧𝐠 𝐂𝐥𝐚𝐢𝐦𝐞𝐫    : 45 – 119 pts
✩ 🔥 𝐒𝐞𝐚𝐬𝐨𝐧𝐞𝐝 𝐓𝐫𝐚𝐝𝐞𝐫  : 120 – 299 pts
✩ 💎 𝐌𝐚𝐬𝐭𝐞𝐫 𝐂𝐨𝐥𝐥𝐞𝐜𝐭𝐨𝐫 : 300 – 599 pts
✩ 👑 𝐀𝐧𝐢𝐦𝐞 𝐓𝐫𝐚𝐝𝐞 𝐄𝐦𝐩𝐞𝐫𝐨𝐫 : 600+ pts

━━━━━━━━━━━━━━━━━━━━

✩ 𝐓𝐢𝐦𝐞 : ${formatCatTime()}

✩ Brought to you by ANICADE Tech

🚘 ❄️🌹${botName}🌹❄️
`.trim();

        await sock.sendMessage(
            chatId,
            { text: infoText },
            { quoted: message }
        );
    } catch (err) {
        console.error('[INFO] Error sending bot info:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: '❌ Failed to load bot information.' },
            { quoted: message }
        );
    }
}

module.exports = infoCommand;
