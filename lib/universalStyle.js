/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/universalStyle.js
 * Description : Universal runtime wrapper for @whiskeysockets/baileys that
 *               enforces the TRESFOR-XD Unicode frame, bold-sans header title,
 *               word-wrapped box lines, compact spacing, vehicle-emoji removal,
 *               anime flower-to-⛩ replacement, tiny-caps footer, universal
 *               newsletter context, and channel auto-react across all sessions.
 * ============================================================================ */

const settings = require('../settings');
const { normalizeMentionsInContent } = require('./mentionTarget');

const UNIVERSAL_NEWSLETTER_JID = '120363426535495815@newsletter';
const UNIVERSAL_NEWSLETTER_NAME = 'TRESFOR-XD • ANICADE™ TECH';
const UNIVERSAL_NEWSLETTER_MSG_ID = 101;
// Total visual width of a framed line, borders included. Owner tested
// on WhatsApp: 26-column ┅ lines overflow the phone bubble and wrap
// mid-border. 22 is the standard width that fits without looking short.
const FRAME_WIDTH = 22;
// Body text wraps much wider than the border: ┅ glyphs render wide, so a
// 22-column border already spans the WhatsApp bubble, while 22 columns of
// normal text fills barely half of it and forces 3-words-per-line bulk
// (welcome/description messages became a wall needing "Read more").
// 38 columns of body text matches the border's on-screen width and lets
// sentences flow naturally (~6 words per line).
const BODY_WIDTH = 38;
const MAX_BOX_LINE_WIDTH = BODY_WIDTH;
const MAX_REACTED_CACHE_SIZE = 2500;

const FLOWER_EMOJI_REGEX = /[🌸🌹🌺🌻🌷💐🌼🪷🏵️]/gu;
const VEHICLE_EMOJI_REGEX = /[\u{1F680}-\u{1F6FF}\u{1F9BC}\u{1F9BD}\u{1F6FA}\u{1F6FC}\u{1F3CD}\u{1F3CE}\u{1F697}-\u{1F6A2}\u{26F4}\u{26F5}]/gu;

const CHANNEL_AUTO_REACT_EMOJIS = ['❤️', '🔥', '👏', '😮', '😂', '🙏', '💯', '✨', '⚡', '🎉', '💚', '👍'];
let channelReactionCursor = 0;
const reactedChannelPosts = new Set();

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

function getSafeChannelReactionPool(customPool = null) {
    const source = Array.isArray(customPool) && customPool.length > 0
        ? customPool
        : CHANNEL_AUTO_REACT_EMOJIS;
    const cleaned = source
        .map((emoji) => stripVehicleEmojis(String(emoji ?? '')).trim())
        .filter(Boolean);
    return cleaned.length > 0 ? cleaned : ['⚡', '🔥'];
}

function pickChannelReactionEmoji(seed = '', customPool = null) {
    const pool = getSafeChannelReactionPool(customPool);
    // Accept a message/key object too: String(object) is constant, which
    // previously made every channel reaction the same emoji.
    const str = seed && typeof seed === 'object'
        ? String(seed.key?.server_id || seed.key?.id || seed.server_id || seed.id || '')
        : String(seed || '');
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
    }
    // Cursor guarantees consecutive posts change emoji even if IDs hash alike.
    channelReactionCursor = (channelReactionCursor + 1) % pool.length;
    return pool[(Math.abs(hash) + channelReactionCursor) % pool.length];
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

function extractMentionJidsFromText() {
    // Intentionally disabled to prevent cross-chat or stale mention leaks
    return [];
}

function buildTinyCapsFooter(brandName = 'TRESFOR-XD', verb = 'powered') {
    const cleanBrand = stripVehicleEmojis(String(brandName).normalize('NFKC')).trim() || 'TRESFOR-XD';
    const cleanVerb = String(verb || 'powered').toLowerCase() === 'downloaded' ? 'downloaded' : 'powered';
    return `> *© ${toTinyCaps(`${cleanVerb} by ${cleanBrand}`)}*`;
}

// Media-download commands (menu MEDIA DOWNLOADS + aliases + tap-choice
// prefixes). Their messages/captions say "downloaded by TRESFOR-XD";
// every other command keeps "powered by TRESFOR-XD".
const DOWNLOADER_COMMANDS = new Set([
    'song', 'play', 'music', 'mp3', 'ytmp3', 'yts', 'spotify',
    'video', 'yvideo', 'yt', 'ytmp4', 'mp4',
    'tt', 'tiktok', 'ttdl', 'ttmp3', 'tiktoksearch',
    'ig', 'instagram', 'igdl', 'insta', 'igs', 'igsc',
    'fb', 'facebook', 'fbdl', 'fbmp3',
    'pin', 'pinterest', 'pindl',
    'apk', 'movie', 'drama', 'cartoon',
    'dl', 'dl2', 'megadl', 'download', 'downloader', 'fetch',
    'gdrive', 'gdl', 'docfind', 'doc', 'gitclone', 'srepo',
    'twitter', 'xdl', 'reddit', 'soundcloud', 'mediafire', 'capcut', 'threads'
]);

function isDownloaderCommand(command = '') {
    return DOWNLOADER_COMMANDS.has(normalizeCommandName(command));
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

function attachUniversalContext(content = {}, _extraMentions = []) {
    if (!content || typeof content !== 'object') return content;

    const existingCtx = content.contextInfo && typeof content.contextInfo === 'object'
        ? { ...content.contextInfo }
        : {};

    // Strip any inherited/leaked mentionedJid unless explicitly requested on content.mentions
    delete existingCtx.mentionedJid;

    const explicitMentions = Array.isArray(content.mentions)
        ? [...new Set(content.mentions.filter(Boolean))]
        : [];

    const nl = getUniversalNewsletterInfo();
    const nextContent = {
        ...content,
        contextInfo: {
            ...existingCtx,
            forwardingScore: existingCtx.forwardingScore ?? 999,
            isForwarded: existingCtx.isForwarded ?? true,
            forwardedNewsletterMessageInfo: {
                ...(existingCtx.forwardedNewsletterMessageInfo || {}),
                newsletterJid: nl.newsletterJid,
                newsletterName: nl.newsletterName,
                serverMessageId: nl.serverMessageId
            }
        }
    };

    if (explicitMentions.length > 0) {
        nextContent.mentions = explicitMentions;
        nextContent.contextInfo.mentionedJid = explicitMentions;
    } else {
        delete nextContent.mentions;
    }

    return nextContent;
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

/**
 * Visual column width as WhatsApp roughly renders it: emoji and wide
 * glyphs count 2, combining marks / variation selectors / ZWJ count 0,
 * everything else (including bold-sans and box-drawing) counts 1.
 * String.length is wrong here: bold-sans letters are surrogate pairs.
 */
function visualWidth(str = '') {
    let width = 0;
    for (const ch of String(str)) {
        const cp = ch.codePointAt(0);
        if (cp === 0x200d || cp === 0xfe0f || (cp >= 0x0300 && cp <= 0x036f)) continue;
        if (
            cp >= 0x1f000 ||                       // emoji planes
            (cp >= 0x2600 && cp <= 0x27bf) ||      // misc symbols / dingbats
            (cp >= 0x2b00 && cp <= 0x2bff) ||
            (cp >= 0x1100 && cp <= 0x115f) ||      // wide CJK
            (cp >= 0x2e80 && cp <= 0xa4cf) ||
            (cp >= 0xac00 && cp <= 0xd7a3) ||
            (cp >= 0xf900 && cp <= 0xfaff) ||
            (cp >= 0xfe30 && cp <= 0xfe6f) ||
            (cp >= 0xff00 && cp <= 0xff60)
        ) {
            width += 2;
        } else {
            width += 1;
        }
    }
    return width;
}

function truncateVisual(str = '', maxWidth = FRAME_WIDTH) {
    let out = '';
    for (const ch of String(str)) {
        if (visualWidth(out + ch) > maxWidth) break;
        out += ch;
    }
    return out.trimEnd();
}

// Pad a frame edge line with ┅ so every border ends in the same column.
function padFrameEdge(base, width = FRAME_WIDTH) {
    // No forced extra dash: long titles already fill the frame, and
    // the *bold* markers in headers are not rendered by WhatsApp.
    const dashes = Math.max(0, width - visualWidth(base) - 2);
    return `${base}${'┅'.repeat(dashes)}┈⊷`;
}

function frameHeaderLine(brand, width = FRAME_WIDTH) {
    // Keep the exact frame glyphs, but give longer command titles
    // (e.g. "Song Download", "Group Promotion") room by using fewer
    // leading dashes so the header fits the 22-column frame.
    let title = String(brand || '').trim();
    const maxTitle = Math.max(8, width - 7);
    if (visualWidth(title) > maxTitle) title = truncateVisual(title, maxTitle);
    const dashes = visualWidth(title) <= 6 ? 3 : visualWidth(title) <= 9 ? 2 : 1;
    return padFrameEdge(`╭${'┅'.repeat(dashes)}『 *${title}* 』`, width);
}

// Human title shown in the box header for each command, replacing the
// old "Mode: Public" line on every response. Unknown commands fall
// back to a prettified version of the command name.
const COMMAND_TITLES = {
    menu: 'Menu', help: 'Help', ping: 'Ping', alive: 'Alive',
    owner: 'Owner', info: 'Bot Info', botinfo: 'Bot Info',
    song: 'Song Download', play: 'Song Download', music: 'Song Download',
    spotify: 'Spotify', video: 'Video Download', yvideo: 'Video Download',
    yt: 'Video Download', ytmp4: 'Video Download', ytmp3: 'Song Download',
    tt: 'TikTok Download', tiktok: 'TikTok Download',
    ig: 'Instagram DL', instagram: 'Instagram DL',
    fb: 'Facebook DL', facebook: 'Facebook DL',
    twitter: 'Twitter DL', dl: 'Downloader', download: 'Downloader',
    sticker: 'Sticker', simage: 'Sticker Image', toaudio: 'Audio Convert',
    ai: 'AI Chat', gpt: 'AI Chat', imagine: 'AI Image', image: 'Image',
    wallpaper: 'Wallpaper', waifu: 'Waifu', anime: 'Anime',
    weather: 'Weather', news: 'News', translate: 'Translate',
    tts: 'Text To Speech', transcribe: 'Transcribe', invoice: 'Invoice', mybookings: 'My Bookings', cancelbooking: 'Cancel Booking', book: 'Book Appointment', lyrics: 'Lyrics', shazam: 'Song Finder',
    movie: 'Movie', docfind: 'Doc Finder', pdf: 'PDF Tools',
    qr: 'QR Code', qrcode: 'QR Code', url: 'Media URL', vv: 'View Once',
    viewonce: 'View Once', antidelete: 'Anti-Delete',
    kick: 'Group Kick', add: 'Add Member', promote: 'Group Promotion', demote: 'Group Demotion',
    mute: 'Group Mute', unmute: 'Group Unmute', warn: 'Warn', ban: 'Ban', unban: 'Unban',
    tagall: 'Tag All', hidetag: 'Hide Tag', antilink: 'Anti-Link',
    welcome: 'Welcome', goodbye: 'Goodbye', groupinfo: 'Group Info',
    admins: 'Admins', link: 'Group Link', revoke: 'Revoke Link',
    ttt: 'Tic Tac Toe', tictactoe: 'Tic Tac Toe', hangman: 'Hangman',
    connect4: 'Connect 4', guess: 'Guess Game', quiz: 'Quiz',
    horoscope: 'Horoscope', bibleverse: 'Bible Verse', surah: 'Surah',
    praytime: 'Prayer Times', cricket: 'Cricket', vote: 'Vote',
    font: 'Font Style', girldp: 'Girl DP', boydp: 'Boy DP',
    sound: 'Sound Effect', upscale: 'Upscale', logo: 'Logo Maker',
    mode: 'Bot Mode', settings: 'Settings', status: 'Bot Status',
    update: 'Update', restart: 'Restart', broadcast: 'Broadcast',
    minibot: 'Mini Bot', linksite: 'Link Site', paircode: 'Pair Code',
    session: 'Session', deploy: 'Deploy', channel: 'Channel Growth',
    academy: 'Academy', cv: 'CV Generator', calc: 'Calculator',
    define: 'Dictionary', wiki: 'Wikipedia', google: 'Google Search',
    screenshot: 'Screenshot', shorten: 'Shorten URL', alive2: 'Alive'
};

function normalizeCommandName(command = '') {
    return String(command || '')
        .trim()
        .toLowerCase()
        .replace(/^[.!/#]+/, '')
        .split(/\s+/)[0]
        .split(':')[0]
        .replace(/\?+$/, '')
        .replace(/[_-]+/g, '');
}

function commandTitleFor(command = '') {
    let name = normalizeCommandName(command);
    if (!name) return '';
    if (COMMAND_TITLES[name]) return COMMAND_TITLES[name];
    // Numbered variants (girldp7, font42) use the base command title.
    const base = name.replace(/\d+$/, '');
    if (base && COMMAND_TITLES[base]) return COMMAND_TITLES[base];
    const pretty = (base || name)
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/([a-z])(\d)/g, '$1 $2')
        .split(/\s+/)
        .map((w) => {
            if (/^(ai|dp|qr|url|id|yt|ig|fb|tt|pdf|cv)$/i.test(w)) return w.toUpperCase();
            return w.charAt(0).toUpperCase() + w.slice(1);
        })
        .join(' ');
    return pretty || '';
}

function frameDividerLine(width = FRAME_WIDTH) {
    return `┣${'┅'.repeat(Math.max(1, width - 3))}┈⊷`;
}

function frameBottomLine(width = FRAME_WIDTH) {
    return `┗${'┅'.repeat(Math.max(1, width - 3))}┈⊷`;
}

function frameSectionHeaderLine(title, width = FRAME_WIDTH) {
    let cleanTitle = String(title || '').trim();
    const maxTitle = Math.max(8, width - 7);
    if (visualWidth(cleanTitle) > maxTitle) {
        cleanTitle = cleanTitle.replace(/PROTECTION/i, 'PROTECT');
    }
    if (visualWidth(cleanTitle) > maxTitle) {
        // Drop leading emoji/symbols before truncating the words.
        cleanTitle = cleanTitle.replace(/^[\p{Extended_Pictographic}\u2600-\u27bf\ufe0f\s]+/u, '').trim();
    }
    cleanTitle = truncateVisual(cleanTitle, maxTitle);
    return padFrameEdge(`┣┅╭┅『 ${cleanTitle} 』`, width);
}

function frameSectionFooterLine(width = FRAME_WIDTH) {
    return padFrameEdge('┃ ╰', width);
}

function splitLongWord(word, maxWidth) {
    const chunks = [];
    let current = '';
    for (const ch of word) {
        if (current && visualWidth(current + ch) > maxWidth) {
            chunks.push(current);
            current = ch;
        } else {
            current += ch;
        }
    }
    if (current) chunks.push(current);
    return chunks;
}

function wrapLineToWidth(line = '', maxWidth = BODY_WIDTH) {
    const clean = stripVehicleEmojis(line).replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    if (visualWidth(clean) <= maxWidth) return [clean];

    const chunks = [];
    let current = '';
    const pushCurrent = () => {
        if (current) chunks.push(current);
        current = '';
    };

    for (const word of clean.split(' ')) {
        // Mention tokens (@<digits>) are atomic: splitting one across
        // lines breaks the WhatsApp mention and prints raw fragments
        // (the .ship "@2077… 0 ❤️" bug). Keep it whole on its own
        // chunk; WhatsApp renders it as the member's shorter name.
        // Links are atomic too: splitting a URL across lines breaks it
        // (anime commands showed cut-off links). A link always gets its
        // own whole line, however long, so it stays tappable.
        if (/^(?:https?:\/\/|www\.)\S+$/i.test(word)) {
            pushCurrent();
            chunks.push(word);
            continue;
        }
        if (/^@\d{7,15}$/.test(word) && visualWidth(word) > maxWidth) {
            pushCurrent();
            chunks.push(word);
            continue;
        }
        if (visualWidth(word) > maxWidth) {
            pushCurrent();
            const pieces = splitLongWord(word, maxWidth);
            chunks.push(...pieces.slice(0, -1));
            current = pieces[pieces.length - 1] || '';
            continue;
        }
        const candidate = current ? `${current} ${word}` : word;
        if (visualWidth(candidate) <= maxWidth) {
            current = candidate;
        } else {
            pushCurrent();
            current = word;
        }
    }
    pushCurrent();
    return chunks;
}

// Wrap one body line inside the frame, keeping its bullet/border prefix
// and hanging-indent continuations so nothing wraps in WhatsApp itself.
function wrapFramedLine(content, firstPrefix, contPrefix, width = BODY_WIDTH) {
    const text = String(content || '').trim();
    if (!text) return ['┃'];
    if (/^(?:https?:\/\/|www\.)\S+$/i.test(text)) {
        // URLs must stay intact to remain tappable; they are the one
        // deliberate exception to the frame width.
        return [`┃ ${text}`];
    }
    const available = Math.max(16, width - visualWidth(firstPrefix));
    return wrapLineToWidth(text, available).map((segment, idx) =>
        `${idx === 0 ? firstPrefix : contPrefix}${segment}`.trimEnd()
    );
}

function formatWrappedBodyLines(cleanedText = '', maxWidth = BODY_WIDTH) {
    const width = Math.max(maxWidth || BODY_WIDTH, BODY_WIDTH);
    const output = [];

    for (const rawLine of String(cleanedText).split('\n')) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
            if (output.length > 0 && output[output.length - 1] !== '┃') {
                output.push('┃');
            }
            continue;
        }

        const bulletMatch = trimmed.match(/^(?:[-*•✩]|┣\s*❏)\s+(.*)$/);
        if (bulletMatch) {
            output.push(...wrapFramedLine(bulletMatch[1], '┃ ┣ ❏ ', '┃   ', width));
        } else {
            output.push(...wrapFramedLine(trimmed, '┃ ', '┃ ', width));
        }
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
        .replace(/^┃\s*⌬\s*(?:𝐔𝐬𝐞𝐫)\s*:[^\n]*$/gim, '')
        .replace(/^┃\s?/gm, '')
        .trim();
}

function isAlreadyFramed(str = '') {
    // Any dash count: hardcoded frames in commands get re-aligned
    // to FRAME_WIDTH by reframeFramedText.
    return /╭┅+『/.test(str) && /┗┅+┈⊷/.test(str);
}

/**
 * Re-align an already-framed message (menu, card, banner) to the frame
 * width: every border/divider ends in the same column and long body
 * lines wrap inside the frame instead of wrapping in WhatsApp.
 */
function reframeFramedText(text, { blockBrand, mode, footer, animeMode, keepMode = false }) {
    const out = [];
    let sawMode = false;

    for (const rawLine of String(text).split('\n')) {
        const line = stripVehicleEmojis(rawLine).trimEnd();
        const trimmed = line.trim();

        if (!trimmed) continue;
        if (/^>\s*\*©/.test(trimmed)) continue; // footer re-added below
        if (/^┃\s*⌬\s*(?:𝐔𝐬𝐞𝐫)\s*:/.test(trimmed)) continue;

        if (/^╭┅+『.*』┅*┈⊷$/.test(trimmed)) {
            out.push(frameHeaderLine(blockBrand));
            continue;
        }
        if (/^┣┅╭┅『\s*(.+?)\s*』┅*┈⊷$/.test(trimmed)) {
            const title = trimmed.match(/^┣┅╭┅『\s*(.+?)\s*』┅*┈⊷$/)[1];
            out.push(frameSectionHeaderLine(title));
            continue;
        }
        if (/^┣┅+┈⊷$/.test(trimmed)) {
            out.push(frameDividerLine());
            continue;
        }
        if (/^┃\s*╰┅+┈⊷$/.test(trimmed)) {
            out.push(frameSectionFooterLine());
            continue;
        }
        if (/^┗┅+┈⊷$/.test(trimmed)) {
            out.push(frameBottomLine());
            continue;
        }
        if (trimmed === '┃') {
            if (out.length && out[out.length - 1] !== '┃') out.push('┃');
            continue;
        }

        const bullet = trimmed.match(/^┃\s*┣\s*❏\s*(.*)$/);
        if (bullet) {
            out.push(...wrapFramedLine(bullet[1], '┃ ┣ ❏ ', '┃   '));
            continue;
        }
        const star = trimmed.match(/^┃\s*✩\s*(.*)$/);
        if (star) {
            out.push(...wrapFramedLine(star[1], '┃ ✩ ', '┃   '));
            continue;
        }
        const meta = trimmed.match(/^┃\s*⌬\s*(.*)$/);
        if (meta) {
            if (/𝐌𝐨𝐝𝐞/.test(meta[1])) {
                sawMode = true;
                // Mode line only survives in the menu header fields;
                // command responses show the command title instead.
                if (!keepMode) continue;
            }
            // Header field lines (Owner/Commands/Runtime/Prefix/Mode/
            // Version/Status/Deploy/Powered) are designed as single
            // lines; wrapping them would break values like the deploy
            // link. Keep them exactly as built.
            out.push(`┃ ⌬ ${meta[1]}`);
            continue;
        }
        const bordered = trimmed.match(/^┃\s?(.*)$/);
        if (bordered) {
            out.push(...wrapFramedLine(bordered[1], '┃ ', '┃ '));
            continue;
        }
        out.push(...wrapFramedLine(trimmed, '┃ ', '┃ '));
    }

    if (keepMode && !sawMode && out.length > 1) {
        out.splice(1, 0, `┃ ⌬ 𝐌𝐨𝐝𝐞 : ${mode}`);
    }
    if (!out.some((l) => /^┗┅+┈⊷$/.test(l))) {
        out.push(frameBottomLine());
    }

    let framed = out.join('\n');
    if (animeMode) framed = replaceFlowersWithTorii(framed);
    return `${framed}\n\n${footer}`;
}


// System/moderation/group-event messages may arrive with stale style
// meta from the last command run on the socket (e.g. a promotion event
// after .song must NOT be titled "Song Download"). Title them by their
// own content, checked before the command meta. NFKC turns the bold
// banner glyphs (𝐆𝐑𝐎𝐔𝐏 𝐏𝐑𝐎𝐌𝐎𝐓𝐈𝐎𝐍) into plain ASCII for matching.
function inferSystemTitle(text = '', commandName = '') {
    const t = String(text || '').normalize('NFKC');
    if (/GROUP PROMOTION|\bpromoted\b/i.test(t)) return 'Group Promotion';
    if (/GROUP DEMOTION|\bdemoted\b/i.test(t)) return 'Group Demotion';
    if (/links are not allowed|removed for posting a link|link warnings|ANTI[- ]?LINK/i.test(t)) return 'Anti-Link';
    if (/DELETED MESSAGE|deleted message|ANTI[- ]?DELETE/i.test(t)) return 'Anti-Delete';
    if (/GROUP KICK|was kicked|has been kicked/i.test(t)) return 'Group Kick';
    if (/GROUP UNMUTE|has been unmuted|group (?:is )?unmuted/i.test(t)) return 'Group Unmute';
    if (/GROUP MUTE|has been muted|group (?:is )?muted/i.test(t)) return 'Group Mute';
    if (/was removed\.|group guard|anti-?spam|flooding/i.test(t)) return 'Group Guard';
    if (/Welcome\s*:/i.test(t)) return 'Welcome';
    if (/Goodbye\s*:/i.test(t) || /GOODBYE\s*$/m.test(t)) return 'Goodbye';
    // Weak keywords only when no real (non-group) command is active, so
    // e.g. song lyrics containing "welcome" keep their command title.
    const groupCmds = ['','promote','demote','kick','add','remove','mute','unmute','welcome','goodbye','antilink','antidelete','warn','ban','unban','tagall','hidetag','groupinfo','groupmanage','settings','mode'];
    if (!groupCmds.includes(normalizeCommandName(commandName))) return '';
    if (/\bwelcome\b/i.test(t)) return 'Welcome';
    if (/goodbye|has left the group|left the group/i.test(t)) return 'Goodbye';
    if (/added to the group|joined the group|new member/i.test(t)) return 'Add Member';
    if (/GROUP (?:SETTINGS|MANAGE|NAME|DESC|PHOTO|INFO)|group settings/i.test(t)) return 'Group Settings';
    if (/\bwarn(?:ed|ing)?\b/i.test(t)) return 'Warn';
    if (/\b(?:un)?banned\b/i.test(t)) return 'Ban';
    if (/tag ?all|everyone/i.test(t) && /@/.test(t)) return 'Tag All';
    return '';
}

function formatUniversalText(rawText = '', options = {}) {
    const text = stripVehicleEmojis(String(rawText ?? '')).trim();
    if (!text) return text;
    const animeMode = isAnimeContext(text, options);
    const rawBrand = stripVehicleEmojis(options.botName || settings.botName || 'TRESFOR-XD')
        .normalize('NFKC')
        .toUpperCase()
        .trim() || 'TRESFOR-XD';
    const mode = options.mode || 'Public';
    const width = Math.max(options.maxLineWidth || BODY_WIDTH, BODY_WIDTH);
    // Header shows the command being used (e.g. Song Download), not
    // "Mode: Public". Menu/help keep their Mode header field.
    const commandName = normalizeCommandName(options.command || '');
    const footerVerb = options.footerVerb || (isDownloaderCommand(commandName) ? 'downloaded' : 'powered');
    const footer = buildTinyCapsFooter(rawBrand, footerVerb);
    const keepMode = options.keepMode === true || commandName === 'menu' || commandName === 'help';
    const rawTitle = stripVehicleEmojis(options.commandTitle || options.title || inferSystemTitle(text, commandName) || commandTitleFor(commandName) || '')
        .normalize('NFKC')
        .trim();
    const blockBrand = toBoldSans(rawTitle || rawBrand);

    if (isAlreadyFramed(text)) {
        return reframeFramedText(text, { blockBrand, mode, footer, animeMode, keepMode });
    }

    const stripped = stripLegacyDecorations(text);
    const compacted = compactSpacing(stripped, animeMode);
    const bodyLines = formatWrappedBodyLines(compacted, width);

    return [
        frameHeaderLine(blockBrand),
        frameDividerLine(),
        ...bodyLines,
        frameBottomLine(),
        ``,
        footer
    ].join('\n');
}

function applyUniversalStyleToContent(content = {}, options = {}) {
    if (!content || typeof content !== 'object') return content;
    // Plain-text messages (business mode): no frame, no channel context.
    if (content.plainText) {
        const { plainText, ...rest } = content;
        if (rest.contextInfo) {
            const ctx = { ...rest.contextInfo };
            delete ctx.forwardedNewsletterMessageInfo;
            delete ctx.forwardingScore;
            delete ctx.isForwarded;
            rest.contextInfo = ctx;
        }
        return rest;
    }

    const updated = { ...content };

    if (typeof updated.text === 'string' && updated.text.trim()) {
        updated.text = formatUniversalText(updated.text, options);
    }

    if (typeof updated.caption === 'string' && updated.caption.trim()) {
        updated.caption = formatUniversalText(updated.caption, options);
    }

    return attachUniversalContext(updated);
}

async function reactToChannelPostSafely(sock, msg, options = {}) {
    if (!sock || !msg?.key || !msg?.message) return false;
    if (msg.message.reactionMessage) return false;

    const remoteJid = String(msg.key.remoteJid || '');
    if (!remoteJid.endsWith('@newsletter')) return false;

    // Owner rule: auto-react ONLY on the one configured main channel.
    // Any other channel the linked number follows is ignored, always.
    const targetJid = String(options.targetNewsletterJid || UNIVERSAL_NEWSLETTER_JID);
    if (remoteJid !== targetJid) return false;

    const sessionId = normalizeJidUser(sock?.user?.id || sock?.user?.lid || 'default');
    const serverId = String(msg.key.server_id || msg.key.serverId || '');
    const msgId = String(msg.key.id || serverId || '');
    const dedupeKey = `${sessionId}::${remoteJid}::${serverId || msgId}`;
    if ((serverId || msgId) && reactedChannelPosts.has(dedupeKey)) return false;
    if (serverId || msgId) {
        reactedChannelPosts.add(dedupeKey);
        if (reactedChannelPosts.size > MAX_REACTED_CACHE_SIZE) {
            reactedChannelPosts.delete(reactedChannelPosts.values().next().value);
        }
    }

    const emoji = options.emoji || pickChannelReactionEmoji(msg, options.emojis);
    try {
        // Channel reactions need the dedicated newsletter API with the
        // post's server_id; a plain chat-style react can appear to send
        // yet never register/show on the channel (owner-reported).
        if (serverId && typeof sock.newsletterReactMessage === 'function') {
            await sock.newsletterReactMessage(remoteJid, serverId, emoji);
        } else if (typeof sock.sendMessage === 'function') {
            await sock.sendMessage(remoteJid, {
                react: { text: emoji, key: { ...msg.key, server_id: serverId || undefined } }
            });
        } else {
            throw new Error('No newsletter reaction API on socket');
        }
        return true;
    } catch (err) {
        // Allow a later duplicate upsert/update to retry instead of
        // permanently swallowing a failed reaction.
        reactedChannelPosts.delete(dedupeKey);
        console.warn('[CHANNEL-AUTOREACT] Skipped:', err?.message || err);
        return false;
    }
}

function installChannelAutoReact(sock, options = {}) {
    if (!sock?.ev || typeof sock.ev.on !== 'function') return sock;
    const opts = typeof options === 'string'
        ? { targetNewsletterJid: options }
        : (options || {});

    sock.__tresforChannelAutoReactOpts = {
        ...(sock.__tresforChannelAutoReactOpts || {}),
        ...opts
    };

    if (sock.__tresforChannelAutoReactInstalled) return sock;
    sock.__tresforChannelAutoReactInstalled = true;

    sock.ev.on('messages.upsert', async (upsert) => {
        const list = Array.isArray(upsert?.messages) ? upsert.messages : [];
        for (const m of list) {
            if (!m?.message) continue;
            await reactToChannelPostSafely(sock, m, sock.__tresforChannelAutoReactOpts || {});
        }
    });

    return sock;
}

function installUniversalStyle(sock, options = {}) {
    if (!sock || typeof sock.sendMessage !== 'function') return sock;

    try {
        installChannelAutoReact(sock, {
            targetNewsletterJid: UNIVERSAL_NEWSLETTER_JID,
            strictTarget: true
        });
    } catch (_) {}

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
        const mentionSafe = isNewsletterTarget
            ? content
            : await normalizeMentionsInContent(sock, jid, content);
        const styledContent = isNewsletterTarget
            ? mentionSafe
            : applyUniversalStyleToContent(mentionSafe, activeOptions);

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
    FRAME_WIDTH,
    BODY_WIDTH,
    visualWidth,
    truncateVisual,
    frameHeaderLine,
    frameDividerLine,
    frameBottomLine,
    frameSectionHeaderLine,
    frameSectionFooterLine,
    wrapFramedLine,
    reframeFramedText,
    CHANNEL_AUTO_REACT_EMOJIS,
    toBoldSans,
    toTinyCaps,
    commandTitleFor,
    inferSystemTitle,
    normalizeCommandName,
    stripVehicleEmojis,
    pickChannelReactionEmoji,
    normalizeJidUser,
    resolveMentionJid,
    extractMentionJidsFromText,
    buildTinyCapsFooter,
    DOWNLOADER_COMMANDS,
    isDownloaderCommand,
    getUniversalNewsletterInfo,
    attachUniversalContext,
    replaceFlowersWithTorii,
    compactSpacing,
    wrapLineToWidth,
    formatWrappedBodyLines,
    formatUniversalText,
    applyUniversalStyleToContent,
    reactToChannelPostSafely,
    installChannelAutoReact,
    installUniversalStyle
};
