/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/shayari.js
 * Description : Sends original English quotes by Tresfor Wrld in TRESFOR-XD
 *               banner format with interactive follow-up buttons.
 * ============================================================================ */

const settings = require('../settings');

const TRESFOR_WRLD_QUOTES = [
    'Some hearts speak in silence, yet every beat remembers the quiet warmth of your name.',
    'Even when distance stretches between two skies, the right soul stays close in every thought.',
    'A single honest smile can turn an ordinary evening into the best chapter of the day.',
    'True affection does not ask for perfection; it simply stays when everything else feels loud.',
    'Like ink finding paper at midnight, some words are written only for one person to read.',
    'Soft light, slow time, and a memory that refuses to fade—that is how real feelings linger.',
    'You do not have to chase the storm to prove you are strong; sometimes standing calm is the real victory.',
    'Build quietly in the dark so that when your season arrives, nobody has to guess what it cost.',
    'A loyal heart is rarer than a crowded room; keep the people who show up without being asked.',
    'Not every goodbye is a defeat—some are just doors closing so peace can walk in.',
    'The best versions of us are born in the moments we chose growth over comfort.',
    'Speak gently to yourself on heavy days; even the sky takes time to clear after rain.',
    'Real connection does not need constant noise—it feels safe even in complete quiet.',
    'Chase purpose first, and let applause follow only if it remembers where you started.',
    'Sometimes the person who understands you best is the one who never rushes your healing.',
    'Do not shrink your vision just to make small minds comfortable around your ambition.',
    'A warm voice at the end of a long week can feel like coming home after a long road.',
    'Patience is not waiting passively; it is staying focused while the groundwork takes shape.',
    'Love is proven in ordinary Tuesdays, not just in dramatic promises.',
    'Keep your standards high, your intentions clean, and your circle small enough to trust.',
    'Every scar carries proof that you survived something that once tried to break you.',
    'Write your own pace—comparing your chapter one to someone else’s highlight reel only steals your joy.',
    'The right energy never drains you; it leaves your mind clearer than when you arrived.',
    'Courage is starting before the fear disappears and refusing to quit when progress looks slow.',
    'Some glances say more than a thousand paragraphs ever could.',
    'Protect your peace like a sacred promise; not everything deserves a front-row seat in your life.',
    'A genuine soul feels like sunrise—steady, unforced, and impossible to fake.',
    'Learn to enjoy your own company until being alone feels like freedom instead of loneliness.',
    'Great things rarely happen overnight, yet every small step leaves a mark that compounds.',
    'Choose the bond that brings clarity rather than confusion, warmth rather than doubt.',
    'Even the smallest act of kindness can outlive the loudest argument.',
    'Stay hungry for wisdom, humble in victory, and unbreakable when plans shift.',
    'A memory worth keeping is one that makes you smile without hurting.',
    'You are allowed to outgrow spaces, habits, and people that no longer match who you are becoming.',
    'When your heart is in the right place, even a simple "I thought of you" carries weight.',
    'Keep moving forward—the future rewards the ones who keep showing up.'
];

let lastQuoteIndex = -1;

function formatShayariBanner(lines, headerTag = '✨ 𝐓𝐑𝐄𝐒𝐅𝐎𝐑 𝐐𝐔𝐎𝐓𝐄𝐒') {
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

function pickTresforQuote() {
    if (!TRESFOR_WRLD_QUOTES.length) {
        return 'Keep building your story with heart and discipline.';
    }
    if (TRESFOR_WRLD_QUOTES.length === 1) {
        return TRESFOR_WRLD_QUOTES[0];
    }
    let nextIndex = Math.floor(Math.random() * TRESFOR_WRLD_QUOTES.length);
    if (nextIndex === lastQuoteIndex) {
        nextIndex = (nextIndex + 1) % TRESFOR_WRLD_QUOTES.length;
    }
    lastQuoteIndex = nextIndex;
    return TRESFOR_WRLD_QUOTES[nextIndex];
}

async function shayariCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId) return;

        const quote = pickTresforQuote();

        const bannerText = formatShayariBanner([
            quote,
            '— 𝐓𝐫𝐞𝐬𝐟𝐨𝐫 𝐖𝐫𝐥𝐝',
            `𝐁𝐲 : ${botName}`
        ], '✨ 𝐓𝐑𝐄𝐒𝐅𝐎𝐑 𝐐𝐔𝐎𝐓𝐄𝐒');

        const buttons = [
            { buttonId: '.shayari', buttonText: { displayText: 'More Quotes ✨' }, type: 1 },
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
                    '❌ 𝐐𝐮𝐨𝐭𝐞 𝐄𝐫𝐫𝐨𝐫',
                    '𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐬𝐞𝐧𝐝 𝐪𝐮𝐨𝐭𝐞 𝐫𝐢𝐠𝐡𝐭 𝐧𝐨𝐰.',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐬𝐡𝐨𝐫𝐭𝐥𝐲.'
                ], '⚠️ 𝐐𝐔𝐎𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
            }, message ? { quoted: message } : undefined);
        } catch (sendErr) {
            console.error('[SHAYARI] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { shayariCommand };
