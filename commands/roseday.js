/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/roseday.js
 * Description : Sends original English Rose Day lines by Tresfor Wrld in
 *               TRESFOR-XD banner format.
 * ============================================================================ */

const settings = require('../settings');

const TRESFOR_ROSEDAY_LINES = [
    'A single rose can carry what the heart keeps quiet—warmth, respect, and a feeling that does not fade.',
    'If every gentle thought I had for you turned into a petal, the whole garden would bloom by morning.',
    'Roses remind us that beauty takes patience, soft care, and the right light to open.',
    'Here is a rose for the moments that made a heavy week feel lighter just by talking.',
    'Some feelings do not need grand speeches—sometimes a quiet rose says everything clearly.',
    'May your day be as calm and bright as a fresh rose catching the first morning sun.',
    'True warmth stays even after the petals fall; it lives in how you treat someone when nobody is watching.',
    'A rose for genuine loyalty, honest smiles, and people who bring peace into a room.',
    'Even on ordinary days, a thoughtful gesture can leave a memory that lasts.',
    'Sending a rose for good energy, steady growth, and every chapter still ahead of you.'
];

let lastRoseIndex = -1;

function formatRoseBanner(lines, headerTag = '🌹 𝐑𝐎𝐒𝐄 𝐃𝐀𝐘') {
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

function pickRoseLine() {
    if (!TRESFOR_ROSEDAY_LINES.length) {
        return 'Wishing you a warm and peaceful Rose Day.';
    }
    if (TRESFOR_ROSEDAY_LINES.length === 1) {
        return TRESFOR_ROSEDAY_LINES[0];
    }
    let nextIndex = Math.floor(Math.random() * TRESFOR_ROSEDAY_LINES.length);
    if (nextIndex === lastRoseIndex) {
        nextIndex = (nextIndex + 1) % TRESFOR_ROSEDAY_LINES.length;
    }
    lastRoseIndex = nextIndex;
    return TRESFOR_ROSEDAY_LINES[nextIndex];
}

async function rosedayCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId) return;

        const quote = pickRoseLine();

        await sock.sendMessage(chatId, {
            text: formatRoseBanner([
                '🌹 𝐇𝐚𝐩𝐩𝐲 𝐑𝐨𝐬𝐞 𝐃𝐚𝐲',
                quote,
                '— 𝐓𝐫𝐞𝐬𝐟𝐨𝐫 𝐖𝐫𝐥𝐝',
                `𝐁𝐲 : ${botName}`
            ], '🌹 𝐑𝐎𝐒𝐄 𝐃𝐀𝐘')
        }, message ? { quoted: message } : undefined);
    } catch (error) {
        console.error('[ROSEDAY] Error in roseday command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatRoseBanner([
                    '❌ 𝐑𝐨𝐬𝐞 𝐃𝐚𝐲 𝐄𝐫𝐫𝐨𝐫',
                    '𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐬𝐞𝐧𝐝 𝐑𝐨𝐬𝐞 𝐃𝐚𝐲 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐫𝐢𝐠𝐡𝐭 𝐧𝐨𝐰.',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                ], '⚠️ 𝐑𝐎𝐒𝐄 𝐃𝐀𝐘 𝐄𝐑𝐑𝐎𝐑')
            }, message ? { quoted: message } : undefined);
        } catch (sendErr) {
            console.error('[ROSEDAY] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { rosedayCommand };
