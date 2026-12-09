/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/commandReact.js
 * Description : Reacts with an hourglass while a command runs, then switches
 *               to a context-matched emoji once completed.
 * ============================================================================ */

const COMMAND_EMOJI_MAP = [
    { match: (c) => c.startsWith('.bc') || c.startsWith('.broadcast'), emoji: '📣' },
    { match: (c) => c.startsWith('.history'), emoji: '📜' },
    { match: (c) => c.startsWith('.yvideo') || c.startsWith('.video') || c.startsWith('.ytmp4') || c.startsWith('.tiktok') || c.startsWith('.tt') || c.startsWith('.instagram') || c.startsWith('.insta') || c.startsWith('.ig') || c.startsWith('.fb') || c.startsWith('.facebook'), emoji: '🎬' },
    { match: (c) => c.startsWith('.toaudio') || c.startsWith('.play') || c.startsWith('.song') || c.startsWith('.music') || c.startsWith('.spotify') || c.startsWith('.mp3') || c.startsWith('.ytmp3'), emoji: '🎵' },
    { match: (c) => c.startsWith('.audiosticker') || c.startsWith('.asticker') || c.startsWith('.sticker') || c === '.s' || c.startsWith('.simage') || c.startsWith('.crop') || c.startsWith('.blur') || c.startsWith('.take') || c.startsWith('.steal') || c.startsWith('.emojimix') || c.startsWith('.removebg') || c.startsWith('.remini'), emoji: '🎨' },
    { match: (c) => c.startsWith('.save') || c.startsWith('.savestatus'), emoji: '📥' },
    { match: (c) => c.startsWith('.vcf') || c.startsWith('.contact'), emoji: '📇' },
    { match: (c) => c.startsWith('.ban') || c.startsWith('.unban') || c.startsWith('.kick') || c.startsWith('.mute') || c.startsWith('.unmute') || c.startsWith('.warn') || c.startsWith('.timeout') || c.startsWith('.untimeout') || c.startsWith('.promote') || c.startsWith('.demote') || c.startsWith('.antilink') || c.startsWith('.antitag') || c.startsWith('.antibadword'), emoji: '🛡️' },
    { match: (c) => c.startsWith('.gpt') || c.startsWith('.gemini') || c.startsWith('.imagine') || c.startsWith('.flux') || c.startsWith('.dalle') || c.startsWith('.sora') || c.startsWith('.tts') || c.startsWith('.lyrics'), emoji: '🤖' },
    { match: (c) => c.startsWith('.connect4') || c.startsWith('.c4') || c.startsWith('.aviator') || c.startsWith('.crash') || c.startsWith('.ttt') || c.startsWith('.tictactoe') || c.startsWith('.hangman') || c.startsWith('.trivia') || c.startsWith('.waifu') || c.startsWith('.roll'), emoji: '🎮' },
    { match: (c) => c.startsWith('.calc') || c.startsWith('.qr') || c.startsWith('.short') || c.startsWith('.weather') || c.startsWith('.news') || c.startsWith('.trt') || c.startsWith('.translate') || c.startsWith('.ss'), emoji: '🛠️' },
    { match: (c) => c.startsWith('.help') || c.startsWith('.menu') || c.startsWith('.newcmds') || c.startsWith('.new') || c.startsWith('.ping') || c.startsWith('.alive') || c.startsWith('.info') || c.startsWith('.settings') || c.startsWith('.mode'), emoji: '⚡' }
];

function getEmojiForCommand(userMessage = '') {
    const clean = String(userMessage || '').trim().toLowerCase();
    for (const item of COMMAND_EMOJI_MAP) {
        if (item.match(clean)) return item.emoji;
    }
    return '✅';
}

async function sendReaction(sock, message, emoji) {
    try {
        if (!sock || !message?.key?.remoteJid || !message?.key?.id) return;
        await sock.sendMessage(message.key.remoteJid, {
            react: {
                text: emoji,
                key: message.key
            }
        });
    } catch (_) {}
}

async function reactHourglass(sock, message) {
    await sendReaction(sock, message, '⏳');
}

async function reactCommandDone(sock, message, userMessage = '') {
    const emoji = getEmojiForCommand(userMessage);
    await sendReaction(sock, message, emoji);
}

module.exports = {
    getEmojiForCommand,
    reactHourglass,
    reactCommandDone
};
