/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/info.js
 * Description : Beginner-friendly guide explaining what a WhatsApp bot is,
 *               what TRESFOR-XD is, how TRESFOR-XD works with feature
 *               examples, GitHub stats/ranking, and silent group hidetag.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

function cleanReadmeText(raw) {
    return String(raw || '')
        // Strip HTML tags and attributes (such as <div align="center"> or comments)
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')
        // Strip Markdown images, links, headings, and formatting symbols
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^#+\s*/gm, '')
        .replace(/[*_`~>-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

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
                const sentences = cleanReadmeText(raw)
                    .split(/(?<=[.!?])\s+/)
                    .map((s) => s.trim())
                    .filter((s) => s.length > 20 && !/^https?:\/\//i.test(s));

                if (sentences.length) {
                    return sentences.slice(0, 2).join(' ');
                }
            }
        } catch (err) {
            console.error('[INFO] Failed reading README.md:', err?.message || err);
        }
    }

    return 'TRESFOR-XD is an open-source, multi-device WhatsApp automation bot built under the TRESFOR-WRLD project by Tresfor Zulu (ANICADE Tech), featuring over 400 commands for automation, group moderation, media tools, and interactive utilities.';
}

async function getGroupMentions(sock, chatId) {
    if (!chatId || !String(chatId).endsWith('@g.us')) return [];
    try {
        const metadata = await sock.groupMetadata(chatId);
        const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];
        return participants.map((p) => p?.id).filter(Boolean);
    } catch (err) {
        console.error('[INFO] Failed fetching group metadata for hidetag:', err?.message || err);
        return [];
    }
}

async function infoCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const botName = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const prefix = settings?.prefix || '.';

        const readmeSummary = loadReadmeSummary();
        const githubProfile = settings?.githubProfile || 'https://github.com/TresforWrld';
        const githubRepoUrl = settings?.githubRepo || 'https://github.com/TresforWrld/TRESFOR-XD';
        const repoCount = settings?.githubRepos || '91';
        const commitCount = settings?.githubCommits || '2,236';
        const starCount = settings?.githubStars || '59';
        const githubRank = settings?.githubRank || '#5 on Top 256 GitHub Committers in Zambia';

        const infoText = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${botName}🌹❄️
┃ ℹ️ 𝐁𝐎𝐓 𝐈𝐍𝐅𝐎
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐖𝐡𝐚𝐭 𝐈𝐬 𝐚 𝐖𝐡𝐚𝐭𝐬𝐀𝐩𝐩 𝐁𝐨𝐭?
✩ Think of a WhatsApp bot as an automated program connected to a WhatsApp account that listens for commands starting with a prefix like "${prefix}" (such as ${prefix}help or ${prefix}info) and runs tasks or replies automatically.
✩ Built on Node.js / multi-device WhatsApp tooling, it can be forked on GitHub and hosted on cloud panels or servers using pairing code or QR linking.

━━━━━━━━━━━━━━━━━━━━

✩ 𝐖𝐡𝐚𝐭 𝐈𝐬 ${botName}?
✩ ${readmeSummary}

━━━━━━━━━━━━━━━━━━━━

✩ 𝐇𝐨𝐰 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃 𝐖𝐨𝐫𝐤𝐬
✩ Commands & Prefix: Send messages starting with ${prefix} to trigger specific tools, games, or admin actions.
✩ Feature Examples:
✩ • Group & Community Admin: ${prefix}add, ${prefix}kick, ${prefix}mute, ${prefix}warn, ${prefix}antilink, ${prefix}hidetag
✩ • Media & Utilities: ${prefix}sticker, ${prefix}play, ${prefix}calc, ${prefix}qr, ${prefix}shorten, ${prefix}vv
✩ • Interactive Games & Economy: ${prefix}connect4, ${prefix}aviator, ${prefix}waifu, ${prefix}harem, ${prefix}wallet

━━━━━━━━━━━━━━━━━━━━

✩ 𝐆𝐢𝐭𝐇𝐮𝐛 𝐏𝐫𝐨𝐟𝐢𝐥𝐞 & 𝐑𝐚𝐧𝐤𝐢𝐧𝐠
✩ Creator : Tresfor Zulu / TresforWrld (ANICADE Tech)
✩ Profile : ${githubProfile}
✩ Repo    : ${githubRepoUrl}
✩ Repos   : ${repoCount}
✩ Commits : ${commitCount}
✩ Stars   : ${starCount}
✩ Rank    : ${githubRank}

━━━━━━━━━━━━━━━━━━━━

✩ 𝐇𝐨𝐰 𝐭𝐨 𝐆𝐞𝐭 𝐒𝐭𝐚𝐫𝐭𝐞𝐝
✩ 1. Type ${prefix}help to browse all active commands by category.
✩ 2. Type ${prefix}ping or ${prefix}alive to verify the bot is online.
✩ 3. Use admin commands in groups where both you and the bot have admin privileges.

━━━━━━━━━━━━━━━━━━━━

✩ 𝐓𝐢𝐦𝐞 : ${formatCatTime()}

✩ Brought to you by ANICADE Tech

🚘 ❄️🌹${botName}🌹❄️
`.trim();

        const mentions = await getGroupMentions(sock, chatId);

        await sock.sendMessage(
            chatId,
            {
                text: infoText,
                ...(mentions.length ? { mentions } : {})
            },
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
