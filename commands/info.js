/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/info.js
 * Description : Beginner-friendly guide explaining what a WhatsApp bot is,
 *               what TRESFOR-XD is (loaded from README.md), and GitHub
 *               profile/ranking details with CAT timestamps.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

function loadReadmeSummary() {
    const candidates = [
        settings?.readmePath ? path.resolve(settings.readmePath) : null,
        path.join(__dirname, '../README.md'),
        path.join(__dirname, '../readme.md')
    ].filter(Boolean);

    for (const filePath of candidates) {
        try {
            if (fs.existsSync(filePath)) {
                const raw = fs.readFileSync(filePath, 'utf8');
                const lines = raw
                    .split(/\r?\n/)
                    .map((line) => line.replace(/^#+\s*/, '').replace(/[*_`>-]+/g, '').trim())
                    .filter((line) => line.length > 15 && !/^https?:\/\//i.test(line));

                if (lines.length) {
                    return lines.slice(0, 3).join(' ');
                }
            }
        } catch (err) {
            console.error('[INFO] Failed reading README.md:', err?.message || err);
        }
    }

    return 'TRESFOR-XD is an automated WhatsApp bot built by TresforWrld (ANICADE Tech) to help groups and communities with moderation, utilities, media tools, games, and chat automation.';
}

async function infoCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const botName = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const version = settings?.version || '2.0';
        const owner = settings?.botOwner || '𝐓𝐫𝐞𝐬𝐟𝐨𝐫𝐖𝐫𝐥𝐝';
        const prefix = settings?.prefix || '.';

        const readmeSummary = loadReadmeSummary();
        const githubProfile = settings?.githubProfile || 'https://github.com/TresforWrld';
        const githubRepoUrl = settings?.githubRepo || 'https://github.com/TresforWrld/TRESFOR-XD';
        const repoCount = settings?.githubRepos || 'Not publicly indexed (check GitHub profile)';
        const commitCount = settings?.githubCommits || 'Not publicly indexed (check GitHub profile)';
        const githubRank = settings?.githubRank || 'Active Open-Source Creator (10★ on TRESFOR-XD, GPL-3.0)';

        const infoText = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${botName}🌹❄️
┃ ℹ️ 𝐁𝐄𝐆𝐈𝐍𝐍𝐄𝐑 𝐆𝐔𝐈𝐃𝐄 & 𝐈𝐍𝐅𝐎
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐖𝐡𝐚𝐭 𝐈𝐬 𝐚 𝐖𝐡𝐚𝐭𝐬𝐀𝐩𝐩 𝐁𝐨𝐭?
✩ Think of a WhatsApp bot like a helpful digital assistant running 24/7 on a server.
✩ Instead of a human typing every reply, the bot watches for messages starting with a prefix like "${prefix}" (for example, ${prefix}help or ${prefix}info) and runs automatic actions or replies.

━━━━━━━━━━━━━━━━━━━━

✩ 𝐖𝐡𝐚𝐭 𝐈𝐬 ${botName}? (𝐅𝐫𝐨𝐦 𝐑𝐄𝐀𝐃𝐌𝐄.𝐦𝐝)
✩ ${readmeSummary}
✩ Version : ${version} | Owner : ${owner}

━━━━━━━━━━━━━━━━━━━━

✩ 𝐆𝐢𝐭𝐇𝐮𝐛 𝐏𝐫𝐨𝐟𝐢𝐥𝐞 & 𝐑𝐚𝐧𝐤𝐢𝐧𝐠
✩ Profile : ${githubProfile}
✩ Repo    : ${githubRepoUrl}
✩ Repos   : ${repoCount}
✩ Commits : ${commitCount}
✩ Rank    : ${githubRank}
✩ Note    : Public search results do not show live commit or total repository counters for TresforWrld, so exact numbers can be set in settings.js or viewed directly on GitHub.

━━━━━━━━━━━━━━━━━━━━

✩ 𝐇𝐨𝐰 𝐭𝐨 𝐆𝐞𝐭 𝐒𝐭𝐚𝐫𝐭𝐞𝐝 (𝐅𝐨𝐫 𝐁𝐞𝐠𝐢𝐧𝐧𝐞𝐫𝐬)
✩ 1. Type ${prefix}help to see every command organized by category.
✩ 2. Type ${prefix}ping or ${prefix}alive to check that the bot is online.
✩ 3. Only try admin commands (like ${prefix}add, ${prefix}kick, or ${prefix}mute) in groups where both you and the bot are admins.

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
