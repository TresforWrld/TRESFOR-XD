/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/compliment.js
 * Description : Sends uplifting compliments to a mentioned or replied user
 *               with an expanded 130-item pool and TRESFOR-XD banner style.
 * ============================================================================ */

const settings = require('../settings');

const COMPLIMENTS = [
    "You're amazing just the way you are!",
    "You have a great sense of humor!",
    "You're incredibly thoughtful and kind.",
    "You are more powerful than you know.",
    "You light up the room!",
    "You're a true friend.",
    "You inspire me!",
    "Your creativity knows no bounds!",
    "You have a heart of gold.",
    "You make a difference in the world.",
    "Your positivity is contagious!",
    "You have an incredible work ethic.",
    "You bring out the best in people.",
    "Your smile brightens everyone's day.",
    "You're so talented in everything you do.",
    "Your kindness makes the world a better place.",
    "You have a unique and wonderful perspective.",
    "Your enthusiasm is truly inspiring!",
    "You are capable of achieving great things.",
    "You always know how to make someone feel special.",
    "Your confidence is admirable.",
    "You have a beautiful soul.",
    "Your generosity knows no limits.",
    "You have a great eye for detail.",
    "Your passion is truly motivating!",
    "You are an amazing listener.",
    "You're stronger than you think!",
    "Your laughter is infectious.",
    "You have a natural gift for making others feel valued.",
    "You make the world a better place just by being in it.",
    "Your energy lifts everyone around you.",
    "You handle challenges with impressive grace.",
    "You have an awesome mind for solving problems.",
    "People feel genuinely heard when they talk to you.",
    "Your warmth makes every conversation better.",
    "You have a spark that can't be dimmed.",
    "You show up consistently when it matters most.",
    "Your imagination turns ordinary ideas into something special.",
    "You have a calm strength that others admire.",
    "You make even tough days feel lighter.",
    "Your curiosity keeps life interesting.",
    "You have a generous spirit and a loyal heart.",
    "You're doing way better than you give yourself credit for.",
    "Your sincerity stands out everywhere you go.",
    "You have a gift for lifting people's spirits.",
    "You bring real joy into the chat.",
    "Your determination is seriously impressive.",
    "You have great instincts and sharp insight.",
    "You treat people with real respect.",
    "Your style and presence are unforgettable.",
    "You turn small moments into great memories.",
    "You have a bright future ahead of you.",
    "Your encouragement helps others grow.",
    "You're quick-witted and always fun to be around.",
    "You have a deep, genuine care for others.",
    "Your focus and drive are inspiring to watch.",
    "You make people feel welcome right away.",
    "You have an eye for beauty in everyday things.",
    "Your honesty is refreshing and rare.",
    "You always bring good vibes to the table.",
    "You're resilient through every season.",
    "Your ideas always add real value.",
    "You have a gentle strength that people trust.",
    "You make complex things feel easy.",
    "Your humor always lands at the right moment.",
    "You're a breath of fresh air.",
    "You have a big heart and a sharp mind.",
    "Your patience is a superpower.",
    "You bring balance and peace to the room.",
    "You're someone people love having in their corner.",
    "Your adaptability helps you shine anywhere.",
    "You have a wonderful way with words.",
    "You never stop learning and growing.",
    "Your kindness leaves a lasting mark.",
    "You're dependable through thick and thin.",
    "You have a natural charisma that draws people in.",
    "Your courage is inspiring.",
    "You make people smile without even trying.",
    "You have a rich imagination and bold vision.",
    "Your thoughtfulness never goes unnoticed.",
    "You're a great team player and a natural leader.",
    "You have an uplifting presence everywhere you go.",
    "Your dedication is paying off in big ways.",
    "You bring clarity when things feel chaotic.",
    "You have a warm heart and a bright spirit.",
    "You're full of great ideas and good intentions.",
    "Your optimism gives people hope.",
    "You have an authentic charm that's hard to match.",
    "You make others feel confident just by believing in them.",
    "Your voice and perspective matter.",
    "You're remarkably thoughtful in the little details.",
    "You have a fearless spirit when chasing goals.",
    "Your empathy makes you an extraordinary person.",
    "You bring good humor and good energy everywhere.",
    "You're capable of turning dreams into reality.",
    "Your friendship is a blessing.",
    "You have a steady mind and a kind heart.",
    "You make every group stronger just by being part of it.",
    "Your wisdom beyond your years shows often.",
    "You're shining brighter than you realize.",
    "Your support means the world to people around you.",
    "You have a creative spark that stands out.",
    "You bring warmth and sincerity into every chat.",
    "You're growing stronger every single day.",
    "Your upbeat spirit is a gift.",
    "You have a rare blend of kindness and strength.",
    "You make people feel appreciated and seen.",
    "Your good nature makes life brighter.",
    "You're always bringing something great to the moment.",
    "Your vision and ambition are inspiring.",
    "You have a heart that cares deeply.",
    "You turn ordinary chats into fun conversations.",
    "Your poise under pressure is admirable.",
    "You're making waves in your own quiet, powerful way.",
    "Your generosity makes people smile.",
    "You have a sharp wit and a warm soul.",
    "You're an unforgettable presence.",
    "Your perseverance is something to be proud of.",
    "You make people feel lucky to know you.",
    "Your light is unmistakable.",
    "You have an encouraging word whenever someone needs it.",
    "You're brimming with talent and potential.",
    "Your loyalty and kindness set a high bar.",
    "You bring joy, humor, and heart wherever you go.",
    "You're one of a kind in the best way possible.",
    "Your positive mindset is inspiring.",
    "You have a great spirit that lifts everyone up.",
    "You make being here so much better.",
    "Your greatness is already in motion.",
    "You're truly appreciated more than you know!"
];

let lastComplimentIndex = -1;

function getBotBannerTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatComplimentBanner(targetNumber, complimentText) {
    const brand = getBotBannerTitle();
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐓𝐨   : @${targetNumber}
✩ 𝐍𝐨𝐭𝐞 : ${complimentText}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function formatNoticeBanner(noticeText) {
    const brand = getBotBannerTitle();
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┗━━━━━━━━━━━━━❥❥❥

✩ ${noticeText}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function pickCompliment() {
    let index = Math.floor(Math.random() * COMPLIMENTS.length);
    if (COMPLIMENTS.length > 1 && index === lastComplimentIndex) {
        index = (index + 1 + Math.floor(Math.random() * (COMPLIMENTS.length - 1))) % COMPLIMENTS.length;
    }
    lastComplimentIndex = index;
    return COMPLIMENTS[index];
}

function resolveTargetUser(message) {
    const m = message?.message || {};
    const ctxInfo =
        m.extendedTextMessage?.contextInfo ||
        m.imageMessage?.contextInfo ||
        m.videoMessage?.contextInfo ||
        {};

    const mentionedList = Array.isArray(ctxInfo.mentionedJid) ? ctxInfo.mentionedJid : [];
    const rawTarget = mentionedList[0] || ctxInfo.participant || '';
    return typeof rawTarget === 'string' ? rawTarget.trim() : '';
}

function extractDisplayNumber(jid) {
    const beforeAt = String(jid || '').split('@')[0] || '';
    return beforeAt.includes(':') ? beforeAt.split(':')[0] : beforeAt;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- Main Command Handler ---
async function complimentCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) {
            console.log('[COMPLIMENT] Invalid sock, message, or chatId:', { chatId, hasMessage: Boolean(message) });
            return;
        }

        const userToCompliment = resolveTargetUser(message);

        if (!userToCompliment) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatNoticeBanner('𝐌𝐞𝐧𝐭𝐢𝐨𝐧 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐬𝐨𝐦𝐞𝐨𝐧𝐞 𝐭𝐨 𝐜𝐨𝐦𝐩𝐥𝐢𝐦𝐞𝐧𝐭 𝐭𝐡𝐞𝐦!')
                },
                { quoted: message }
            );
            return;
        }

        const compliment = pickCompliment();
        const targetNumber = extractDisplayNumber(userToCompliment);

        // Add delay to avoid rate limiting
        await sleep(1000);

        await sock.sendMessage(
            chatId,
            {
                text: formatComplimentBanner(targetNumber, compliment),
                mentions: [userToCompliment]
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[COMPLIMENT] Error in compliment command:', error?.message || error);
        if (error?.data === 429 || error?.output?.statusCode === 429) {
            await sleep(2000);
            try {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatNoticeBanner('𝐑𝐚𝐭𝐞 𝐥𝐢𝐦𝐢𝐭𝐞𝐝 · 𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐢𝐧 𝐚 𝐟𝐞𝐰 𝐬𝐞𝐜𝐨𝐧𝐝𝐬.')
                    },
                    { quoted: message }
                );
            } catch (retryError) {
                console.error('[COMPLIMENT] Error sending retry message:', retryError?.message || retryError);
            }
        } else {
            try {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatNoticeBanner('❌ 𝐄𝐫𝐫𝐨𝐫 𝐬𝐞𝐧𝐝𝐢𝐧𝐠 𝐜𝐨𝐦𝐩𝐥𝐢𝐦𝐞𝐧𝐭.')
                    },
                    { quoted: message }
                );
            } catch (sendError) {
                console.error('[COMPLIMENT] Error sending error message:', sendError?.message || sendError);
            }
        }
    }
}

module.exports = { complimentCommand };
