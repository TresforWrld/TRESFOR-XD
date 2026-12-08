/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/news.js
 * Description : Fetches top news headlines and formats them in TRESFOR-XD
 *               banner style.
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');

const DEFAULT_NEWS_API_KEY = 'dcd720a6f1914e2d9dba9790c188c08c';

function formatNewsBanner(lines, headerTag = '📰 𝐋𝐀𝐓𝐄𝐒𝐓 𝐍𝐄𝐖𝐒') {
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

module.exports = async function (sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId) return;

        // --- Fetch Top Headlines ---
        const apiKey = String(process.env.NEWS_API_KEY || settings?.newsApiKey || DEFAULT_NEWS_API_KEY).trim();
        const url = `https://newsapi.org/v2/top-headlines?country=us&apiKey=${encodeURIComponent(apiKey)}`;

        const response = await axios.get(url, {
            timeout: 20000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });

        const rawArticles = Array.isArray(response?.data?.articles) ? response.data.articles : [];
        const articles = rawArticles.slice(0, 5);

        if (articles.length === 0) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatNewsBanner([
                        '📭 𝐍𝐨 𝐇𝐞𝐚𝐝𝐥𝐢𝐧𝐞𝐬',
                        '𝐍𝐨 𝐧𝐞𝐰𝐬 𝐚𝐫𝐭𝐢𝐜𝐥𝐞𝐬 𝐚𝐫𝐞 𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞 𝐫𝐢𝐠𝐡𝐭 𝐧𝐨𝐰.',
                        `𝐁𝐲 : ${botName}`
                    ], '⚠️ 𝐍𝐄𝐖𝐒 𝐈𝐍𝐅𝐎')
                },
                message ? { quoted: message } : undefined
            );
            return;
        }

        // --- Format Headlines Banner ---
        const lines = [];
        articles.forEach((article, index) => {
            const title = String(article?.title || 'Untitled Headline').trim();
            const description = String(article?.description || 'No summary available.').trim();
            lines.push(`${index + 1}. *${title}*`);
            lines.push(description);
            if (index < articles.length - 1) {
                lines.push('');
            }
        });
        lines.push('');
        lines.push(`𝐁𝐲 : ${botName}`);

        await sock.sendMessage(
            chatId,
            { text: formatNewsBanner(lines, '📰 𝐋𝐀𝐓𝐄𝐒𝐓 𝐍𝐄𝐖𝐒') },
            message ? { quoted: message } : undefined
        );
    } catch (error) {
        console.error('[NEWS] Error fetching news:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatNewsBanner([
                        '❌ 𝐍𝐞𝐰𝐬 𝐄𝐫𝐫𝐨𝐫',
                        '𝐒𝐨𝐫𝐫𝐲, 𝐈 𝐜𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐟𝐞𝐭𝐜𝐡 𝐧𝐞𝐰𝐬 𝐫𝐢𝐠𝐡𝐭 𝐧𝐨𝐰.'
                    ], '⚠️ 𝐍𝐄𝐖𝐒 𝐄𝐑𝐑𝐎𝐑')
                },
                message ? { quoted: message } : undefined
            );
        } catch (sendErr) {
            console.error('[NEWS] Error reply failed:', sendErr?.message || sendErr);
        }
    }
};
