/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/universalStyle.js
 * Description : Universal runtime wrapper for @whiskeysockets/baileys that
 *               enforces the TRESFOR-XD Unicode frame, bold-sans header title,
 *               real user mentions, word-wrapped box lines, compact spacing,
 *               vehicle-emoji removal, anime flower-to-⛩ replacement,
 *               tiny-caps footer, and universal newsletter context.
 * ============================================================================ */

const settings = require('../settings');

const UNIVERSAL_NEWSLETTER_JID = '120363426535495815@newsletter';
const UNIVERSAL_NEWSLETTER_NAME = 'TRESFOR-XD • ANICADE™ TECH';
const UNIVERSAL_NEWSLETTER_MSG_ID = 101;
const MAX_BOX_LINE_WIDTH = 34;

const FLOWER_EMOJI_REGEX = /[🌸🌹🌺🌻🌷💐🌼🪷🏵️]/gu;
const VEHICLE_EMOJI_REGEX = /[\u{1F680}-\u{1F6FF}\u{1F9BC}\u{1F9BD}\u{1F6FA}\u{1F6FC}\u{1F3CD}\u{1F3CE}\u{1F697}-\u{1F6A2}\u{26F4}\u{26F5}]/gu;

const BOLD_SANS_MAP = {
    a: '𝗮', b: '𝗯', c: '𝗰', d: '𝗱', e: '𝗲', f: '𝗳', g: '𝗴', h: '𝗵', i: '𝗶',
    j: '𝗷', k: '𝗸', l: '𝗹', m: '𝗺', n: '𝗻', o: '𝗼', p: '𝗽', q: '𝗾', r: '𝗿',
    s: '𝘀', t: '𝘁', u: '𝘂', v: '𝘃', w: '𝘄', x: '𝘅', y: '𝘆', z: '𝘇',
    A: '𝗔', B: '𝗕', C: '𝗖', D: '𝗗', E: '𝗘', F: '𝗙', G: '𝗚', H: '𝗛', I: '𝗜',
    J: '𝗝', K: '𝗞', L: '𝗟', M: '𝗠', N: '𝗡', O: '𝗢', P: '𝗣', Q: '𝗤', R: '𝗥',
    S: '𝗦', T: '𝗧', U: '𝗨', V: '𝗩', W: '𝗪', X: '𝗫', Y: '𝗬', Z: '𝗭',
    '0': '𝟬', '1': '𝟭', '2': '𝟮', '3': '𝟯', '4': '𝟰',
    '5': '𝟱', '6': '𝟲', '7': '𝟳', '8': '𝟴', '9': '𝟵'
};

const SMALL_CAPS_MAP = {
    a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
    j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
    s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
    A: 'ᴀ', B: 'ʙ', C: 'ᴄ', D: 'ᴅ', E: 'ᴇ', F: 'ꜰ', G: 'ɢ', H: 'ʜ', I: 'ɪ',
    J: 'ᴊ', K: 'ᴋ', L: 'ʟ', M: 'ᴍ', N: 'ɴ', O: 'ᴏ', P: 'ᴘ', Q: 'ǫ', R: 'ʀ',
    S: 'ꜱ', T: 'ᴛ', U: 'ᴜ', V: 'ᴠ', W: 'ᴡ', X: 'x', Y: 'ʏ', Z: 'ᴢ'
};

function toBoldSans(text = '') {
    return String(text ?? '')
        .split('')
        .map((ch) => BOLD_SANS_MAP[ch] || ch)
        .join('');
}

function toTinyCaps(text = '') {
    return String(text ?? '')
        .split('')
        .map((ch) => SMALL_CAPS_MAP[ch] || ch)
        .join('');
}

function stripVehicleEmojis(str = '') {
    return String(str ?? '')
        .replace(VEHICLE_EMOJI_REGEX, '')
        .replace(/[ \t]{2,}/g, ' ');
}

function normalizeJidUser(jid = '') {
    const rawPart = String(jid || '').split('@')[0].split(':')[0];
    const digits = rawPart.replace(/\D/g, '');
    return digits || rawPart;
}

function resolveMentionJid(rawJidOrPhone = '') {
    const str = String(rawJidOrPhone || '').trim();
    if (!str) return null;
    if (str.includes('@')) return str;
    const digits = str.replace(/\D/g, '');
    return digits ? `${digits}@s.whatsapp.net` : null;
}

function extractMentionJidsFromText(text = '') {
    if (!text || typeof text !== 'string') return [];
    const matches = [...text.matchAll(/@(\d{5,16})\b/g)];
    return [...new Set(matches.map((m) => `${m[1]}@s.whatsapp.net`))];
}

function buildTinyCapsFooter(brandName = 'TRESFOR-XD') {
    const cleanBrand = stripVehicleEmojis(brandName).trim() || 'TRESFOR-XD';
    return `> *© ${toTinyCaps(`powered by ${cleanBrand}`)}*`;
}

function getUniversalNewsletterInfo() {
    const newsletterJid = UNIVERSAL_NEWSLETTER_JID;
    const newsletterName = stripVehicleEmojis(
        String(
            settings.newsletterName ||
            process.env.NEWSLETTER_NAME ||
            global.newsletterName ||
            UNIVERSAL_NEWSLETTER_NAME
        )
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

    const existingCtx = content.contextInfo && typeof content.contextInfo === 'object'
        ? content.contextInfo
        : {};
    const existingDirectMentions = Array.isArray(content.mentions) ? content.mentions : [];
    const existingCtxMentions = Array.isArray(existingCtx.mentionedJid) ? existingCtx.mentionedJid : [];
    const textMentions = extractMentionJidsFromText(content.text || content.caption || '');

    const mergedMentions = [
        ...new Set([
            ...existingDirectMentions,
            ...existingCtxMentions,
            ...textMentions,
            ...(Array.isArray(extraMentions) ? extraMentions : [extraMentions])
        ])
    ].filter(Boolean);

    const nl = getUniversalNewsletterInfo();

    return {
        ...content,
        ...(mergedMentions.length > 0 ? { mentions: mergedMentions } : {}),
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
    let normalized = stripVehicleEmojis(str)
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
    const clean = stripVehicleEmojis(line).replace(/\s+/g, ' ').trim();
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
    return stripVehicleEmojis(str)
        .replace(/┏━+❥+/g, '')
        .replace(/┗━+❥+/g, '')
        .replace(/━{4,}/g, '')
        .replace(/❄️🌹[^\n]*🌹❄️/g, '')
        .replace(/✩\s*Brought to you by ANICADE Tech/gi, '')
        .replace(/^┃\s?/gm, '')
        .trim();
}

function isAlreadyFramed(str = '') {
    return str.includes('╭┅┅┅『') && str.includes('┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷');
}

function resolveUserDisplay(options = {}) {
    const resolvedJid = resolveMentionJid(options.senderJid || options.senderTag);
    const num = normalizeJidUser(resolvedJid || options.senderTag || '');
    if (num) return `@${num}`;
    if (options.userDisplay && options.userDisplay !== '@User') {
        return stripVehicleEmojis(options.userDisplay).trim();
    }
    return '@User';
}

function formatUniversalText(rawText = '', options = {}) {
    const text = stripVehicleEmojis(String(rawText ?? '')).trim();
    if (!text) return text;

    const animeMode = isAnimeContext(text, options);
    const rawBrand = stripVehicleEmojis(options.botName || settings.botName || 'TRESFOR-XD')
        .normalize('NFKC')
        .toUpperCase()
        .trim() || 'TRESFOR-XD';
    const blockBrand = toBoldSans(rawBrand);
    const userDisplay = resolveUserDisplay(options);
    const prefix = options.prefix || settings.prefix || '.';
    const mode = options.mode || 'Public';
    const footer = buildTinyCapsFooter(rawBrand);

    const injectRealUser = (str) => {
        if (!userDisplay || userDisplay === '@User') return str;
        return str
            .replace(/┃ ⌬ 𝐔𝐬𝐞𝐫 : @User/g, `┃ ⌬ 𝐔𝐬𝐞𝐫 : ${userDisplay}`)
            .replace(/@User\b/g, userDisplay);
    };

    if (isAlreadyFramed(text)) {
        let framed = text.replace(
            /╭┅┅┅『 \*?[^』\n]+\*? 』┅┅┅┈⊷/g,
            `╭┅┅┅『 *${blockBrand}* 』┅┅┅┈⊷`
        );
        framed = injectRealUser(framed);
        framed = stripVehicleEmojis(framed);
        if (animeMode) {
            framed = replaceFlowersWithTorii(framed);
        }
        framed = framed.replace(/\n{3,}/g, '\n\n').trim();
        if (!framed.includes('> *©')) {
            return `${framed}\n\n${footer}`;
        }
        return framed;
    }

    const stripped = injectRealUser(stripLegacyDecorations(text));
    const compacted = compactSpacing(stripped, animeMode);
    const bodyLines = formatWrappedBodyLines(compacted, options.maxLineWidth || MAX_BOX_LINE_WIDTH);

    return [
        `╭┅┅┅『 *${blockBrand}* 』┅┅┅┈⊷`,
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

    const senderMention = resolveMentionJid(options.senderJid || options.senderTag);
    const extraMentions = [
        ...(Array.isArray(options.mentions) ? options.mentions : []),
        ...(senderMention ? [senderMention] : [])
    ];

    return attachUniversalContext(updated, extraMentions);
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
        const activeOptions = {
            ...(sock.__tresforUniversalOptions || {}),
            ...(sock.__tresforStyleMeta || {})
        };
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
    toBoldSans,
    toTinyCaps,
    stripVehicleEmojis,
    normalizeJidUser,
    resolveMentionJid,
    extractMentionJidsFromText,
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
