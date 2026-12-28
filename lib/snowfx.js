/* TRESFOR-XD snowfx: WhatsApp plays its full-screen snowfall when a
 * standalone snowflake message is sent in a chat (seasonal client effect).
 * We send one plain snowflake immediately before the bot's real response,
 * rate-limited per chat so multi-message commands don't spam. */
const fs = require('fs');
const path = require('path');

const STATE_PATH = process.env.SNOWFX_STATE_FILE || path.join(__dirname, '../data/snowfx.json');
const RATE_LIMIT_MS = 15000;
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

function isEligible(jid, content) {
    if (typeof jid !== 'string') return false;
    if (!jid.endsWith('@g.us') && !jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) return false;
    if (!content || typeof content !== 'object') return false;
    if (content.plainText || content.react || content.delete || content.edit) return false;
    const text = typeof content.text === 'string' ? content.text.trim() : '';
    if (text === '❄️' || text === '❄') return false;
    return Boolean(
        text || content.caption || content.image || content.video || content.audio ||
        content.document || content.sticker || content.buttons || content.sections ||
        content.poll || content.contact || content.location
    );
}

async function maybeSendSnowfx(origSend, jid, content, now = Date.now()) {
    if (!readState().enabled || !isEligible(jid, content)) return false;
    const last = lastSentAt.get(jid) || 0;
    if (now - last < RATE_LIMIT_MS) return false;
    lastSentAt.set(jid, now);
    try {
        await origSend(jid, { text: '❄️' });
        return true;
    } catch (_) {
        return false;
    }
}

module.exports = { readState, writeState, isEligible, maybeSendSnowfx, RATE_LIMIT_MS, _lastSentAt: lastSentAt };
