/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/uiFormat.js
 * Description : Unicode menu/info/card/error formatter with bot status block,
 *               all-tiny-caps footer, and WhatsApp newsletter context helper.
 * ============================================================================ */

const {
    frameHeaderLine,
    frameDividerLine,
    frameBottomLine,
    frameSectionHeaderLine,
    frameSectionFooterLine,
    wrapFramedLine,
    toBoldSans,
    commandTitleFor,
    isDownloaderCommand
} = require('./universalStyle');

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

function buildTinyCapsFooter(brandName = null, command = '') {
    const target = brandName || getBotName();
    const verb = isDownloaderCommand(command) ? 'downloaded' : 'powered';
    return `> *© ${toTinyCaps(`${verb} by ${String(target).normalize('NFKC')}`)}*`;
}

function getDefaultInfoLines(meta = {}) {
    return [
        `✩ 𝐁𝐨𝐭     : ${meta.bot || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃'}`,
        `✩ 𝐏𝐨𝐰𝐞𝐫𝐞𝐝 : ${meta.powered || 'ANICADE™ TECH'}`,
        `✩ 𝐕𝐞𝐫𝐬𝐢𝐨𝐧  : ${meta.version || '2.0'}`,
        `✩ 𝐎𝐰𝐧𝐞𝐫    : ${meta.owner || 'Tresfor Wrld'}`,
        `✩ 𝐘𝐨𝐮𝐓𝐮𝐛𝐞  : ${meta.youtube || 'N/A'}`,
        `✩ 𝐀𝐜𝐭𝐢𝐯𝐞   : ${meta.active || '336 Commands'}`,
        `✩ 𝐒𝐭𝐚𝐭𝐮𝐬   : ${meta.status || '🟢 Online 24/7'}`
    ];
}

/**
 * Builds the TRESFOR-XD Unicode layout. Header shows the command
 * title (e.g. Song Download); the old "Mode: Public" line only
 * appears when opts.keepMode is set (menu header fields).
 */
function formatMenuUnicode(opts = {}) {
    const rawTitle = String(opts.commandTitle || commandTitleFor(opts.command || '') || opts.title || getBotName()).trim();
    const title = toBoldSans(rawTitle.normalize('NFKC'));
    const mode = String(opts.mode || 'Public').trim();
    const sections = Array.isArray(opts.sections) ? opts.sections : [];
    const rows = Array.isArray(opts.rows) ? opts.rows : [];
    const showInfo = opts.showInfo !== false;
    const infoLines = Array.isArray(opts.infoLines) && opts.infoLines.length > 0
        ? opts.infoLines
        : getDefaultInfoLines(opts.info || {});

    // Same frame geometry as lib/universalStyle: every border ends in
    // the same column and long lines wrap inside the frame.
    const lines = [frameHeaderLine(title)];
    if (opts.keepMode === true) {
        lines.push(`┃ ⌬ 𝐌𝐨𝐝𝐞 : ${mode}`);
    }

    if (showInfo) {
        lines.push(frameDividerLine());
        for (const infoLine of infoLines) {
            const clean = String(infoLine).replace(/^✩\s*/, '');
            lines.push(...wrapFramedLine(clean, '┃ ✩ ', '┃   '));
        }
    }

    lines.push(frameDividerLine());

    if (rows.length > 0) {
        lines.push(`┃`);
        for (const r of rows) {
            lines.push(...wrapFramedLine(String(r), '┃ ┣ ❏ ', '┃     '));
        }
        lines.push(frameSectionFooterLine());
    }

    for (const sec of sections) {
        if (!sec || !sec.title) continue;
        lines.push(`┃`);
        lines.push(frameSectionHeaderLine(sec.title));
        for (const item of (sec.items || [])) {
            lines.push(...wrapFramedLine(String(item), '┃ ┣ ❏ ', '┃     '));
        }
        lines.push(frameSectionFooterLine());
    }

    lines.push(frameBottomLine());
    lines.push(``);
    lines.push(buildTinyCapsFooter(opts.footerBrand, opts.command || ''));

    return lines.join('\n');
}

function formatBotInfoCard(meta = {}) {
    return formatMenuUnicode({
        title: meta.title || getBotName(),
        user: meta.user || '@User',
        prefix: meta.prefix || cfg.prefix || '.',
        mode: meta.mode || 'Public',
        command: meta.command || '',
        commandTitle: meta.commandTitle || '',
        keepMode: meta.keepMode === true,
        showInfo: true,
        info: meta,
        sections: [
            {
                title: `𝐒𝐘𝐒𝐓𝐄𝐌 𝐈𝐍𝐅𝐎`,
                items: [
                    `Active : ${meta.active || '336 Commands'}`,
                    `Status : ${meta.status || '🟢 Online 24/7'}`
                ]
            }
        ],
        footerBrand: meta.footerBrand
    });
}

function formatCard(title, rows = [], meta = {}) {
    return formatMenuUnicode({
        title: meta.title || getBotName(),
        user: meta.user || '@User',
        prefix: meta.prefix || cfg.prefix || '.',
        mode: meta.mode || 'Public',
        command: meta.command || '',
        commandTitle: meta.commandTitle || '',
        keepMode: meta.keepMode === true,
        showInfo: meta.showInfo ?? false,
        info: meta.info || meta,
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
        command: meta.command || '',
        commandTitle: meta.commandTitle || '',
        keepMode: meta.keepMode === true,
        showInfo: meta.showInfo ?? false,
        info: meta.info || meta,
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
    getDefaultInfoLines,
    formatMenuUnicode,
    formatBotInfoCard,
    formatCard,
    formatError
};
