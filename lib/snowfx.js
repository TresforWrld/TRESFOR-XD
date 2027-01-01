/* TRESFOR-XD confetti 2027 effect: confetti emojis are appended to the bot's own
 * response (text, media caption, or selector body) — never sent as a
 * standalone/separate message, and no visible trigger message.
 * Groups and private DMs both get it; rate-limited per chat so
 * multi-message commands don't repeat it. Responses with nowhere to
 * put text (audio, sticker, poll, contact, location) are sent as-is.
 */
const fs = require('fs');
const path = require('path');

const STATE_PATH = process.env.SNOWFX_STATE_FILE || path.join(__dirname, '../data/snowfx.json');
const RATE_LIMIT_MS = 15000;
const SNOWFLAKES = '🎉 🎊 ✨ 2027 ✨ 🎊 🎉'; // confetti 2027 effect (name kept for compatibility)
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

function appendSnowflakes(text) {
    const t = String(text || '');
    if (!t.trim() || t.includes(SNOWFLAKES)) return t;
    return `${t.replace(/\s+$/, '')}\n${SNOWFLAKES}`;
}

/**
 * Return a copy of content with confetti appended where feasible:
 * text responses and image/video/document captions. Other content
 * (audio/sticker/poll/contact/location/buttons) is returned unchanged
 * rather than sending a separate confetti message.
 */
function withSnowflakes(content) {
    if (!content || typeof content !== 'object') return content;
    if (typeof content.text === 'string' && content.text.trim() && !content.buttons && !content.sections) {
        return { ...content, text: appendSnowflakes(content.text) };
    }
    if ((content.image || content.video || content.document) && typeof content.caption === 'string' && content.caption.trim()) {
        return { ...content, caption: appendSnowflakes(content.caption) };
    }
    return content;
}

function canAppend(content) {
    return withSnowflakes(content) !== content;
}

// Claim this chat's effect slot. Returns true when confetti should
// be appended to this response (enabled + eligible + appendable +
// outside rate limit).
function claimSnowfx(jid, content, now = Date.now()) {
    if (!readState().enabled || !isEligible(jid, content) || !canAppend(content)) return false;
    const last = lastSentAt.get(jid) || 0;
    if (now - last < RATE_LIMIT_MS) return false;
    lastSentAt.set(jid, now);
    return true;
}

/**
 * Send `content` through origSend exactly once, with confetti emojis
 * appended to the response itself when due. Never sends a standalone
 * confetti/trigger message.
 */
async function sendWithSnowfx(origSend, jid, content, options = {}) {
    if (!claimSnowfx(jid, content)) return origSend(jid, content, options);
    return origSend(jid, withSnowflakes(content), options);
}

/**
 * For responses that bypass sendMessage (interactive selector menus
 * relayed directly): returns the body text with confetti appended
 * when due, otherwise the text unchanged. Sends nothing itself.
 */
function snowfxText(jid, text, now = Date.now()) {
    const content = { text: String(text || '') };
    if (!claimSnowfx(jid, content, now)) return content.text;
    return appendSnowflakes(content.text);
}

// Back-compat: formerly fired a standalone effect. Now a no-op so
// no caller can produce a separate confetti message.
async function maybeSendSnowfx() { return false; }

module.exports = {
    readState,
    writeState,
    isEligibleChat,
    isEligible,
    appendSnowflakes,
    withSnowflakes,
    claimSnowfx,
    sendWithSnowfx,
    snowfxText,
    maybeSendSnowfx,
    SNOWFLAKES,
    RATE_LIMIT_MS,
    _lastSentAt: lastSentAt
};
