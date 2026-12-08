const axios = require('axios');
const { channelInfo } = require('../lib/messageConfig');

const SPICY_ROASTS = [
    "𝐓𝐨𝐨 𝐥𝐨𝐮𝐝, 𝐧𝐨 𝐛𝐚𝐜𝐤𝐮𝐩 — 𝐬𝐞𝐧𝐭 𝐬𝐭𝐫𝐚𝐢𝐠𝐡𝐭 𝐭𝐨 𝐭𝐡𝐞 𝐥𝐨𝐛𝐛𝐲. 💀🔥",
    "𝐓𝐚𝐥𝐤𝐞𝐝 𝐛𝐢𝐠 𝐠𝐚𝐦𝐞 𝐚𝐧𝐝 𝐬𝐭𝐢𝐥𝐥 𝐠𝐨𝐭 𝐟𝐨𝐥𝐝𝐞𝐝 𝐢𝐧 𝟒𝐊. ⚰️😈",
    "𝐁𝐫𝐨 𝐭𝐫𝐢𝐞𝐝 𝐢𝐭 𝐚𝐧𝐝 𝐢𝐦𝐦𝐞𝐝𝐢𝐚𝐭𝐞𝐥𝐲 𝐫𝐞𝐠𝐫𝐞𝐭𝐭𝐞𝐝 𝐨𝐩𝐞𝐧𝐢𝐧𝐠 𝐜𝐡𝐚𝐭. 🌶️💀",
    "𝐃𝐞𝐥𝐞𝐭𝐞𝐝 𝐟𝐫𝐨𝐦 𝐭𝐡𝐞 𝐭𝐢𝐦𝐞𝐥𝐢𝐧𝐞 — 𝐛𝐞𝐭𝐭𝐞𝐫 𝐥𝐮𝐜𝐤 𝐧𝐞𝐱𝐭 𝐥𝐢𝐟𝐞. 🪦⚡"
];

function formatWastedCaption(targetNumber, roastLine) {
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐖𝐚𝐬𝐭𝐞𝐝 : @${targetNumber} 💀
✩ 𝐂𝐚𝐮𝐬𝐞  : ${roastLine}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function formatWastedNotice(noticeText) {
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

✩ ${noticeText}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

async function wastedCommand(sock, chatId, message) {
    let userToWaste;

    // Check for mentioned users
    if (message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length > 0) {
        userToWaste = message.message.extendedTextMessage.contextInfo.mentionedJid[0];
    }
    // Check for replied message
    else if (message.message?.extendedTextMessage?.contextInfo?.participant) {
        userToWaste = message.message.extendedTextMessage.contextInfo.participant;
    }

    if (!userToWaste) {
        await sock.sendMessage(chatId, {
            text: formatWastedNotice('𝐌𝐞𝐧𝐭𝐢𝐨𝐧 𝐬𝐨𝐦𝐞𝐨𝐧𝐞 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐭𝐡𝐞𝐢𝐫 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐭𝐨 𝐰𝐚𝐬𝐭𝐞 𝐭𝐡𝐞𝐦!'),
            ...channelInfo
        }, { quoted: message });
        return;
    }

    try {
        // Get user's profile picture
        let profilePic;
        try {
            profilePic = await sock.profilePictureUrl(userToWaste, 'image');
        } catch {
            profilePic = 'https://i.imgur.com/2wzGhpF.jpeg'; // Default image if no profile pic
        }

        // Get the wasted effect image
        const wastedResponse = await axios.get(
            `https://some-random-api.com/canvas/overlay/wasted?avatar=${encodeURIComponent(profilePic)}`,
            { responseType: 'arraybuffer' }
        );

        const roastLine = SPICY_ROASTS[Math.floor(Math.random() * SPICY_ROASTS.length)];

        // Send the wasted image
        await sock.sendMessage(chatId, {
            image: Buffer.from(wastedResponse.data),
            caption: formatWastedCaption(userToWaste.split('@')[0], roastLine),
            mentions: [userToWaste],
            ...channelInfo
        });

    } catch (error) {
        console.error('Error in wasted command:', error);
        await sock.sendMessage(chatId, {
            text: formatWastedNotice('❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐜𝐫𝐞𝐚𝐭𝐞 𝐰𝐚𝐬𝐭𝐞𝐝 𝐢𝐦𝐚𝐠𝐞! 𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'),
            ...channelInfo
        }, { quoted: message });
    }
}

module.exports = wastedCommand;
