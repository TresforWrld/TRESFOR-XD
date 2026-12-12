/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/channelFollow.js
 * Description : Safe WhatsApp channel / newsletter auto-follow helper with
 *               session deduplication so repeated reconnects don't spam calls.
 * ============================================================================ */

const followedInSession = new Set();

function normalizeNewsletterJid(jid) {
    const clean = String(jid || '').trim();
    if (!clean) return '';
    return clean.endsWith('@newsletter') ? clean : `${clean}@newsletter`;
}

/**
 * Safely follows a WhatsApp channel (`@newsletter`) if supported by the socket.
 * @param {object} sock - Baileys socket instance
 * @param {string} newsletterJid - Channel JID or ID
 * @param {object} [options]
 * @param {boolean} [options.oncePerSession=true] - Skip duplicate calls in the same process
 * @returns {Promise<boolean>}
 */
async function followChannelSafely(sock, newsletterJid, options = {}) {
    const { oncePerSession = true } = options;
    const jid = normalizeNewsletterJid(newsletterJid);

    if (!sock || !jid || typeof sock.newsletterFollow !== 'function') {
        return false;
    }

    if (oncePerSession && followedInSession.has(jid)) {
        return true;
    }

    try {
        await sock.newsletterFollow(jid);
        if (oncePerSession) {
            followedInSession.add(jid);
        }
        return true;
    } catch (err) {
        console.warn('[NEWSLETTER] Auto-follow skipped:', err?.message || err);
        return false;
    }
}

module.exports = {
    followChannelSafely,
    normalizeNewsletterJid
};
