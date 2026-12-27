/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/ship.js
 * Description : Randomly pairs two distinct group members and sends the
 *               NEW COUPLE card. Mentions are resolved to phone JIDs so
 *               WhatsApp renders member names instead of raw @lid numbers;
 *               each mention sits on its own line so the 22-column frame
 *               never wraps a mention token. The socket wrapper applies
 *               the universal Unicode frame + footer.
 * ============================================================================ */

const settings = require('../settings');
const { identityKeys, resolveMention } = require('../lib/mentionTarget');

function shuffled(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

function isBotParticipant(sock, participant) {
    const botKeys = new Set([
        ...identityKeys(sock?.user?.id),
        ...identityKeys(sock?.user?.lid),
        ...identityKeys(sock?.user?.phoneNumber)
    ]);
    if (!botKeys.size) return false;
    return identityKeys(participant).some((key) => botKeys.has(key));
}

async function shipCommand(sock, chatId, msg, groupMetadata) {
    const botName = String(settings.botName || 'TRESFOR-XD').normalize('NFKC').trim() || 'TRESFOR-XD';
    const send = (text, mentions) => sock.sendMessage(
        chatId,
        { text, ...(mentions?.length ? { mentions } : {}) },
        msg ? { quoted: msg } : undefined
    );

    try {
        if (!sock || !chatId) return;

        if (!String(chatId).endsWith('@g.us')) {
            await send('💘 *Ship*\n✩ Group Only\n✩ Use .ship in a group.');
            return;
        }

        const metadata = groupMetadata || (await sock.groupMetadata(chatId));
        const participants = (Array.isArray(metadata?.participants) ? metadata.participants : [])
            .filter((p) => p && identityKeys(p).length && !isBotParticipant(sock, p));

        // Resolve shuffled members until two distinct mention targets
        // are found (the same person can appear under id + lid forms).
        const couple = [];
        const seenJids = new Set();
        for (const participant of shuffled(participants)) {
            if (couple.length >= 2) break;
            const resolved = await resolveMention(sock, participant, { chatId, participants });
            if (resolved && !seenJids.has(resolved.jid)) {
                seenJids.add(resolved.jid);
                couple.push(resolved);
            }
        }

        if (couple.length < 2) {
            await send('💘 *Ship*\n✩ Not Enough Members\n✩ At least 2 group\n✩ members are required.');
            return;
        }

        const [first, second] = couple;
        const chemistry = Math.floor(Math.random() * 51) + 50; // 50% - 100%

        await send([
            '💘 *NEW COUPLE*',
            `✩ ${first.text}`,
            '✩ ❤️',
            `✩ ${second.text}`,
            `✩ Chemistry: ${chemistry}%`,
            '✩ Congratulations',
            '✩ 💖🍻',
            '✩ Matched by:',
            `✩ ${botName}`
        ].join('\n'), [first.jid, second.jid]);
    } catch (error) {
        console.error('[SHIP] Error in ship command:', error?.message || error);
        try {
            await send('💘 *Ship*\n✩ Ship Failed\n✩ Make sure this is\n✩ a group, try again.');
        } catch (sendErr) {
            console.error('[SHIP] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = shipCommand;
