/* TRESFOR-XD .snowfx — toggle the confetti 2027 effect on bot responses
 * (groups and private DMs). */
const { readState, writeState } = require('../lib/snowfx');

async function snowfxCommand(sock, chatId, message, args) {
    const sub = String(args || '').trim().toLowerCase();
    if (sub === 'on' || sub === 'off') {
        const enable = sub === 'on';
        const saved = writeState(enable);
        await sock.sendMessage(chatId, {
            text: saved
                ? `🎉 Confetti 2027 is now *${enable ? 'ON' : 'OFF'}*.${enable ? '\nConfetti 2027 emojis will be added inside bot responses, in groups and private chats.' : ''}`
                : '❌ Failed to save confetti state.'
        }, { quoted: message });
        return;
    }
    const state = readState();
    await sock.sendMessage(chatId, {
        text: `🎉 Confetti 2027 is currently *${state.enabled ? 'ON' : 'OFF'}*.\nUse *.snowfx on* or *.snowfx off*.`
    }, { quoted: message });
}

module.exports = { snowfxCommand };
