const fetch = require('node-fetch');

function formatStupidBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

async function stupidCommand(sock, chatId, quotedMsg, mentionedJid, sender, args) {
    try {
        // Determine the target user
        const who =
            quotedMsg?.sender ||
            quotedMsg?.participant ||
            (Array.isArray(mentionedJid) && mentionedJid[0]) ||
            sender;

        // Get the text for the stupid card
        const cardText = Array.isArray(args) && args.length > 0
            ? args.join(' ').trim()
            : 'im stupid';

        // Get the profile picture URL
        let avatarUrl;
        try {
            avatarUrl = await sock.profilePictureUrl(who, 'image');
        } catch (error) {
            console.error('[STUPID] Error fetching profile picture:', error?.message || error);
            avatarUrl = 'https://telegra.ph/file/24fa902ead26340f3df2c.png';
        }

        // Fetch the stupid card from the API
        const apiUrl = `https://some-random-api.com/canvas/misc/its-so-stupid?avatar=${encodeURIComponent(avatarUrl)}&dog=${encodeURIComponent(cardText)}`;
        const response = await fetch(apiUrl);

        if (!response.ok) {
            throw new Error(`API responded with status: ${response.status}`);
        }

        const imageBuffer = await response.buffer();

        await sock.sendMessage(chatId, {
            image: imageBuffer,
            caption: formatStupidBanner([
                `𝐓𝐚𝐫𝐠𝐞𝐭 : @${String(who || '').split('@')[0]}`,
                `𝐓𝐞𝐱𝐭   : ${cardText}`,
                '𝐁𝐲     : 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃'
            ]),
            mentions: who ? [who] : []
        });
    } catch (error) {
        console.error('[STUPID] Error in stupid command:', error);
        await sock.sendMessage(chatId, {
            text: formatStupidBanner([
                '❌ 𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐠𝐞𝐧𝐞𝐫𝐚𝐭𝐞 𝐭𝐡𝐞 𝐬𝐭𝐮𝐩𝐢𝐝 𝐜𝐚𝐫𝐝.',
                '𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫!'
            ])
        });
    }
}

module.exports = { stupidCommand };
