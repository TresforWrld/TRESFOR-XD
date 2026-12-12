/* TRESFOR-XD | commands/getpp.js - .getpp (reply to or mention a user) */
const axios = require('axios');
const { formatError } = require('../lib/uiFormat');

const num = (j) => String(j || '').split('@')[0].split(':')[0];

// A user can appear as a LID or a phone JID; try every form we can find.
async function jidForms(sock, chatId, target) {
    const forms = new Set([`${num(target)}@${String(target).split('@')[1]}`]);
    if (chatId.endsWith('@g.us')) {
        try {
            const meta = await sock.groupMetadata(chatId);
            const p = (meta.participants || []).find((x) =>
                [x.id, x.lid, x.phoneNumber].some((v) => v && num(v) === num(target)));
            for (const v of [p?.phoneNumber, p?.id, p?.lid]) if (v) forms.add(v);
        } catch (_) {}
    }
    return [...forms];
}

async function getppCommand(sock, chatId, message) {
    try {
        const ctx = message.message?.extendedTextMessage?.contextInfo;
        const target = ctx?.mentionedJid?.[0] || ctx?.participant;
        if (!target) {
            await sock.sendMessage(chatId, { text: formatError('USER REQUIRED', 'Reply to a message or mention someone with *.getpp*') }, { quoted: message });
            return;
        }

        let url = null;
        for (const jid of await jidForms(sock, chatId, target)) {
            try {
                url = await sock.profilePictureUrl(jid, 'image');
                if (url) break;
            } catch (_) {}
        }
        if (!url) {
            await sock.sendMessage(chatId, { text: formatError('NO PROFILE PICTURE', 'This user has no profile picture, or their privacy settings hide it.') }, { quoted: message });
            return;
        }

        const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 20000 });
        await sock.sendMessage(chatId, { image: Buffer.from(res.data), caption: '🖼️ PROFILE PICTURE' }, { quoted: message });
    } catch (err) {
        console.error('[GETPP] Error:', err?.message || err);
        await sock.sendMessage(chatId, { text: formatError('GETPP ERROR', 'Could not fetch that profile picture.') }, { quoted: message });
    }
}

module.exports = getppCommand;
