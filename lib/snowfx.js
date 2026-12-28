/* TRESFOR-XD snowfx: WhatsApp plays its full-screen snowfall when a
 * standalone snowflake message appears in a chat (seasonal client
 * effect; there is no hidden/silent effect field in the protocol, and
 * a snowflake reaction does not trigger it).
 *
 * Groups and private DMs both get the effect. Private chats were
 * missed before because (a) Business-Mode DM replies carry the
 * internal plainText flag, which the old eligibility check excluded,
 * (b) DM selector menus relay interactive messages directly,
 * bypassing the sendMessage wrapper entirely, and (c) legacy DM JID
 * forms (@c.us, @hosted, @hosted.lid) were not recognised.
 *
 * No snowflake bubble is left behind for text responses: the
 * snowflake is sent first (that is what starts the snowfall), then
 * edited into the real response, so the chat ends with exactly one
 * response message. Media / interactive-selector responses cannot be
 * produced by editing a text message, so for those the snowflake is
 * sent standalone immediately before the response, as in groups.
 * Rate-limited per chat so multi-message commands don't spam.
 */
const fs = require('fs');
const path = require('path');

const STATE_PATH = process.env.SNOWFX_STATE_FILE || path.join(__dirname, '../data/snowfx.json');
const RATE_LIMIT_MS = 15000;
// Give recipient clients a moment to render the snowflake (and start
// the snowfall) before it is edited into the response.
const EDIT_DELAY_MS = 900;
const lastSentAt = new Map();
let cachedState = null;

function readState() {
    if (cachedState) return cachedState;
    let enabled = process.env.SNOWFX !== 'false';
    try {
        const data = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8') || '{}');
        if (typeof data.enabled === 'boolean') enabled = data.enabled;
    } catch (_) {}
    cachedState = { enabled };
    return cachedState;
}

function writeState(enabled) {
    cachedState = { enabled: Boolean(enabled) };
    try {
        fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
        fs.writeFileSync(STATE_PATH, JSON.stringify(cachedState, null, 2), 'utf8');
        return true;
    } catch (_) {
        return false;
    }
}

function isEligibleChat(jid) {
    if (typeof jid !== 'string' || !jid) return false;
    if (jid === 'status@broadcast' || jid.endsWith('@broadcast')) return false;
    return (
        jid.endsWith('@g.us') ||            // group
        jid.endsWith('@s.whatsapp.net') ||  // private DM (phone JID)
        jid.endsWith('@lid') || jid.endsWith('@hosted.lid') || // private DM (LID forms)
        jid.endsWith('@c.us') ||            // private DM (legacy form)
        jid.endsWith('@hosted')             // private DM (hosted form)
    );
}

function isEligible(jid, content) {
    if (!isEligibleChat(jid)) return false;
    if (!content || typeof content !== 'object') return false;
    // plainText (Business-Mode DM replies) IS eligible: excluding it
    // is what kept the effect out of private chats.
    if (content.react || content.delete || content.edit || content.editCaption) return false;
    const text = typeof content.text === 'string' ? content.text.trim() : '';
    if (text === '❄️' || text === '❄') return false;
    return Boolean(
        text || content.caption || content.image || content.video || content.audio ||
        content.document || content.sticker || content.buttons || content.sections ||
        content.poll || content.contact || content.contacts || content.location
    );
}

// Text-only content can be delivered by editing the snowflake message
// into the response. Anything carrying media/interactive parts cannot.
const EDITABLE_TEXT_KEYS = new Set([
    'text', 'contextInfo', 'mentions', 'groupMentions', 'mentionAll', 'linkPreview'
]);

function isEditableText(content) {
    if (!content || typeof content.text !== 'string' || !content.text.trim()) return false;
    return Object.keys(content).every((k) => EDITABLE_TEXT_KEYS.has(k));
}

// Claim this chat's snowfx slot. Returns true when the effect should
// fire for this response (enabled + eligible + outside rate limit).
function claimSnowfx(jid, content, now = Date.now()) {
    if (!readState().enabled || !isEligible(jid, content)) return false;
    const last = lastSentAt.get(jid) || 0;
    if (now - last < RATE_LIMIT_MS) return false;
    lastSentAt.set(jid, now);
    return true;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Send `content` through origSend, firing the snowfall first when due.
 * Text: snowflake -> edit into the response (one final bubble, no
 * leftover emoji). Other content: standalone snowflake, then response.
 * Any snowfx failure falls back to sending the response normally.
 */
async function sendWithSnowfx(origSend, jid, content, options = {}) {
    if (!claimSnowfx(jid, content)) return origSend(jid, content, options);

    if (isEditableText(content)) {
        let snow = null;
        try {
            snow = await origSend(jid, { text: '❄️' }, options?.quoted ? { quoted: options.quoted } : {});
        } catch (_) {}
        if (snow?.key) {
            await delay(EDIT_DELAY_MS);
            try {
                const edited = await origSend(jid, { ...content, edit: snow.key });
                // Keep the snowflake message's key: that is the message
                // now holding the response (reply-gate tracking, quotes).
                return { ...(edited || {}), key: snow.key };
            } catch (_) {
                // Edit failed: deliver the response as its own message.
                return origSend(jid, content, options);
            }
        }
        return origSend(jid, content, options);
    }

    try { await origSend(jid, { text: '❄️' }); } catch (_) {}
    return origSend(jid, content, options);
}

/**
 * Fire only the snowfall (for responses that bypass sendMessage,
 * e.g. interactive selector menus relayed directly in DMs/groups).
 * `send` is a (jid, content) sender that does not re-enter snowfx.
 */
async function maybeSendSnowfx(send, jid, content, now = Date.now()) {
    if (!claimSnowfx(jid, content, now)) return false;
    try {
        await send(jid, { text: '❄️' });
        return true;
    } catch (_) {
        return false;
    }
}

module.exports = {
    readState,
    writeState,
    isEligibleChat,
    isEligible,
    isEditableText,
    claimSnowfx,
    sendWithSnowfx,
    maybeSendSnowfx,
    RATE_LIMIT_MS,
    EDIT_DELAY_MS,
    _lastSentAt: lastSentAt
};
