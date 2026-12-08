/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/shayari.js
 * Description : Fetches romantic/poetic verses, includes English poetic lines,
 *               and sends interactive follow-up buttons in TRESFOR-XD style.
 * ============================================================================ */

const fetch = require('node-fetch');
const settings = require('../settings');

const ENGLISH_VERSES = [
    'Some hearts speak in silence, yet every beat remembers the quiet warmth of your name.',
    'Even when distance stretches between two skies, the right soul stays close in every thought.',
    'A single honest smile can turn an ordinary evening into the best chapter of the day.',
    'True affection does not ask for perfection; it simply stays when everything else feels loud.',
    'Like ink finding paper at midnight, some words are written only for one person to read.',
    'Soft light, slow time, and a memory that refuses to fade—that is how real feelings linger.'
];

function formatShayariBanner(lines, headerTag = '✨ 𝐏𝐎𝐄𝐓𝐑𝐘 & 𝐒𝐇𝐀𝐘𝐀𝐑𝐈') {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function pickEnglishVerse(seedText = '') {
    if (!ENGLISH_VERSES.length) return '';
    let hash = 0;
    const str = String(seedText || '');
    for (let i = 0; i < str.length; i++) {
        hash = (hash * 31 + str.charCodeAt(i)) % 1000000007;
    }
    return ENGLISH_VERSES[hash % ENGLISH_VERSES.length];
}

async function shayariCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId) return;

        const response = await fetch('https://shizoapi.onrender.com/api/texts/shayari?apikey=shizo');
        if (!response.ok) {
            throw new Error(`API HTTP error: ${response.status}`);
        }

        const data = await response.json();
        if (!data || !data.result) {
            throw new Error('Invalid response from API');
        }

        const originalText = String(data.result).trim();
        const englishVerse = pickEnglishVerse(originalText);

        const bannerText = formatShayariBanner([
            '📜 𝐄𝐧𝐠𝐥𝐢𝐬𝐡 𝐕𝐞𝐫𝐬𝐞 :',
            englishVerse,
            '🌙 𝐎𝐫𝐢𝐠𝐢𝐧𝐚𝐥 𝐋𝐢𝐧𝐞 :',
            originalText,
            `𝐁𝐲 : ${botName}`
        ], '✨ 𝐏𝐎𝐄𝐓𝐑𝐘 & 𝐒𝐇𝐀𝐘𝐀𝐑𝐈');

        const buttons = [
            { buttonId: '.shayari', buttonText: { displayText: 'More Poetry ✨' }, type: 1 },
            { buttonId: '.roseday', buttonText: { displayText: '🌹 RoseDay' }, type: 1 }
        ];

        await sock.sendMessage(chatId, {
            text: bannerText,
            buttons,
            headerType: 1
        }, message ? { quoted: message } : undefined);
    } catch (error) {
        console.error('[SHAYARI] Error in shayari command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatShayariBanner([
                    '❌ 𝐅𝐞𝐭𝐜𝐡 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐟𝐞𝐭𝐜𝐡 𝐩𝐨𝐞𝐭𝐫𝐲 / 𝐬𝐡𝐚𝐲𝐚𝐫𝐢.',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                ], '⚠️ 𝐏𝐎𝐄𝐓𝐑𝐘 𝐄𝐑𝐑𝐎𝐑')
            }, message ? { quoted: message } : undefined);
        } catch (sendErr) {
            console.error('[SHAYARI] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { shayariCommand };
