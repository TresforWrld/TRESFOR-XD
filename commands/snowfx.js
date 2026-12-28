/* TRESFOR-XD .snowfx — toggle the snowfall effect on bot responses
 * (groups and private DMs). */
const { readState, writeState } = require('../lib/snowfx');

async function snowfxCommand(sock, chatId, message, args) {
    const sub = String(args || '').trim().toLowerCase();
    if (sub === 'on' || sub === 'off') {
        const enable = sub === 'on';
        const saved = writeState(enable);
        await sock.sendMessage(chatId, {
            text: saved
                ? `❄️ Snowfx is now *${enable ? 'ON' : 'OFF'}*.${enable ? '\nSnowflakes will fall when the bot responds, in groups and private chats.' : ''}`
                : '❌ Failed to save snowfx state.'
        }, { quoted: message });
        return;
    }
    const state = readState();
    await sock.sendMessage(chatId, {
        text: `❄️ Snowfx is currently *${state.enabled ? 'ON' : 'OFF'}*.\nUse *.snowfx on* or *.snowfx off*.`
    }, { quoted: message });
}

module.exports = { snowfxCommand };
