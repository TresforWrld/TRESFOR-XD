/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/insult.js
 * Description : Sends playful roasts/insults (58 lines) to mentioned or
 *               quoted users in TRESFOR-XD banner style with rate-limit guards.
 * ============================================================================ */

const settings = require('../settings');

const insults = [
    "You're like a cloud. When you disappear, it's a beautiful day!",
    "You bring everyone so much joy when you leave the room!",
    "I'd agree with you, but then we'd both be wrong.",
    "You're not stupid; you just have bad luck thinking.",
    "Your secrets are always safe with me. I never even listen to them.",
    "You're proof that even evolution takes a break sometimes.",
    "You have something on your chin... no, the third one down.",
    "You're like a software update. Whenever I see you, I think, 'Do I really need this right now?'",
    "You bring everyone happiness... you know, when you leave.",
    "You're like a penny—two-faced and not worth much.",
    "You have something on your mind... oh wait, never mind.",
    "You're the reason they put directions on shampoo bottles.",
    "You're like a cloud. Always floating around with no real purpose.",
    "Your jokes are like expired milk—sour and hard to digest.",
    "You're like a candle in the wind... useless when things get tough.",
    "You have something unique—your ability to annoy everyone equally.",
    "You're like a Wi-Fi signal—always weak when needed most.",
    "You're proof that not everyone needs a filter to be unappealing.",
    "Your energy is like a black hole—it just sucks the life out of the room.",
    "You have the perfect face for radio.",
    "You're like a traffic jam—nobody wants you, but here you are.",
    "You're like a broken pencil—pointless.",
    "Your ideas are so original, I'm sure I've heard them all before.",
    "You're living proof that even mistakes can be productive.",
    "You're not lazy; you're just highly motivated to do nothing.",
    "Your brain's running Windows 95—slow and outdated.",
    "You're like a speed bump—nobody likes you, but everyone has to deal with you.",
    "You're like a cloud of mosquitoes—just irritating.",
    "You bring people together... to talk about how annoying you are.",
    "You move through life like Internet Explorer loading a 4K video.",
    "Even autocorrect gives up trying to spell your excuses.",
    "You have the dramatic timing of a dropped spoon at 3 AM.",
    "You're like a screen door on a submarine—a bold choice, zero utility.",
    "Your confidence is inspiring, especially considering the evidence.",
    "You're like a calendar from 2012—completely out of touch with today.",
    "If common sense were currency, you'd be begging for spare change.",
    "You're like a pop-up ad nobody asked for and everyone tries to close.",
    "Your memory has the storage capacity of a wet receipt.",
    "You're like an alarm clock set for Saturday—pure betrayal.",
    "You give off 'reply-all to a 200-person email' energy.",
    "You're like a charger that only works at one exact angle.",
    "Your comeback took so long it missed the bus.",
    "You're like a group project member who vanishes until presentation day.",
    "Even GPS recalculates just to avoid your logic.",
    "You're like a spoiler without a warning—nobody asked for it.",
    "Your plans have more plot holes than a B-movie.",
    "You're like a printer out of cyan when you only want black text.",
    "You're proof that volume isn't the same as a point.",
    "You're like a browser tab with 47 videos playing at once—chaotic and loud.",
    "Your sense of direction could get lost in a hallway.",
    "You're like an unread terms-and-conditions agreement—nobody finishes you.",
    "You bring the intensity of a lukewarm bowl of cereal.",
    "You're like a '99% complete' download that freezes right at the end.",
    "If overthinking were an Olympic sport, you'd still trip on the starting line.",
    "You're like a spare key that doesn't fit any lock.",
    "Your hot takes are colder than left-over tea.",
    "You're like a notification badge that won't go away even after you read it.",
    "You've got the focus of a squirrel in a laser-pointer factory."
];

const lastInsultIndexByChat = new Map();

function formatInsultBanner(lines, headerTag = '🔥 𝐑𝐎𝐀𝐒𝐓 𝐀𝐋𝐄𝐑𝐓') {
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

function resolveJidString(raw) {
    if (!raw) return '';
    if (typeof raw === 'string') return raw.trim();
    if (typeof raw === 'object') {
        return String(raw.id || raw.jid || raw.lid || raw.phoneNumber || '').trim();
    }
    return String(raw).trim();
}

function extractUserNumber(jid) {
    const clean = resolveJidString(jid);
    if (!clean) return '';
    const beforeAt = clean.includes('@') ? clean.split('@')[0] : clean;
    return beforeAt.includes(':') ? beforeAt.split(':')[0] : beforeAt;
}

function pickRandomInsult(chatId) {
    const prevIndex = lastInsultIndexByChat.get(chatId);
    let idx = Math.floor(Math.random() * insults.length);
    if (insults.length > 1 && idx === prevIndex) {
        idx = (idx + 1 + Math.floor(Math.random() * (insults.length - 1))) % insults.length;
    }
    lastInsultIndexByChat.set(chatId, idx);
    return insults[idx];
}

async function insultCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) {
            console.log('[INSULT] Invalid sock, chatId, or message');
            return;
        }

        const contextInfo = message.message?.extendedTextMessage?.contextInfo;
        let userToInsult = '';

        // Check for mentioned users first
        if (Array.isArray(contextInfo?.mentionedJid) && contextInfo.mentionedJid.length > 0) {
            userToInsult = resolveJidString(contextInfo.mentionedJid[0]);
        }
        // Fallback to replied message author
        else if (contextInfo?.participant) {
            userToInsult = resolveJidString(contextInfo.participant);
        }

        if (!userToInsult) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatInsultBanner([
                        '⚠️ 𝐓𝐚𝐫𝐠𝐞𝐭 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐞𝐧𝐭𝐢𝐨𝐧 𝐬𝐨𝐦𝐞𝐨𝐧𝐞 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐭𝐡𝐞𝐢𝐫 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐭𝐨 𝐫𝐨𝐚𝐬𝐭 𝐭𝐡𝐞𝐦!'
                    ], '⚠️ 𝐈𝐍𝐒𝐔𝐋𝐓 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        const insult = pickRandomInsult(chatId);
        const mentionNumber = extractUserNumber(userToInsult) || 'user';

        // Small delay to help avoid rate limiting
        await new Promise((resolve) => setTimeout(resolve, 1000));

        await sock.sendMessage(
            chatId,
            {
                text: formatInsultBanner([
                    `𝐓𝐚𝐫𝐠𝐞𝐭 : @${mentionNumber}`,
                    insult,
                    '',
                    `𝐁𝐲     : ${botName}`
                ], '🔥 𝐑𝐎𝐀𝐒𝐓 𝐀𝐋𝐄𝐑𝐓'),
                mentions: [userToInsult]
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[INSULT] Error in insult command:', error?.message || error);
        if (error?.data === 429) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            try {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatInsultBanner([
                            '⏰ 𝐑𝐚𝐭𝐞 𝐋𝐢𝐦𝐢𝐭',
                            '𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐢𝐧 𝐚 𝐟𝐞𝐰 𝐬𝐞𝐜𝐨𝐧𝐝𝐬.'
                        ], '⚠️ 𝐈𝐍𝐒𝐔𝐋𝐓 𝐄𝐑𝐑𝐎𝐑')
                    },
                    { quoted: message }
                );
            } catch (retryError) {
                console.error('[INSULT] Error sending retry message:', retryError?.message || retryError);
            }
        } else {
            try {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatInsultBanner([
                            '❌ 𝐈𝐧𝐬𝐮𝐥𝐭 𝐅𝐚𝐢𝐥𝐞𝐝',
                            '𝐀𝐧 𝐞𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝 𝐰𝐡𝐢𝐥𝐞 𝐬𝐞𝐧𝐝𝐢𝐧𝐠 𝐭𝐡𝐞 𝐫𝐨𝐚𝐬𝐭.'
                        ], '⚠️ 𝐈𝐍𝐒𝐔𝐋𝐓 𝐄𝐑𝐑𝐎𝐑')
                    },
                    { quoted: message }
                );
            } catch (sendError) {
                console.error('[INSULT] Error sending error message:', sendError?.message || sendError);
            }
        }
    }
}

module.exports = { insultCommand };
