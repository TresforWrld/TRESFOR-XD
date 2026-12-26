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

        let commandCount = '486';
        let runtime = '0h 0m 0s';
        try {
            const help = require('./help');
            commandCount = help.getMenuSections(settings.prefix || '.')
                .reduce((sum, sec) => sum + sec.commands.length, 0);
            runtime = help.formatRuntime();
        } catch (_) {}

        const message1 = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

✩ Owner    : ${settings.botOwner || 'Tresfor Wrld'}
✩ Commands : ${commandCount}
✩ Runtime  : ${runtime}
✩ Prefix   : ${settings.prefix || '.'}
✩ Mode     : Public
✩ Version  : ${settings.version}
✩ Status   : 🟢 Online 24/7
✩ Deploy   : anicadetech.web.app/bots
✩ Powered  : ANICADE™ TECH
✩ Updated  : ${updatedTime}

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
