/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/eightball.js
 * Description : Answers user questions with Magic 8-Ball responses formatted
 *               in TRESFOR-XD banner style.
 * ============================================================================ */

const settings = require('../settings');

const EIGHT_BALL_RESPONSES = [
    'Yes, definitely!',
    'No way!',
    'Ask again later.',
    'It is certain.',
    'Very doubtful.',
    'Without a doubt.',
    'My reply is no.',
    'Signs point to yes.'
];

let lastResponseIndex = -1;

function formatEightBallBanner(lines, headerTag = '🎱 𝐌𝐀𝐆𝐈𝐂 𝟖-𝐁𝐀𝐋𝐋') {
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

function resolveQuestionAndQuoted(questionOrMsg, maybeMsg) {
    if (questionOrMsg && typeof questionOrMsg === 'object' && questionOrMsg.message) {
        const m = questionOrMsg.message;
        const rawText = (
            m.conversation ||
            m.extendedTextMessage?.text ||
            m.imageMessage?.caption ||
            ''
        ).trim();
        const cleaned = rawText.replace(/^[.!#/\\]?(?:eightball|8ball|8b)\b\s*/i, '').trim();
        return { questionText: cleaned, quotedMsg: questionOrMsg };
    }

    const questionText = typeof questionOrMsg === 'string' ? questionOrMsg.trim() : '';
    const quotedMsg = maybeMsg && typeof maybeMsg === 'object' && maybeMsg.message
        ? maybeMsg
        : undefined;

    return { questionText, quotedMsg };
}

function pickEightBallResponse() {
    let idx = Math.floor(Math.random() * EIGHT_BALL_RESPONSES.length);
    if (EIGHT_BALL_RESPONSES.length > 1 && idx === lastResponseIndex) {
        idx = (idx + 1 + Math.floor(Math.random() * (EIGHT_BALL_RESPONSES.length - 1))) % EIGHT_BALL_RESPONSES.length;
    }
    lastResponseIndex = idx;
    return EIGHT_BALL_RESPONSES[idx];
}

// --- Main Command Handler ---
async function eightBallCommand(sock, chatId, question, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId) return;

        const { questionText, quotedMsg } = resolveQuestionAndQuoted(question, message);
        const sendOpts = quotedMsg?.key ? { quoted: quotedMsg } : undefined;

        if (!questionText) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatEightBallBanner([
                        '🎱 𝐏𝐥𝐞𝐚𝐬𝐞 𝐚𝐬𝐤 𝐚 𝐪𝐮𝐞𝐬𝐭𝐢𝐨𝐧!',
                        '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝟖𝐛𝐚𝐥𝐥 𝐖𝐢𝐥𝐥 𝐈 𝐰𝐢𝐧 𝐭𝐨𝐝𝐚𝐲?*'
                    ], '⚠️ 𝟖-𝐁𝐀𝐋𝐋 𝐔𝐒𝐀𝐆𝐄')
                },
                sendOpts
            );
            return;
        }

        const randomResponse = pickEightBallResponse();
        await sock.sendMessage(
            chatId,
            {
                text: formatEightBallBanner([
                    `𝐐𝐮𝐞𝐬𝐭𝐢𝐨𝐧 : ${questionText}`,
                    `𝐀𝐧𝐬𝐰𝐞𝐫   : 🎱 ${randomResponse}`,
                    '',
                    `𝐁𝐲       : ${botName}`
                ], '🎱 𝐌𝐀𝐆𝐈𝐂 𝟖-𝐁𝐀𝐋𝐋')
            },
            sendOpts
        );
    } catch (error) {
        console.error('[EIGHTBALL] Error in eightBallCommand:', error?.message || error);
        try {
            const { quotedMsg } = resolveQuestionAndQuoted(question, message);
            await sock.sendMessage(
                chatId,
                {
                    text: formatEightBallBanner([
                        '❌ 𝟖-𝐁𝐚𝐥𝐥 𝐄𝐫𝐫𝐨𝐫',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐩𝐫𝐨𝐜𝐞𝐬𝐬 𝐲𝐨𝐮𝐫 𝐪𝐮𝐞𝐬𝐭𝐢𝐨𝐧.'
                    ], '⚠️ 𝟖-𝐁𝐀𝐋𝐋 𝐄𝐑𝐑𝐎𝐑')
                },
                quotedMsg?.key ? { quoted: quotedMsg } : undefined
            );
        } catch (sendErr) {
            console.error('[EIGHTBALL] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { eightBallCommand };
