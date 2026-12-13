/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/uiFormat.js
 * Description : Unicode menu/card formatter, all-tiny-caps footer builder,
 *               and WhatsApp newsletter ("View channel") context helper.
 * ============================================================================ */

let cfg = {};
try {
    cfg = require('../config.js') || {};
} catch (_) {
    try {
        cfg = require('../settings') || {};
    } catch (_) {
        cfg = {};
    }
}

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

function getBotName() {
    return String(cfg.botName || process.env.BOT_NAME || 'TRESFOR-XD').trim();
}

function getNewsletterConfig() {
    const newsletterJid = String(
        cfg.newsletterJid ||
        process.env.NEWSLETTER_JID ||
        global.newsletterJid ||
        ''
    ).trim();

    const newsletterName = String(
        cfg.newsletterName ||
        process.env.NEWSLETTER_NAME ||
        global.newsletterName ||
        getBotName()
    ).trim();

    const serverMessageId = Number(
        cfg.newsletterServerMessageId ||
        process.env.NEWSLETTER_MSG_ID ||
        global.newsletterServerMessageId ||
        101
    );

    return {
        newsletterJid,
        newsletterName,
        serverMessageId: Number.isFinite(serverMessageId) ? serverMessageId : 101
    };
}

/**
 * Returns Baileys message options (`contextInfo` with `forwardedNewsletterMessageInfo`)
 * so WhatsApp renders the "View channel" card at the bottom.
 * Pass `mentions` array if tagging `@User`.
 */
function withNewsletterContext(mentions = [], extraContext = {}) {
    const { newsletterJid, newsletterName, serverMessageId } = getNewsletterConfig();
    const contextInfo = {
        ...extraContext,
        forwardingScore: 999,
        isForwarded: true,
        ...(Array.isArray(mentions) && mentions.length > 0 ? { mentionedJid: mentions } : {}),
        ...(newsletterJid
            ? {
                  forwardedNewsletterMessageInfo: {
                      newsletterJid,
                      newsletterName,
                      serverMessageId
                  }
              }
            : {})
    };
    return { contextInfo };
}

function buildTinyCapsFooter(brandName = null) {
    const target = brandName || getBotName();
    return `> *© ${toTinyCaps(`powered by ${target}`)}*`;
}

/**
 * Builds the TRESFOR-XD Unicode menu/card layout with tiny-caps footer.
 * @param {Object} opts
 * @param {string} [opts.title] - Defaults to bot name
 * @param {string} [opts.user] - e.g. '@User'
 * @param {string} [opts.prefix] - e.g. '.'
 * @param {string} [opts.mode] - e.g. 'Public' or 'Private'
 * @param {Array<{title: string, items: string[]}>} [opts.sections]
 * @param {string[]} [opts.rows] - Optional flat lines for simple cards
 * @param {string} [opts.footerBrand] - Override brand in footer
 */
function formatMenuUnicode(opts = {}) {
    const title = String(opts.title || getBotName()).trim();
    const user = String(opts.user || '@User').trim();
    const prefix = String(opts.prefix || cfg.prefix || '.').trim();
    const mode = String(opts.mode || 'Public').trim();
    const sections = Array.isArray(opts.sections) ? opts.sections : [];
    const rows = Array.isArray(opts.rows) ? opts.rows : [];

    const lines = [
        `╭┅┅┅『 *${title}* 』┅┅┅┈⊷`,
        `┃ ⌬ 𝐔𝐬𝐞𝐫 : ${user}`,
        `┃ ⌬ 𝐏𝐫𝐞𝐟𝐢𝐱 : ${prefix}`,
        `┃ ⌬ 𝐌𝐨𝐝𝐞 : ${mode}`,
        `┣┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`
    ];

    if (rows.length > 0) {
        lines.push(`┃`);
        for (const r of rows) {
            lines.push(`┃ ┣ ❏ ${r}`);
        }
        lines.push(`┃ ╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`);
    }

    for (const sec of sections) {
        if (!sec || !sec.title) continue;
        lines.push(`┃`);
        lines.push(`┣┅╭┅『 ${sec.title} 』┅┈⊷`);
        for (const item of (sec.items || [])) {
            lines.push(`┃ ┣ ❏ ${item}`);
        }
        lines.push(`┃ ╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`);
    }

    lines.push(`┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`);
    lines.push(``);
    lines.push(buildTinyCapsFooter(opts.footerBrand));

    return lines.join('\n');
}

function formatCard(title, rows = [], meta = {}) {
    return formatMenuUnicode({
        title: meta.title || getBotName(),
        user: meta.user || '@User',
        prefix: meta.prefix || cfg.prefix || '.',
        mode: meta.mode || 'Public',
        sections: [
            {
                title: String(title || 'INFO').toUpperCase(),
                items: Array.isArray(rows) ? rows : [String(rows ?? '')]
            }
        ],
        footerBrand: meta.footerBrand
    });
}

function formatError(title, message, meta = {}) {
    return formatMenuUnicode({
        title: meta.title || getBotName(),
        user: meta.user || '@User',
        prefix: meta.prefix || cfg.prefix || '.',
        mode: meta.mode || 'Public',
        sections: [
            {
                title: `⚠ ${String(title || 'ERROR').toUpperCase()}`,
                items: [String(message || 'An error occurred.')]
            }
        ],
        footerBrand: meta.footerBrand
    });
}

module.exports = {
    toTinyCaps,
    buildTinyCapsFooter,
    getNewsletterConfig,
    withNewsletterContext,
    formatMenuUnicode,
    formatCard,
    formatError
};
