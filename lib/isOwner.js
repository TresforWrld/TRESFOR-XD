const settings = require('../settings');
const { isSudo } = require('./index');
const { getGroupMetadataCached } = require('./isAdmin');

function extractDigits(val) {
    return String(val ?? '')
        .split('@')[0]
        .split(':')[0]
        .replace(/\D/g, '');
}

function getOwnerNumbers() {
    const raw = settings?.ownerNumber;
    const list = Array.isArray(raw)
        ? raw
        : (typeof raw === 'string' ? raw.split(',') : [raw]);

    return [...new Set(list.map(extractDigits).filter(Boolean))];
}

async function checkSudoAnyForm(senderId) {
    const candidates = new Set();
    const rawStr = String(senderId || '').trim();
    if (rawStr) candidates.add(rawStr);

    const digits = extractDigits(rawStr);
    if (digits) {
        candidates.add(digits);
        candidates.add(`${digits}@s.whatsapp.net`);
    }

    for (const candidate of candidates) {
        try {
            if (await isSudo(candidate)) return true;
        } catch (_) {}
    }
    return false;
}

async function isOwnerOrSudo(senderId, sock = null, chatId = null) {
    if (!senderId || typeof senderId !== 'string') return false;

    const ownerNumbers = getOwnerNumbers();
    const ownerJids = new Set(ownerNumbers.map((num) => `${num}@s.whatsapp.net`));
    const senderTrimmed = senderId.trim();

    // 1. Direct JID match
    if (ownerJids.has(senderTrimmed)) {
        return true;
    }

    const senderDigits = extractDigits(senderTrimmed);
    const isLid = senderTrimmed.endsWith('@lid') || senderTrimmed.includes('@lid');

    // 2. Phone/numeric match for non-LID JIDs
    if (!isLid && senderDigits && ownerNumbers.includes(senderDigits)) {
        return true;
    }

    // 3. Group @lid matching against bot LID and group participant metadata
    if (sock && chatId && String(chatId).endsWith('@g.us') && senderDigits) {
        try {
            const botIds = [sock?.user?.id, sock?.user?.lid]
                .map(extractDigits)
                .filter(Boolean);

            if (isLid && botIds.includes(senderDigits)) {
                return true;
            }

            if (typeof sock.groupMetadata === 'function') {
                const metadata = await getGroupMetadataCached(sock, chatId);
                const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];

                const match = participants.find((p) => {
                    const pNums = [p?.id, p?.jid, p?.lid, p?.phoneNumber]
                        .map(extractDigits)
                        .filter(Boolean);
                    return pNums.includes(senderDigits);
                });

                if (match) {
                    const matchedNums = [match?.id, match?.jid, match?.lid, match?.phoneNumber]
                        .map(extractDigits)
                        .filter(Boolean);

                    if (matchedNums.some((num) => ownerNumbers.includes(num) || botIds.includes(num))) {
                        return true;
                    }
                }
            }
        } catch (e) {
            // rate-overlimit is handled by the metadata cache/backoff;
            // never spam the console with it.
            if (!/rate-overlimit|rate limit|429/i.test(String(e?.message || e))) {
                console.error('❌ [isOwner] Error checking participant data:', e?.message || e);
            }
        }
    }

    // 4. Check sudo status across raw and normalized JIDs
    try {
        if (await checkSudoAnyForm(senderTrimmed)) {
            return true;
        }
    } catch (e) {
        console.error('❌ [isOwner] Error checking sudo:', e?.message || e);
    }

    return false;
}

module.exports = isOwnerOrSudo;
