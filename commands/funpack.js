/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/funpack.js
 * Description : Playful group fun commands (.roast and .flip) with CAT
 *               timestamps and ANICADE Tech footer.
 * ============================================================================ */

const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

const ROASTS = [
    'You bring everyone together—mostly to ask what you just said.',
    'Even your Wi-Fi takes a deep breath before loading your messages.',
    'You have main-character energy in a tutorial level.',
    'Your typing speed is faster than your plan—and both are wild.',
    'If overthinking was a sport, you would still forget to show up for the medal.'
];

function getTargetTag(message) {
    const mentioned = message?.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    const quotedParticipant = message?.message?.extendedTextMessage?.contextInfo?.participant;
    const sender = message?.key?.participant || message?.key?.remoteJid || '';
    const target = mentioned[0] || quotedParticipant || sender;
    return {
        jid: target,
        tag: target ? `@${target.split('@')[0]}` : 'Friend'
    };
}

async function roastCommand(sock, chatId, message) {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const { jid, tag } = getTargetTag(message);
    const line = ROASTS[Math.floor(Math.random() * ROASTS.length)];

    const text = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🔥 𝐏𝐋𝐀𝐘𝐅𝐔𝐋 𝐑𝐎𝐀𝐒𝐓
┗━━━━━━━━━━━━━❥❥❥

✩ Target : ${tag}
✩ Roast  : ${line}
✩ Time   : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim();

    await sock.sendMessage(chatId, { text, mentions: jid ? [jid] : [] }, { quoted: message });
}

async function flipCommand(sock, chatId, message) {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const outcome = Math.random() < 0.5 ? '🪙 𝐇𝐄𝐀𝐃𝐒' : '💿 𝐓𝐀𝐈𝐋𝐒';

    const text = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🪙 𝐂𝐎𝐈𝐍 𝐅𝐋𝐈𝐏
┗━━━━━━━━━━━━━❥❥❥

✩ Result : ${outcome}
✩ Time   : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim();

    await sock.sendMessage(chatId, { text }, { quoted: message });
}

module.exports = { roastCommand, flipCommand };
