const gTTS = require('gtts');
const fs = require('fs');
const path = require('path');

function formatTtsBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

async function ttsCommand(sock, chatId, text, message, language = 'en') {
    if (!text || !String(text).trim()) {
        await sock.sendMessage(chatId, {
            text: formatTtsBanner([
                '𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐭𝐡𝐞 𝐭𝐞𝐱𝐭 𝐟𝐨𝐫 𝐓𝐓𝐒 𝐜𝐨𝐧𝐯𝐞𝐫𝐬𝐢𝐨𝐧.',
                '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : .𝐭𝐭𝐬 𝐇𝐞𝐥𝐥𝐨 𝐟𝐫𝐨𝐦 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃'
            ])
        }, { quoted: message });
        return;
    }

    const cleanText = String(text).trim();
    const assetsDir = path.join(__dirname, '..', 'assets');
    if (!fs.existsSync(assetsDir)) {
        fs.mkdirSync(assetsDir, { recursive: true });
    }

    const fileName = `tts-${Date.now()}.mp3`;
    const filePath = path.join(assetsDir, fileName);

    const gtts = new gTTS(cleanText, language);
    gtts.save(filePath, async function (err) {
        if (err) {
            console.error('[TTS] Error generating audio:', err?.message || err);
            await sock.sendMessage(chatId, {
                text: formatTtsBanner(['❌ 𝐄𝐫𝐫𝐨𝐫 𝐠𝐞𝐧𝐞𝐫𝐚𝐭𝐢𝐧𝐠 𝐓𝐓𝐒 𝐚𝐮𝐝𝐢𝐨.'])
            }, { quoted: message });
            return;
        }

        try {
            await sock.sendMessage(chatId, {
                audio: { url: filePath },
                mimetype: 'audio/mpeg'
            }, { quoted: message });
        } catch (sendErr) {
            console.error('[TTS] Error sending audio:', sendErr?.message || sendErr);
        } finally {
            setTimeout(() => {
                try {
                    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
                } catch (_) {
                    // Ignore cleanup error
                }
            }, 1500);
        }
    });
}

module.exports = ttsCommand;
