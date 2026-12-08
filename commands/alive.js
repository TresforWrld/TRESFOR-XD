const settings = require("../settings");

async function aliveCommand(sock, chatId, message) {
    try {
        const now = new Date();
        const updatedTime = now.toLocaleString('en-GB', {
            day: '2-digit',
            month: '2-digit',
            year: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        }).replace(',', ' -');

        const message1 = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

✩ Name    : ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
✩ Type    : Multi-Session WhatsApp Bot
✩ Version : ${settings.version}
✩ Rating  : ★★★★★
✩ Status  : 🟢 Online 24/7
✩ Updated : ${updatedTime}
✩ Deploy  : https://anicadetech.xyz/bots

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();

        await sock.sendMessage(chatId, {
            text: message1,
            contextInfo: {
                forwardingScore: 999,
                isForwarded: true,
                forwardedNewsletterMessageInfo: {
                    newsletterJid: '',
                    newsletterName: '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃',
                    serverMessageId: -1
                }
            }
        }, { quoted: message });

    } catch (error) {
        console.error('Error in alive command:', error);

        await sock.sendMessage(
            chatId,
            { text: 'Bot is alive and running!' },
            { quoted: message }
        );
    }
}

module.exports = aliveCommand;
