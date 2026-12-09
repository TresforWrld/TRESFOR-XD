/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/tresforLink.js
 * Description : Independent panel/console QR & pairing-code session helper
 *               with custom TRESFOR-XD connection messages.
 * ============================================================================ */

const settings = require('../settings');

function getBrandName() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function getOwnerName() {
    return settings?.botOwner || 'TresforWrld';
}

function buildLinkedWelcomeMessage(sock) {
    const brand = getBrandName();
    const owner = getOwnerName();
    const botJid = sock?.user?.id || '';
    const botNumber = botJid ? botJid.split('@')[0].split(':')[0] : 'Connected';

    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ✅ 𝐒𝐄𝐒𝐒𝐈𝐎𝐍 𝐋𝐈𝐍𝐊𝐄𝐃
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐁𝐨𝐭      : ${brand}
✩ 𝐎𝐰𝐧𝐞𝐫     : ${owner}
✩ 𝐀𝐜𝐜𝐨𝐮𝐧𝐭  : +${botNumber}
✩ 𝐌𝐨𝐝𝐞      : Independent Panel / Console Session
✩ 𝐒𝐭𝐚𝐭𝐮𝐬    : 🟢 Online & Ready

✩ Brought to you by ANICADE Tech

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

async function sendTresforLinkedNotice(sock, targetJid = '') {
    try {
        if (!sock) return;
        const recipient = targetJid || sock?.user?.id;
        if (!recipient) return;

        await sock.sendMessage(recipient, {
            text: buildLinkedWelcomeMessage(sock)
        });
    } catch (err) {
        console.error('[TRESFOR-LINK] Failed sending linked notice:', err?.message || err);
    }
}

async function attachIndependentLinking(sock, { phoneNumber = '', printQrInConsole = true } = {}) {
    if (!sock) return;

    // Request pairing code directly in console/panel if a phone number is supplied
    if (phoneNumber && typeof sock.requestPairingCode === 'function') {
        const cleanNum = String(phoneNumber).replace(/\D+/g, '');
        if (cleanNum && !sock.authState?.creds?.registered) {
            try {
                const code = await sock.requestPairingCode(cleanNum);
                console.log(`[TRESFOR-XD] Panel Pairing Code for +${cleanNum}: ${code}`);
            } catch (err) {
                console.error('[TRESFOR-XD] Pairing code error:', err?.message || err);
            }
        }
    }

    if (printQrInConsole) {
        console.log(`[TRESFOR-XD] Independent session ready. Scan QR or pair via console/panel.`);
    }
}

module.exports = {
    buildLinkedWelcomeMessage,
    sendTresforLinkedNotice,
    attachIndependentLinking
};
