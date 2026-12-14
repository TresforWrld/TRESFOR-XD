// isAdmin.js
function extractBareId(jid) {
    if (!jid || typeof jid !== 'string') return '';
    return jid.trim().split('@')[0].split(':')[0];
}

function isAdminRole(p) {
    return p?.admin === 'admin' || p?.admin === 'superadmin';
}

async function isAdmin(sock, chatId, senderId) {
    try {
        if (!sock || typeof sock.groupMetadata !== 'function' || !chatId) {
            return { isSenderAdmin: false, isBotAdmin: false };
        }

        const metadata = await sock.groupMetadata(chatId);
        const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];

        const botRawIds = [sock?.user?.id, sock?.user?.lid].filter(Boolean);
        const botBareIds = new Set(botRawIds.map(extractBareId).filter(Boolean));

        const senderRaw = typeof senderId === 'string' ? senderId.trim() : '';
        const senderBare = extractBareId(senderRaw);

        let isBotAdmin = false;
        let isSenderAdmin = false;

        for (const p of participants) {
            if (!isAdminRole(p)) continue;

            const pRawIds = [p?.id, p?.jid, p?.lid, p?.phoneNumber, p?.phone_number].filter(Boolean);
            const pBareIds = new Set(pRawIds.map(extractBareId).filter(Boolean));

            if (!isBotAdmin) {
                const botMatched =
                    botRawIds.some((id) => pRawIds.includes(id)) ||
                    [...botBareIds].some((b) => pBareIds.has(b));
                if (botMatched) isBotAdmin = true;
            }

            if (!isSenderAdmin && (senderRaw || senderBare)) {
                const senderMatched =
                    (senderRaw && pRawIds.includes(senderRaw)) ||
                    (senderBare && pBareIds.has(senderBare));
                if (senderMatched) isSenderAdmin = true;
            }

            if (isBotAdmin && isSenderAdmin) break;
        }

        return { isSenderAdmin, isBotAdmin };
    } catch (err) {
        console.error('❌ Error in isAdmin:', err?.message || err);
        return { isSenderAdmin: false, isBotAdmin: false };
    }
}

module.exports = isAdmin;
