/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/owner.js
 * Description : Sends the bot owner's WhatsApp vCard contact details for
 *               TRESFOR-XD with sanitized phone/WAID formatting.
 * ============================================================================ */

const settings = require('../settings');

function sanitizePhoneNumber(rawNumber) {
    return String(rawNumber || '').replace(/[^0-9]/g, '').trim();
}

function buildOwnerVCard(ownerName, cleanNumber) {
    const safeName = String(ownerName || 'Tresfor Wrld').replace(/[\r\n;]+/g, ' ').trim();
    const waid = cleanNumber || '0000000000';
    const intlPhone = cleanNumber ? `+${cleanNumber}` : '+0000000000';

    return [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${safeName}`,
        `ORG:${settings.botName || 'TRESFOR-XD'}`,
        `TEL;type=CELL;type=VOICE;waid=${waid}:${intlPhone}`,
        'END:VCARD'
    ].join('\n');
}

async function ownerCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const ownerName = settings.botOwner || 'Tresfor Wrld';
    const cleanNumber = sanitizePhoneNumber(settings.ownerNumber);

    try {
        if (!sock || !chatId) return;

        if (!cleanNumber) {
            await sock.sendMessage(
                chatId,
                {
                    text: [
                        '┏━━━━━━━━━━━━━❥❥❥',
                        '┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️',
                        '┃ ⚠️ 𝐎𝐖𝐍𝐄𝐑 𝐈𝐍𝐅𝐎',
                        '┗━━━━━━━━━━━━━❥❥❥',
                        '',
                        '✩ 𝐎𝐰𝐧𝐞𝐫 𝐧𝐮𝐦𝐛𝐞𝐫 𝐢𝐬 𝐧𝐨𝐭 𝐜𝐨𝐧𝐟𝐢𝐠𝐮𝐫𝐞𝐝 𝐢𝐧 *𝐬𝐞𝐭𝐭𝐢𝐧𝐠𝐬.𝐣𝐬*.',
                        `✩ 𝐁𝐨𝐭 : ${botName}`,
                        '',
                        '🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️'
                    ].join('\n')
                },
                message ? { quoted: message } : undefined
            );
            return;
        }

        const vcard = buildOwnerVCard(ownerName, cleanNumber);

        await sock.sendMessage(
            chatId,
            {
                contacts: {
                    displayName: ownerName,
                    contacts: [{ vcard }]
                }
            },
            message ? { quoted: message } : undefined
        );
    } catch (error) {
        console.error('[OWNER] Error in owner command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: [
                        '┏━━━━━━━━━━━━━❥❥❥',
                        '┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️',
                        '┃ ⚠️ 𝐎𝐖𝐍𝐄𝐑 𝐄𝐑𝐑𝐎𝐑',
                        '┗━━━━━━━━━━━━━❥❥❥',
                        '',
                        '✩ ❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐬𝐞𝐧𝐝 𝐨𝐰𝐧𝐞𝐫 𝐜𝐨𝐧𝐭𝐚𝐜𝐭.',
                        '',
                        '🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️'
                    ].join('\n')
                },
                message ? { quoted: message } : undefined
            );
        } catch (sendErr) {
            console.error('[OWNER] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = ownerCommand;
