/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/tresforLink.js
 * Description : Independent panel/console linking & session helper for
 *               TRESFOR-XD on KataBump / Node.js hosting.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { DisconnectReason } = require('@whiskeysockets/baileys');
const settings = require('../settings');

function getBrandName() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function getOwnerName() {
    return settings?.botOwner || 'TresforWrld';
}

function normalizePhoneNumber(phoneNumber = '') {
    return String(phoneNumber || '').replace(/\D+/g, '');
}

function clearSessionFolder(sessionDir) {
    try {
        if (!sessionDir) return false;
        const resolved = path.resolve(sessionDir);
        if (fs.existsSync(resolved)) {
            fs.rmSync(resolved, { recursive: true, force: true });
            console.log(`[TRESFOR-LINK] Cleared session folder: ${resolved}`);
            return true;
        }
    } catch (err) {
        console.error('[SESSION] Error deleting session:', err?.message || err);
    }
    return false;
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
✩ 𝐇𝐨𝐬𝐭      : KataBump Panel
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

/**
 * Attaches independent console/panel pairing-code and connection lifecycle
 * handling to a Baileys socket instance.
 */
function attachTresforLinking(sock, {
    phoneNumber = '',
    sessionDir = path.join(process.cwd(), 'session'),
    onRestart = null,
    sendWelcomeOnOpen = true
} = {}) {
    if (!sock || !sock.ev) return;

    const cleanPhone = normalizePhoneNumber(phoneNumber);
    let pairingRequested = false;

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update || {};

        // Trigger pairing code once QR handshake starts and number is not yet registered
        if (qr && cleanPhone && !sock.authState?.creds?.registered && !pairingRequested) {
            pairingRequested = true;
            try {
                const code = await sock.requestPairingCode(cleanPhone);
                console.log(`[TRESFOR-XD] Pairing code for +${cleanPhone}: ${code}`);
                console.log(`[TRESFOR-XD] Enter this code on WhatsApp: Linked Devices -> Link with phone number`);
            } catch (err) {
                pairingRequested = false;
                console.error('[TRESFOR-XD] Failed to request pairing code:', err?.message || err);
            }
        }

        if (connection === 'open') {
            pairingRequested = false;
            console.log(`[TRESFOR-XD] Connected to WhatsApp (${getBrandName()})`);
            if (sendWelcomeOnOpen) {
                await sendTresforLinkedNotice(sock);
            }
        }

        if (connection === 'close') {
            pairingRequested = false;
            const statusCode =
                lastDisconnect?.error?.output?.statusCode ||
                lastDisconnect?.error?.data?.statusCode;
            const errMsg = lastDisconnect?.error?.message || 'Connection Failure';

            console.log(`Connection closed due to Error: ${errMsg} (code=${statusCode || 'unknown'})`);

            // Code 515 (restartRequired) is normal right after pairing; reconnect immediately
            if (statusCode === DisconnectReason.restartRequired || statusCode === 515) {
                if (typeof onRestart === 'function') {
                    setTimeout(() => onRestart(), 1000);
                }
                return;
            }

            // Code 401 (loggedOut): remove invalid session so a fresh link can occur
            if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
                clearSessionFolder(sessionDir);
                if (typeof onRestart === 'function') {
                    setTimeout(() => onRestart(), 2000);
                }
                return;
            }

            // If pairing failed with 405 before registration finished, wipe partial session
            if (statusCode === 405 && !sock.authState?.creds?.registered) {
                clearSessionFolder(sessionDir);
            }

            if (typeof onRestart === 'function') {
                setTimeout(() => onRestart(), 4000);
            }
        }
    });
}

module.exports = {
    getBrandName,
    getOwnerName,
    normalizePhoneNumber,
    clearSessionFolder,
    buildLinkedWelcomeMessage,
    sendTresforLinkedNotice,
    attachTresforLinking
};
