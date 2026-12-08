/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/github.js
 * Description : Fetches live GitHub repository stats for TRESFOR-XD and
 *               sends them in TRESFOR-XD banner style with local banner art.
 * ============================================================================ */

const moment = require('moment-timezone');
const fetch = require('node-fetch');
const fs = require('fs');
const path = require('path');
const settings = require('../settings');

const REPO_API_URL = 'https://api.github.com/repos/tresforwrld/TRESFOR-XD';
const REQUEST_TIMEOUT_MS = 12000;

function formatGithubBanner(lines, headerTag = '💻 𝐆𝐈𝐓𝐇𝐔𝐁 𝐑𝐄𝐏𝐎') {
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

async function fetchRepoMetadata() {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

    try {
        const res = await fetch(REPO_API_URL, {
            signal: controller ? controller.signal : undefined,
            headers: {
                Accept: 'application/vnd.github+json',
                'User-Agent': 'TRESFOR-XD'
            }
        });
        if (!res.ok) {
            throw new Error(`GitHub API responded with status ${res.status}`);
        }
        return res.json();
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function githubCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Fetch Repository Stats ---
        const json = await fetchRepoMetadata();
        const sizeMb = typeof json?.size === 'number' ? (json.size / 1024).toFixed(2) : '0.00';
        const updatedAt = json?.updated_at
            ? moment(json.updated_at).tz('Africa/Lusaka').format('DD/MM/YY - HH:mm:ss')
            : 'N/A';

        const caption = formatGithubBanner([
            `𝐍𝐚𝐦𝐞         : ${json?.name || 'TRESFOR-XD'}`,
            `𝐖𝐚𝐭𝐜𝐡𝐞𝐫𝐬    : ${json?.watchers_count ?? 0}`,
            `𝐒𝐢𝐳𝐞         : ${sizeMb} MB`,
            `𝐋𝐚𝐬𝐭 𝐔𝐩𝐝𝐚𝐭𝐞𝐝 : ${updatedAt}`,
            `𝐔𝐑𝐋          : ${json?.html_url || 'https://github.com/TresforWrld/TRESFOR-XD'}`,
            `𝐅𝐨𝐫𝐤𝐬        : ${json?.forks_count ?? 0}`,
            `𝐒𝐭𝐚𝐫𝐬        : ${json?.stargazers_count ?? 0}`,
            '',
            `𝐁𝐲           : ${botName}`
        ], '💻 𝐆𝐈𝐓𝐇𝐔𝐁 𝐑𝐄𝐏𝐎');

        // --- Send With Local Banner Image (Fallback to Text) ---
        const imgPath = path.join(__dirname, '../assets/bot_image.jpg');
        if (fs.existsSync(imgPath)) {
            const imgBuffer = fs.readFileSync(imgPath);
            await sock.sendMessage(
                chatId,
                { image: imgBuffer, caption },
                { quoted: message }
            );
        } else {
            console.warn('[GITHUB] Bot image not found at:', imgPath);
            await sock.sendMessage(
                chatId,
                { text: caption },
                { quoted: message }
            );
        }
    } catch (error) {
        console.error('[GITHUB] Error in github command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatGithubBanner([
                        '❌ 𝐆𝐢𝐭𝐇𝐮𝐛 𝐄𝐫𝐫𝐨𝐫',
                        '𝐄𝐫𝐫𝐨𝐫 𝐟𝐞𝐭𝐜𝐡𝐢𝐧𝐠 𝐫𝐞𝐩𝐨𝐬𝐢𝐭𝐨𝐫𝐲 𝐢𝐧𝐟𝐨𝐫𝐦𝐚𝐭𝐢𝐨𝐧.'
                    ], '⚠️ 𝐆𝐈𝐓𝐇𝐔𝐁 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[GITHUB] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = githubCommand;
