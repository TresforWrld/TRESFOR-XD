// isAdmin.js
const METADATA_TTL_MS = 60 * 1000;
const STALE_FALLBACK_MS = 5 * 60 * 1000;
const RATE_LIMIT_BACKOFF_MS = 60 * 1000;

const metadataCache = new Map(); // chatId -> { metadata, fetchedAt }
const inflightRequests = new Map(); // chatId -> Promise
const rateLimitedUntil = new Map(); // chatId -> timestamp

function extractBareId(jid) {
    if (!jid || typeof jid !== 'string') return '';
    return jid.trim().split('@')[0].split(':')[0];
}

function extractDigits(jid) {
    const bare = extractBareId(jid);
    if (!bare || jid.includes('@lid')) return '';
    return bare.replace(/\D/g, '');
}

function isAdminRole(p) {
    return p?.admin === 'admin' || p?.admin === 'superadmin';
}

function isRateLimitError(err) {
    const msg = String(err?.message || err?.data || err || '').toLowerCase();
    return msg.includes('rate-overlimit') || msg.includes('rate limit') || msg.includes('429');
}

async function getGroupMetadataCached(sock, chatId) {
    const now = Date.now();
    const cached = metadataCache.get(chatId);

    if (cached && now - cached.fetchedAt < METADATA_TTL_MS) {
        return cached.metadata;
    }

    const backoffUntil = rateLimitedUntil.get(chatId) || 0;
    if (now < backoffUntil) {
        if (cached && now - cached.fetchedAt < STALE_FALLBACK_MS) {
            return cached.metadata;
        }
        return null;
    }

    if (inflightRequests.has(chatId)) {
        return inflightRequests.get(chatId);
    }

    const reqPromise = (async () => {
        try {
            const metadata = await sock.groupMetadata(chatId);
            if (metadata && typeof metadata === 'object') {
                metadataCache.set(chatId, { metadata, fetchedAt: Date.now() });
                rateLimitedUntil.delete(chatId);
                return metadata;
            }
            return cached?.metadata || null;
        } catch (err) {
            if (isRateLimitError(err)) {
                rateLimitedUntil.set(chatId, Date.now() + RATE_LIMIT_BACKOFF_MS);
            }
            const freshCached = metadataCache.get(chatId);
            if (freshCached && Date.now() - freshCached.fetchedAt < STALE_FALLBACK_MS) {
                return freshCached.metadata;
            }
            if (isRateLimitError(err)) return null;
            throw err;
        } finally {
            inflightRequests.delete(chatId);
        }
    })();

    inflightRequests.set(chatId, reqPromise);
    return reqPromise;
}

async function isAdmin(sock, chatId, senderId) {
    try {
        if (!sock || typeof sock.groupMetadata !== 'function' || !chatId) {
            return { isSenderAdmin: false, isBotAdmin: false };
        }

        const metadata = await getGroupMetadataCached(sock, chatId);
        const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];

        const botRawIds = [sock?.user?.id, sock?.user?.lid].filter(Boolean);
        const botBareIds = new Set(botRawIds.map(extractBareId).filter(Boolean));
        const botDigits = new Set(botRawIds.map(extractDigits).filter(Boolean));

        const senderRaw = typeof senderId === 'string' ? senderId.trim() : '';
        const senderBare = extractBareId(senderRaw);
        const senderDigits = extractDigits(senderRaw);

        let isBotAdmin = false;
        let isSenderAdmin = false;

        for (const p of participants) {
            if (!isAdminRole(p)) continue;

            const pRawIds = [p?.id, p?.jid, p?.lid, p?.phoneNumber, p?.phone_number].filter(Boolean);
            const pBareIds = new Set(pRawIds.map(extractBareId).filter(Boolean));
            const pDigits = new Set(pRawIds.map(extractDigits).filter(Boolean));

            if (!isBotAdmin) {
                const botMatched =
                    botRawIds.some((id) => pRawIds.includes(id)) ||
                    [...botBareIds].some((b) => pBareIds.has(b)) ||
                    [...botDigits].some((d) => pDigits.has(d));
                if (botMatched) isBotAdmin = true;
            }

            if (!isSenderAdmin && (senderRaw || senderBare || senderDigits)) {
                const senderMatched =
                    (senderRaw && pRawIds.includes(senderRaw)) ||
                    (senderBare && pBareIds.has(senderBare)) ||
                    (senderDigits && pDigits.has(senderDigits));
                if (senderMatched) isSenderAdmin = true;
            }

            if (isBotAdmin && isSenderAdmin) break;
        }

        return { isSenderAdmin, isBotAdmin };
    } catch (err) {
        if (!isRateLimitError(err)) {
            console.error('❌ Error in isAdmin:', err?.message || err);
        }
        return { isSenderAdmin: false, isBotAdmin: false };
    }
}

module.exports = isAdmin;
module.exports.getGroupMetadataCached = getGroupMetadataCached;
