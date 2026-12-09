/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/add.js
 * Description : Adds new members to a WhatsApp group or community sub-group
 *               using a phone number or mentioned/quoted user.
 * ============================================================================ */

const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

function normalizePhoneToJid(rawInput) {
    const digits = String(rawInput || '').replace(/\D+/g, '');
    if (digits.length < 7 || digits.length > 15) return null;
    return `${digits}@s.whatsapp.net`;
}

async function addCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const prefix = settings?.prefix || '.';

        if (!chatId.endsWith('@g.us')) {
            await sock.sendMessage(
                chatId,
                {
                    text: `❌ This command can only be used inside a group or community chat.\n\nBrought to you by ANICADE Tech • ${brand}`
                },
                { quoted: message }
            );
            return;
        }

        const ctx = message.message?.extendedTextMessage?.contextInfo || {};
        const mentioned = Array.isArray(ctx.mentionedJid) ? ctx.mentionedJid : [];
        const quotedParticipant = ctx.participant ? [ctx.participant] : [];

        const argCandidates = (Array.isArray(args) ? args : [])
            .map((item) => normalizePhoneToJid(item))
            .filter(Boolean);

        const targets = [...new Set([...mentioned, ...quotedParticipant, ...argCandidates])];

        if (!targets.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: `⚠️ Usage: *${prefix}add <phone_number>* (e.g. *${prefix}add 260970000000*) or reply/mention a user.\n\nBrought to you by ANICADE Tech • ${brand}`
                },
                { quoted: message }
            );
            return;
        }

        const response = await sock.groupParticipantsUpdate(chatId, targets, 'add');
        const results = Array.isArray(response) ? response : [];

        const lines = targets.map((jid) => {
            const match = results.find((r) => r?.jid === jid || String(r?.jid || '').split('@')[0] === jid.split('@')[0]);
            const statusCode = Number(match?.status ?? 200);
            const phoneLabel = `@${jid.split('@')[0]}`;
            if (statusCode === 200) {
                return `✩ ✅ Added ${phoneLabel}`;
            }
            if (statusCode === 403) {
                return `✩ 🔒 ${phoneLabel} has privacy settings blocking direct adds`;
            }
            return `✩ ⚠️ Could not add ${phoneLabel} (status ${statusCode})`;
        });

        const text = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 👥 𝐌𝐄𝐌𝐁𝐄𝐑 𝐀𝐃𝐃
┗━━━━━━━━━━━━━❥❥❥

${lines.join('\n')}
✩ 𝐓𝐢𝐦𝐞 : ${formatCatTime()}

✩ Brought to you by ANICADE Tech

🚘 ❄️🌹${brand}🌹❄️
`.trim();

        await sock.sendMessage(
            chatId,
            { text, mentions: targets },
            { quoted: message }
        );
    } catch (err) {
        console.error('[ADD] Error adding group participant:', err?.message || err);
        await sock.sendMessage(
            chatId,
            {
                text: '❌ Failed to add member. Make sure the bot is a group admin and the number/user is valid.'
            },
            { quoted: message }
        );
    }
}

module.exports = addCommand;
