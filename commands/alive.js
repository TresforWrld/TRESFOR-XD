const settings = require("../settings");

async function aliveCommand(sock, chatId, message) {
    try {
        const message1 = `
╭━━〔 𝗧𝗥𝗘𝗦𝗙𝗢𝗥-𝗫𝗗 〕━━╮
┃
┃  🤖 𝗕𝗢𝗧 𝗜𝗦 𝗔𝗖𝗧𝗜𝗩𝗘!
┃
┃  ◈ 𝗩𝗘𝗥𝗦𝗜𝗢𝗡: ${settings.version}
┃  ◈ 𝗦𝗧𝗔𝗧𝗨𝗦: 𝗢𝗡𝗟𝗜𝗡𝗘
┃  ◈ 𝗠𝗢𝗗𝗘: 𝗣𝗨𝗕𝗟𝗜𝗖
┃
╰━━━━━━━━━━━━━━━━━━╯

╭━━〔 🌟 𝗙𝗘𝗔𝗧𝗨𝗥𝗘𝗦 〕━━╮
┃
┃  ◈ Group Management
┃  ◈ Antilink Protection
┃  ◈ Fun Commands
┃  ◈ And more!
┃
╰━━━━━━━━━━━━━━━━━━╯

╭━━〔 📢 𝗔𝗡𝗡𝗢𝗨𝗡𝗖𝗘𝗠𝗘𝗡𝗧 〕━━╮
┃
┃  🚀 𝗥𝗜𝗧𝗔-𝗠𝗗
┃
┃  Something new is on the horizon!
┃  Stay tuned for RITA-MD.
┃
╰━━━━━━━━━━━━━━━━━━╯

╭━━〔 𝗦𝗬𝗦𝗧𝗘𝗠 〕━━╮
┃
┃  ◈ 𝗕𝗢𝗧: 𝗧𝗥𝗘𝗦𝗙𝗢𝗥-𝗫𝗗
┃  ◈ 𝗣𝗢𝗪𝗘𝗥𝗘𝗗 𝗕𝗬: 𝗔𝗡𝗜𝗖𝗔𝗗𝗘™ 𝗧𝗘𝗖𝗛
┃
╰━━━━━━━━━━━━━━━━━━╯

       Type *.menu* for full command list.
`.trim();

        await sock.sendMessage(chatId, {
            text: message1,
            contextInfo: {
                forwardingScore: 999,
                isForwarded: true,
                forwardedNewsletterMessageInfo: {
                    newsletterJid: '',
                    newsletterName: 'TRESFOR-XD',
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