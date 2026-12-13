/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/universalStyle.js
 * Description : Universal runtime wrapper for @whiskeysockets/baileys that
 *               enforces the TRESFOR-XD Unicode frame, tiny-caps footer, and
 *               universal newsletter context across all bot responses.
 * ============================================================================ */

const settings = require('../settings');

const UNIVERSAL_NEWSLETTER_JID = '120363426535495815@newsletter';
const UNIVERSAL_NEWSLETTER_NAME = 'TRESFOR-XD • ANICADE™ TECH';
const UNIVERSAL_NEWSLETTER_MSG_ID = 101;

const SMALL_CAPS_MAP = {
    a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
    j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
    s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
    A: 'ᴀ', B: 'ʙ', C: 'ᴄ', D: 'ᴅ', E: 'ᴇ', F: 'ꜰ', G: 'ɢ', H: 'ʜ', I: 'ɪ',
    J: 'ᴊ', K: 'ᴋ', L: 'ʟ', M: 'ᴍ', N: 'ɴ', O: 'ᴏ', P: 'ᴘ', Q: 'ǫ', R: 'ʀ',
    S: 'ꜱ', T: 'ᴛ', U: 'ᴜ', V: 'ᴠ', W: 'ᴡ', X: 'x', Y: 'ʏ', Z: 'ᴢ'
};

function toTinyCaps(text = '') {
    return String(text)
        .split('')
        .map((ch) => SMALL_CAPS_MAP[ch] || ch)
        .join('');
}

function buildTinyCapsFooter(brandName = 'TRESFOR-XD') {
    return `> *© ${toTinyCaps(`powered by ${brandName}`)}*`;
}

function getUniversalNewsletterInfo() {
    const newsletterJid = UNIVERSAL_NEWSLETTER_JID;
    const newsletterName = String(
        settings.newsletterName ||
        process.env.NEWSLETTER_NAME ||
        global.newsletterName ||
        UNIVERSAL_NEWSLETTER_NAME
    ).trim();

    const serverMessageId = Number(
        settings.newsletterServerMessageId ||
        process.env.NEWSLETTER_MSG_ID ||
        global.newsletterServerMessageId ||
        UNIVERSAL_NEWSLETTER_MSG_ID
    );

    return {
        newsletterJid,
        newsletterName,
        serverMessageId: Number.isFinite(serverMessageId) ? serverMessageId : UNIVERSAL_NEWSLETTER_MSG_ID
    };
}

function attachUniversalContext(content = {}, extraMentions = []) {
    if (!content || typeof content !== 'object') return content;

    const existingCtx = content.contextInfo || {};
    const existingMentions = Array.isArray(existingCtx.mentionedJid) ? existingCtx.mentionedJid : [];
    const mergedMentions = [...new Set([...existingMentions, ...(extraMentions || [])])].filter(Boolean);

    const nl = getUniversalNewsletterInfo();

    return {
        ...content,
        contextInfo: {
            ...existingCtx,
            forwardingScore: existingCtx.forwardingScore ?? 999,
            isForwarded: existingCtx.isForwarded ?? true,
            ...(mergedMentions.length > 0 ? { mentionedJid: mergedMentions } : {}),
            forwardedNewsletterMessageInfo: {
                ...(existingCtx.forwardedNewsletterMessageInfo || {}),
                newsletterJid: nl.newsletterJid,
                newsletterName: nl.newsletterName,
                serverMessageId: nl.serverMessageId
            }
        }
    };
}

function stripLegacyDecorations(str = '') {
    return String(str)
        .replace(/┏━+❥+/g, '')
        .replace(/┗━+❥+/g, '')
        .replace(/━{4,}/g, '')
        .replace(/❄️🌹[^\n]*🌹❄️/g, '')
        .replace(/🚗\s*❄️🌹[^\n]*🌹❄️/g, '')
        .replace(/🚘\s*❄️🌹[^\n]*🌹❄️/g, '')
        .replace(/✩\s*Brought to you by ANICADE Tech/gi, '')
        .replace(/^┃\s?/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function isAlreadyFramed(str = '') {
    return str.includes('╭┅┅┅『') && str.includes('┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷');
}

function formatUniversalText(rawText = '', options = {}) {
    const text = String(rawText ?? '').trim();
    if (!text) return text;

    const botName = options.botName || settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const userDisplay = options.userDisplay || '@User';
    const prefix = options.prefix || settings.prefix || '.';
    const mode = options.mode || 'Public';
    const footer = buildTinyCapsFooter(settings.botName || 'TRESFOR-XD');

    if (isAlreadyFramed(text)) {
        if (!text.includes('> *©')) {
            return `${text}\n\n${footer}`;
        }
        return text;
    }

    const cleaned = stripLegacyDecorations(text);
    const bodyLines = cleaned.split('\n').map((line) => `┃ ${line}`);

    return [
        `╭┅┅┅『 *${botName}* 』┅┅┅┈⊷`,
        `┃ ⌬ 𝐔𝐬𝐞𝐫 : ${userDisplay}`,
        `┃ ⌬ 𝐏𝐫𝐞𝐟𝐢𝐱 : ${prefix}`,
        `┃ ⌬ 𝐌𝐨𝐝𝐞 : ${mode}`,
        `┣┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`,
        ...bodyLines,
        `┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`,
        ``,
        footer
    ].join('\n');
}

function applyUniversalStyleToContent(content = {}, options = {}) {
    if (!content || typeof content !== 'object') return content;

    let updated = { ...content };

    if (typeof updated.text === 'string' && updated.text.trim()) {
        updated.text = formatUniversalText(updated.text, options);
    }

    if (typeof updated.caption === 'string' && updated.caption.trim()) {
        updated.caption = formatUniversalText(updated.caption, options);
    }

    return attachUniversalContext(updated, options.mentions || []);
}

function installUniversalStyle(sock, options = {}) {
    if (!sock || typeof sock.sendMessage !== 'function') return sock;
    if (sock.__tresforUniversalStyleInstalled) return sock;

    const originalSendMessage = sock.sendMessage.bind(sock);

    sock.sendMessage = async function patchedSendMessage(jid, content, msgOptions = {}) {
        const isNewsletterTarget = typeof jid === 'string' && jid.endsWith('@newsletter');
        const styledContent = isNewsletterTarget
            ? content
            : applyUniversalStyleToContent(content, options);

        return originalSendMessage(jid, styledContent, msgOptions);
    };

    sock.__tresforUniversalStyleInstalled = true;
    return sock;
}

module.exports = {
    UNIVERSAL_NEWSLETTER_JID,
    UNIVERSAL_NEWSLETTER_NAME,
    UNIVERSAL_NEWSLETTER_MSG_ID,
    toTinyCaps,
    buildTinyCapsFooter,
    getUniversalNewsletterInfo,
    attachUniversalContext,
    formatUniversalText,
    applyUniversalStyleToContent,
    installUniversalStyle
};
