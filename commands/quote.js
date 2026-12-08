/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/quote.js
 * Description : Sends original English quotes by Tresfor Wrld in TRESFOR-XD
 *               banner format with non-repeating selection.
 * ============================================================================ */

const settings = require('../settings');

const TRESFOR_QUOTES = [
    'Discipline is doing what needs to be done even when motivation decides to take the day off.',
    'You do not have to announce every move; let the results speak quietly when the work is finished.',
    'Patience turns ordinary days into milestones when you stay consistent without losing your temper.',
    'A clear mind sees opportunities that panic and hurry completely miss.',
    'Growth rarely feels comfortable at first, because becoming someone new requires letting go of old habits.',
    'Protect your focus like your livelihood—where your attention goes, your momentum follows.',
    'Real confidence does not need to be loud; it rests calmly in knowing you put in the hours.',
    'Setbacks are data, not verdicts—adjust the plan, keep your standards, and move again.',
    'Choose people who respect your time, match your honesty, and celebrate your progress genuinely.',
    'Small daily improvements compound faster than dramatic plans that never leave the notebook.',
    'Stay calm when things get heavy; steady hands solve problems that rushed hands make worse.',
    'Your standard is set by what you tolerate, not just by what you claim you want.',
    'Keep learning until what once intimidated you becomes routine.',
    'A strong foundation is built in quiet seasons before anyone else notices the walls rising.',
    'Do not trade long-term peace for short-term approval from people who will forget tomorrow.',
    'Clarity comes from action—thinking alone rarely finishes what showing up starts.',
    'Lead with integrity even when cutting corners would be faster and easier.',
    'Every finished step lowers the weight of the next one.'
];

let lastQuoteIndex = -1;

function formatQuoteBanner(lines, headerTag = '💬 𝐃𝐀𝐈𝐋𝐘 𝐐𝐔𝐎𝐓𝐄') {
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

function pickQuote() {
    if (!TRESFOR_QUOTES.length) {
        return 'Stay consistent and keep building.';
    }
    if (TRESFOR_QUOTES.length === 1) {
        return TRESFOR_QUOTES[0];
    }
    let nextIndex = Math.floor(Math.random() * TRESFOR_QUOTES.length);
    if (nextIndex === lastQuoteIndex) {
        nextIndex = (nextIndex + 1) % TRESFOR-QUOTES.length;
    }
    lastQuoteIndex = nextIndex;
    return TRESFOR_QUOTES[nextIndex];
}

module.exports = async function quoteCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId) return;

        const quote = pickQuote();

        await sock.sendMessage(chatId, {
            text: formatQuoteBanner([
                quote,
                '— 𝐓𝐫𝐞𝐬𝐟𝐨𝐫 𝐖𝐫𝐥𝐝',
                `𝐁𝐲 : ${botName}`
            ], '💬 𝐃𝐀𝐈𝐋𝐘 𝐐𝐔𝐎𝐓𝐄')
        }, message ? { quoted: message } : undefined);
    } catch (error) {
        console.error('[QUOTE] Error in quote command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatQuoteBanner([
                    '❌ 𝐐𝐮𝐨𝐭𝐞 𝐄𝐫𝐫𝐨𝐫',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐭 𝐪𝐮𝐨𝐭𝐞. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫!'
                ], '⚠️ 𝐐𝐔𝐎𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
            }, message ? { quoted: message } : undefined);
        } catch (sendErr) {
            console.error('[QUOTE] Error reply failed:', sendErr?.message || sendErr);
        }
    }
};
