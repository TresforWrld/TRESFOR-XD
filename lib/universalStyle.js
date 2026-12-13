/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/universalStyle.js
 * Description : Universal runtime wrapper for @whiskeysockets/baileys that
 *               enforces the TRESFOR-XD Unicode frame, word-wrapped box lines,
 *               compact spacing, anime flower-to-⛩ replacement, tiny-caps
 *               footer, and universal newsletter context across bot responses.
 * ============================================================================ */

const settings = require('../settings');

const UNIVERSAL_NEWSLETTER_JID = '120363426535495815@newsletter';
const UNIVERSAL_NEWSLETTER_NAME = 'TRESFOR-XD • ANICADE™ TECH';
const UNIVERSAL_NEWSLETTER_MSG_ID = 101;
const MAX_BOX_LINE_WIDTH = 36;

const FLOWER_EMOJI_REGEX = /[🌸🌹🌺🌻🌷💐🌼🪷🏵️]/gu;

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

function isAnimeContext(str = '', options = {}) {
    if (options.isAnime) return true;
    const cmd = String(options.command || '').toLowerCase();
    if (/(anime|anicade|animerec|animeani|animesite|animu|waifu|roll|harem|manga|ghibli|chibi|nom|poke|cry|kiss|pat|hug|wink|facepalm|loli)/.test(cmd)) {
        return true;
    }
    return /\b(anime|manga|episode|episodes|anicade|waifu|harem|anilist|myanimelist|mal)\b/i.test(str);
}

function replaceFlowersWithTorii(str = '') {
    return String(str).replace(FLOWER_EMOJI_REGEX, '⛩');
}

function compactSpacing(str = '', animeMode = false) {
    let normalized = String(str)
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+$/gm, '');

    if (animeMode) {
        normalized = replaceFlowersWithTorii(normalized)
            .replace(/\n{2,}/g, '\n')
            .trim();
    } else {
        normalized = normalized
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    return normalized;
}

function wrapLineToWidth(line = '', maxWidth = MAX_BOX_LINE_WIDTH) {
    const clean = String(line ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    if (clean.length <= maxWidth) return [clean];

    const words = clean.split(' ');
    const chunks = [];
    let current = '';

    for (const word of words) {
        if (word.length > maxWidth) {
            if (current) {
                chunks.push(current);
                current = '';
            }
            for (let i = 0; i < word.length; i += maxWidth) {
                chunks.push(word.slice(i, i + maxWidth));
            }
            continue;
        }

        const candidate = current ? `${current} ${word}` : word;
        if (candidate.length <= maxWidth) {
            current = candidate;
        } else {
            if (current) chunks.push(current);
            current = word;
        }
    }

    if (current) chunks.push(current);
    return chunks;
}

function formatWrappedBodyLines(cleanedText = '', maxWidth = MAX_BOX_LINE_WIDTH) {
    const rawLines = String(cleanedText).split('\n');
    const output = [];

    for (const rawLine of rawLines) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
            // Avoid stacking empty border lines; keep single compact spacer if needed
            if (output.length > 0 && output[output.length - 1] !== '┃') {
                output.push('┃');
            }
            continue;
        }

        const bulletMatch = trimmed.match(/^(?:[-*•✩]|┣\s*❏)\s+(.*)$/);
        const contentPart = bulletMatch ? bulletMatch[1].trim() : trimmed;
        const firstPrefix = bulletMatch ? '┣ ❏ ' : '';
        const contPrefix = bulletMatch ? '     ' : '';

        const wrapped = wrapLineToWidth(contentPart, Math.max(20, maxWidth - firstPrefix.length));
        wrapped.forEach((segment, idx) => {
            if (idx === 0) {
                output.push(`┃ ${firstPrefix}${segment}`.trimEnd());
            } else {
                output.push(`┃ ${contPrefix}${segment}`.trimEnd());
            }
        });
    }

    while (output.length > 0 && output[output.length - 1] === '┃') {
        output.pop();
    }

    return output;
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
        .trim();
}

function isAlreadyFramed(str = '') {
    return str.includes('╭┅┅┅『') && str.includes('┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷');
}

function formatUniversalText(rawText = '', options = {}) {
    const text = String(rawText ?? '').trim();
    if (!text) return text;

    const animeMode = isAnimeContext(text, options);
    const botName = (options.botName || settings.botName || 'TRESFOR-XD').normalize('NFKC').toUpperCase();
    const userDisplay = options.userDisplay || '@User';
    const prefix = options.prefix || settings.prefix || '.';
    const mode = options.mode || 'Public';
    const footer = buildTinyCapsFooter(botName);

    if (isAlreadyFramed(text)) {
        let framed = animeMode ? replaceFlowersWithTorii(text) : text;
        framed = framed.replace(/\n{3,}/g, '\n\n').trim();
        if (!framed.includes('> *©')) {
            return `${framed}\n\n${footer}`;
        }
        return framed;
    }

    const stripped = stripLegacyDecorations(text);
    const compacted = compactSpacing(stripped, animeMode);
    const bodyLines = formatWrappedBodyLines(compacted, options.maxLineWidth || MAX_BOX_LINE_WIDTH);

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
    if (sock.__tresforUniversalStyleInstalled) {
        sock.__tresforUniversalOptions = { ...(sock.__tresforUniversalOptions || {}), ...options };
        return sock;
    }

    sock.__tresforUniversalOptions = { ...options };
    const originalSendMessage = sock.sendMessage.bind(sock);

    sock.sendMessage = async function patchedSendMessage(jid, content, msgOptions = {}) {
        const isNewsletterTarget = typeof jid === 'string' && jid.endsWith('@newsletter');
        const activeOptions = sock.__tresforUniversalOptions || {};
        const styledContent = isNewsletterTarget
            ? content
            : applyUniversalStyleToContent(content, activeOptions);

        return originalSendMessage(jid, styledContent, msgOptions);
    };

    sock.__tresforUniversalStyleInstalled = true;
    return sock;
}

module.exports = {
    UNIVERSAL_NEWSLETTER_JID,
    UNIVERSAL_NEWSLETTER_NAME,
    UNIVERSAL_NEWSLETTER_MSG_ID,
    MAX_BOX_LINE_WIDTH,
    toTinyCaps,
    buildTinyCapsFooter,
    getUniversalNewsletterInfo,
    attachUniversalContext,
    replaceFlowersWithTorii,
    compactSpacing,
    wrapLineToWidth,
    formatWrappedBodyLines,
    formatUniversalText,
    applyUniversalStyleToContent,
    installUniversalStyle
};
