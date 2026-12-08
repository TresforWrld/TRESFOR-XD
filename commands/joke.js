/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/joke.js
 * Description : Fetches random jokes with timeout protection, fallback API
 *               support, and TRESFOR-XD banner formatting.
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');

const REQUEST_TIMEOUT_MS = 12000;

function formatJokeBanner(lines, headerTag = '😄 𝐑𝐀𝐍𝐃𝐎𝐌 𝐉𝐎𝐊𝐄') {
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

async function fetchJokeText() {
    // 1) Primary source: icanhazdadjoke
    try {
        const dadRes = await axios.get('https://icanhazdadjoke.com/', {
            timeout: REQUEST_TIMEOUT_MS,
            headers: {
                Accept: 'application/json',
                'User-Agent': 'TRESFOR-XD (https://github.com/TresforWrld/TRESFOR-XD)'
            }
        });
        const dadJoke = typeof dadRes?.data?.joke === 'string' ? dadRes.data.joke.trim() : '';
        if (dadJoke) return dadJoke;
    } catch (primaryErr) {
        console.warn('[JOKE] Primary API failed, trying fallback:', primaryErr?.message || primaryErr);
    }

    // 2) Fallback source: Official Joke API
    const fallbackRes = await axios.get('https://official-joke-api.appspot.com/random_joke', {
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
            Accept: 'application/json',
            'User-Agent': 'TRESFOR-XD (https://github.com/TresforWrld/TRESFOR-XD)'
        }
    });

    const setup = typeof fallbackRes?.data?.setup === 'string' ? fallbackRes.data.setup.trim() : '';
    const punchline = typeof fallbackRes?.data?.punchline === 'string' ? fallbackRes.data.punchline.trim() : '';
    if (setup && punchline) {
        return `${setup}\n${punchline}`;
    }

    throw new Error('No joke returned by joke providers');
}

module.exports = async function (sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId) return;

        // --- Fetch & Send Joke Banner ---
        const joke = await fetchJokeText();
        const jokeLines = joke.split(/\r?\n/).filter((line) => line.trim().length > 0);

        await sock.sendMessage(
            chatId,
            {
                text: formatJokeBanner([
                    ...jokeLines,
                    '',
                    '𝐍𝐞𝐱𝐭 : *.𝐣𝐨𝐤𝐞* 𝐨𝐫 *.𝐦𝐞𝐦𝐞*',
                    `𝐁𝐲   : ${botName}`
                ], '😄 𝐑𝐀𝐍𝐃𝐎𝐌 𝐉𝐎𝐊𝐄')
            },
            message ? { quoted: message } : undefined
        );
    } catch (error) {
        console.error('[JOKE] Error fetching joke:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatJokeBanner([
                        '❌ 𝐉𝐨𝐤𝐞 𝐄𝐫𝐫𝐨𝐫',
                        '𝐒𝐨𝐫𝐫𝐲, 𝐈 𝐜𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐟𝐞𝐭𝐜𝐡 𝐚 𝐣𝐨𝐤𝐞 𝐫𝐢𝐠𝐡𝐭 𝐧𝐨𝐰.'
                    ], '⚠️ 𝐉𝐎𝐊𝐄 𝐄𝐑𝐑𝐎𝐑')
                },
                message ? { quoted: message } : undefined
            );
        } catch (sendErr) {
            console.error('[JOKE] Error reply failed:', sendErr?.message || sendErr);
        }
    }
};
