/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : main.js
 * Description : Core WhatsApp message router, command dispatcher, group event
 *               handler, status updater, status saver, broadcast, silent join
 *               history, auto admin history share, muted strike removal, anime
 *               wallpaper, anime index, random anime rec, command hourglass
 *               auto-react, channel auto-react, mini-bot dispatch, temp guard,
 *               always-on moderation guards, sudo antidelete reports, stale-msg
 *               filter, anti-copyright identity lock, link-spam burst guard,
 *               and .cmdguide command.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');

// Redirect temp storage away from system /tmp
const customTemp = path.join(process.cwd(), 'temp');
if (!fs.existsSync(customTemp)) fs.mkdirSync(customTemp, { recursive: true });
process.env.TMPDIR = customTemp;
process.env.TEMP = customTemp;
process.env.TMP = customTemp;

// ============================================================================
// ANTI-COPYRIGHT / IDENTITY LOCK & STALE MESSAGE GUARD
// ============================================================================
const ENFORCED_BOT_NAME = 'TRESFOR-XD';
const ENFORCED_POWERED_BY = 'ANICADE™ TECH';
const ENFORCED_OWNER = 'Tresfor Wrld';
const BOT_BOOT_TIMESTAMP_SEC = Math.floor(Date.now() / 1000);
const MAX_MESSAGE_AGE_SEC = 120;

// ============================================================================
// DEFAULT CONSOLE UI OVERRIDE (TRESFOR-XD STANDARD FORMAT)
// Set CONSOLE_CARD_UI=false in env to disable if needed.
// ============================================================================
const CONSOLE_CARD_ENABLED = process.env.CONSOLE_CARD_UI !== 'false';
const RAW_CONSOLE = {
    log: console.log.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console)
};
let isFormattingConsoleCard = false;

function buildConsoleCard(title, rows = [], options = {}) {
    const { isError = false, isWarn = false, includeFooter = true } = options;
    const levelLabel = isError ? 'ERROR' : (isWarn ? 'WARN' : 'INFO');
    const cleanTitle = String(title || 'LOG').trim().toUpperCase();

    const formattedRows = (Array.isArray(rows) ? rows : [String(rows ?? '')])
        .flatMap((entry) => String(entry ?? '').split('\n'))
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            const sepIndex = line.indexOf(' : ');
            if (sepIndex !== -1) {
                const key = line.slice(0, sepIndex).trim().padEnd(10, ' ');
                const val = line.slice(sepIndex + 3).trim();
                return `  ${key} : ${val}`;
            }
            return `  - ${line}`;
        });

    const header = [
        '+------------------------------------------+',
        `| TRESFOR-XD  |  ${levelLabel.padEnd(5, ' ')}  |  ${cleanTitle.padEnd(16, ' ')} |`,
        '+------------------------------------------+'
    ].join('\n');

    const body = formattedRows.join('\n');
    const footer = includeFooter ? '\n+------------------------------------------+' : '';

    return body ? `${header}\n${body}${footer}` : `${header}${footer}`;
}

function logCommandCard(title, rows = [], options = {}) {
    if (!CONSOLE_CARD_ENABLED) {
        RAW_CONSOLE.log(`[${title}]`, ...rows);
        return;
    }
    const card = buildConsoleCard(title, rows, options);
    isFormattingConsoleCard = true;
    try {
        if (options.isError) {
            RAW_CONSOLE.error(card);
        } else if (options.isWarn) {
            RAW_CONSOLE.warn(card);
        } else {
            RAW_CONSOLE.log(card);
        }
    } finally {
        isFormattingConsoleCard = false;
    }
}

if (CONSOLE_CARD_ENABLED) {
    const installConsoleOverride = (levelName, targetFn, opts) => {
        console[levelName] = (...args) => {
            if (isFormattingConsoleCard) {
                return targetFn(...args);
            }
            const messageStr = args
                .map((item) => {
                    if (item instanceof Error) return item.stack || item.message;
                    if (typeof item === 'object' && item !== null) {
                        try {
                            return JSON.stringify(item);
                        } catch (_) {
                            return String(item);
                        }
                    }
                    return String(item);
                })
                .join(' ')
                .trim();

            if (!messageStr) return;
            if (messageStr.startsWith('+------------------------------------------+')) {
                return targetFn(messageStr);
            }

            const title =
                levelName === 'error'
                    ? 'CONSOLE ERROR'
                    : (levelName === 'warn' ? 'CONSOLE WARN' : 'CONSOLE LOG');

            logCommandCard(title, [messageStr], opts);
        };
    };

    installConsoleOverride('log', RAW_CONSOLE.log, { isError: false, isWarn: false });
    installConsoleOverride('warn', RAW_CONSOLE.warn, { isError: false, isWarn: true });
    installConsoleOverride('error', RAW_CONSOLE.error, { isError: true, isWarn: false });
}

// Auto-cleaner every 3 hours
const tempCleanerTimer = setInterval(() => {
    fs.readdir(customTemp, (err, files) => {
        if (err) return;
        for (const file of files) {
            const filePath = path.join(customTemp, file);
            fs.stat(filePath, (statErr, stats) => {
                if (!statErr && Date.now() - stats.mtimeMs > 3 * 60 * 60 * 1000) {
                    fs.unlink(filePath, () => { });
                }
            });
        }
    });
    logCommandCard('TEMP GUARD', ['Temp folder auto-cleaned']);
}, 3 * 60 * 60 * 1000);
if (typeof tempCleanerTimer.unref === 'function') tempCleanerTimer.unref();

// ============================================================================
// CORE & LIBRARY IMPORTS
// ============================================================================
const settings = require('./settings');
try {
    require('./config.js');
} catch (_) {
    console.warn('[CONFIG] ./config.js not found at root; falling back to ./settings');
}

let copyrightWarned = false;
function enforceBotIdentity() {
    if (settings && typeof settings === 'object') {
        if (settings.botName && settings.botName !== ENFORCED_BOT_NAME && !copyrightWarned) {
            copyrightWarned = true;
            console.warn(`[ANTI-COPYRIGHT] Bot name tampering detected ("${settings.botName}"). Enforcing ${ENFORCED_BOT_NAME}.`);
        }
        try {
            settings.botName = ENFORCED_BOT_NAME;
        } catch (_) {}
    }
    if (global.tresforBotInfo && typeof global.tresforBotInfo === 'object') {
        global.tresforBotInfo.bot = ENFORCED_BOT_NAME;
        global.tresforBotInfo.powered = ENFORCED_POWERED_BY;
        global.tresforBotInfo.owner = ENFORCED_OWNER;
    }
}
enforceBotIdentity();

const { isBanned } = require('./lib/isBanned');
const yts = require('yt-search');
const { fetchBuffer } = require('./lib/myfunc');
const fetch = require('node-fetch');
const axios = require('axios');
const ffmpeg = require('fluent-ffmpeg');
const { isSudo } = require('./lib/index');
const isOwnerOrSudo = require('./lib/isOwner');
const { autotypingCommand, isAutotypingEnabled, handleAutotypingForMessage, handleAutotypingForCommand, showTypingAfterCommand } = require('./commands/autotyping');
const { autoreadCommand, isAutoreadEnabled, handleAutoread } = require('./commands/autoread');
const { sendTresforLinkedNotice, attachTresforLinking } = require('./lib/tresforLink');
const { reactToCommand, reactCommandDone } = require('./lib/commandReact');
const { sendWithSnowfx } = require('./lib/snowfx');
const { formatCard, formatError } = require('./lib/uiFormat');
const { setMessageHandler, attachMiniBotRouter } = require('./lib/miniBotManager');
const { cacheGroupMessage, autoShareGroupHistoryOnJoin } = require('./lib/groupHistoryShare');
const { normalizeMentionsInContent } = require('./lib/mentionTarget');
const {
    UNIVERSAL_NEWSLETTER_JID,
    UNIVERSAL_NEWSLETTER_NAME,
    UNIVERSAL_NEWSLETTER_MSG_ID,
    MAX_BOX_LINE_WIDTH: STYLE_BOX_LINE_WIDTH,
    CHANNEL_AUTO_REACT_EMOJIS,
    toBoldSans,
    toTinyCaps,
    stripVehicleEmojis,
    pickChannelReactionEmoji,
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
    reactToChannelPostSafely,
    installChannelAutoReact,
    installUniversalStyle
} = require('./lib/universalStyle');

// ============================================================================
// JID HELPERS (LID-SAFE)
// ============================================================================
const bareId = (j) => String(j || '').split('@')[0].split(':')[0];

const mentionJidKeepLid = (id) => {
    const s = String(id || '').trim();
    if (!s) return null;
    return s.endsWith('@lid') ? `${bareId(s)}@lid` : resolveMentionJid(s);
};

function collectMessageSenderCandidates(message = null, extra = '') {
    const k = message?.key || {};
    const list = [
        extra,
        k.participant,
        k.participantAlt,
        k.participantPn,
        k.senderPn,
        message?.participant,
        (!k.remoteJid?.endsWith('@g.us') ? k.remoteJid : '')
    ]
        .map((v) => String(v || '').trim())
        .filter(Boolean);
    return [...new Set(list)];
}

function isStaleMessage(message) {
    const rawTs = message?.messageTimestamp;
    if (rawTs === undefined || rawTs === null) return false;
    const ts = typeof rawTs === 'object' && typeof rawTs.toNumber === 'function'
        ? rawTs.toNumber()
        : Number(rawTs);
    if (!Number.isFinite(ts) || ts <= 0) return false;
    const tsSec = ts > 1e12 ? Math.floor(ts / 1000) : Math.floor(ts);
    const nowSec = Math.floor(Date.now() / 1000);
    if (tsSec < BOT_BOOT_TIMESTAMP_SEC - 5) return true;
    if (nowSec - tsSec > MAX_MESSAGE_AGE_SEC) return true;
    return false;
}

// ============================================================================
// NEWSLETTER, UNIVERSAL UNICODE OVERRIDE & GLOBAL BOT METADATA
// ============================================================================
const DEFAULT_NEWSLETTER_JID = UNIVERSAL_NEWSLETTER_JID;
const DEFAULT_NEWSLETTER_NAME = UNIVERSAL_NEWSLETTER_NAME;
const DEFAULT_NEWSLETTER_MSG_ID = UNIVERSAL_NEWSLETTER_MSG_ID;
const MAX_BOX_LINE_WIDTH = STYLE_BOX_LINE_WIDTH;

function getSenderIdentity(meta = {}, message = null) {
    const candidates = collectMessageSenderCandidates(message, meta.senderJid || meta.senderTag || '');
    const str = candidates[0] || '';
    if (!str) return { jid: null, tag: '' };

    const preferredJidStr =
        candidates.find((c) => c.endsWith('@s.whatsapp.net')) ||
        candidates.find((c) => c.endsWith('@lid')) ||
        candidates.find((c) => c.includes('@')) ||
        str;

    const jid = preferredJidStr.endsWith('@lid')
        ? `${bareId(preferredJidStr)}@lid`
        : resolveMentionJid(preferredJidStr);
    const num = jid && jid.endsWith('@lid')
        ? bareId(jid)
        : (normalizeJidUser(jid || str) || bareId(str));
    return {
        jid,
        tag: num ? `@${num}` : ''
    };
}

const TRESFOR_BOT_INFO = {
    bot: ENFORCED_BOT_NAME,
    powered: ENFORCED_POWERED_BY,
    version: settings.version || '2.0',
    owner: ENFORCED_OWNER,
    youtube: 'N/A',
    active: '336+ Commands',
    status: '🟢 Online 24/7'
};

global.tresforBotInfo = TRESFOR_BOT_INFO;
global.newsletterJid = DEFAULT_NEWSLETTER_JID;
global.newsletterName = stripVehicleEmojis(
    String(settings.newsletterName || process.env.NEWSLETTER_NAME || DEFAULT_NEWSLETTER_NAME)
).trim();
global.newsletterServerMessageId = Number(settings.newsletterServerMessageId || process.env.NEWSLETTER_MSG_ID || DEFAULT_NEWSLETTER_MSG_ID);

function getActiveNewsletterInfo() {
    const base = getUniversalNewsletterInfo();
    return {
        newsletterJid: DEFAULT_NEWSLETTER_JID || base.newsletterJid,
        newsletterName: stripVehicleEmojis(
            String(settings.newsletterName || process.env.NEWSLETTER_NAME || global.newsletterName || base.newsletterName || DEFAULT_NEWSLETTER_NAME)
        ).trim(),
        serverMessageId: Number(settings.newsletterServerMessageId || process.env.NEWSLETTER_MSG_ID || global.newsletterServerMessageId || base.serverMessageId || DEFAULT_NEWSLETTER_MSG_ID)
    };
}

const channelInfo = {
    contextInfo: {
        forwardingScore: 999,
        isForwarded: true,
        forwardedNewsletterMessageInfo: getActiveNewsletterInfo()
    }
};

function isAnimeCommandContext(meta = {}, text = '') {
    if (meta.isAnime) return true;
    const cmd = String(meta.command || '').toLowerCase();
    if (/(anime|anicade|animerec|animeani|animesite|animu|waifu|roll|harem|manga|ghibli|chibi|nom|poke|cry|kiss|pat|hug|wink|facepalm|loli|wallpaper|animewall|awall)/.test(cmd)) {
        return true;
    }
    return /\b(anime|manga|episode|episodes|anicade|waifu|harem|anilist|myanimelist)\b/i.test(text);
}

function stripOldUnicodeDecorations(str = '') {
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

function buildWrappedBody(cleaned, isAnime) {
    const compacted = compactSpacing(cleaned, isAnime);
    const lines = String(compacted || '').split('\n');
    const out = [];
    let buffer = [];

    const flushBuffer = () => {
        if (!buffer.length) return;
        const wrapped = formatWrappedBodyLines(buffer.join('\n'), MAX_BOX_LINE_WIDTH);
        out.push(...wrapped);
        buffer = [];
    };

    for (const line of lines) {
        const trimmed = line.trim();
        if (/^https?:\/\/\S+$/i.test(trimmed)) {
            flushBuffer();
            out.push(`┃ ${trimmed}`);
        } else {
            buffer.push(line);
        }
    }

    flushBuffer();
    return out;
}

function protectUrlsInFrame(str = '') {
    const urls = [];
    const protectedStr = String(str).replace(/https?:\/\/\S+/gi, (match) => {
        const token = `__URL_TOKEN_${urls.length}__`;
        urls.push(match);
        return token;
    });
    return { protectedStr, urls };
}

function restoreUrlsInFrame(str = '', urls = []) {
    let out = String(str);
    urls.forEach((url, idx) => {
        out = out.replace(`__URL_TOKEN_${idx}__`, url);
    });
    return out;
}

function applyNewUnicodeOverride(rawText = '', meta = {}) {
    enforceBotIdentity();
    const text = stripVehicleEmojis(String(rawText ?? '')).trim();
    if (!text) return text;

    const mode = meta.mode || (readBotAccessMode().isPublic ? 'Public' : 'Private');
    return formatUniversalText(text, {
        botName: ENFORCED_BOT_NAME,
        mode,
        command: meta.command || '',
        isAnime: isAnimeCommandContext(meta, text),
        maxLineWidth: MAX_BOX_LINE_WIDTH
    });
}

const wrappedSockets = new WeakSet();
const reactedChannelMsgIds = new Set();

async function reactToIncomingChannelPost(sock, msg) {
    const jid = String(msg?.key?.remoteJid || '').trim();
    // Main configured channel only — never any other channel.
    if (jid !== DEFAULT_NEWSLETTER_JID) return;
    await reactToChannelPostSafely(sock, msg, {
        targetNewsletterJid: DEFAULT_NEWSLETTER_JID,
        strictTarget: true
    });
}

function attachGlobalNewsletterToSocket(sock, meta = {}) {
    enforceBotIdentity();
    if (!sock || typeof sock.sendMessage !== 'function') return;
    if (meta && Object.keys(meta).length > 0) {
        sock.__tresforStyleMeta = { ...(sock.__tresforStyleMeta || {}), ...meta };
    }

    try {
        installChannelAutoReact(sock, {
            targetNewsletterJid: DEFAULT_NEWSLETTER_JID,
            strictTarget: true
        });
    } catch (_) {}

    if (sock?.ev && typeof sock.ev.on === 'function' && !sock.__tresforChannelReactBound) {
        sock.__tresforChannelReactBound = true;
        sock.ev.on('messages.upsert', async (upsert) => {
            const list = Array.isArray(upsert?.messages) ? upsert.messages : [];
            for (const m of list) {
                if (m?.key?.remoteJid?.endsWith('@newsletter')) {
                    await reactToIncomingChannelPost(sock, m).catch(() => {});
                }
            }
        });
    }

    if (wrappedSockets.has(sock)) return;
    wrappedSockets.add(sock);

    const origSendMessage = sock.sendMessage.bind(sock);
    sock.__tresforOrigSendMessage = origSendMessage;

    sock.sendMessage = async (jid, content, options = {}) => {
        enforceBotIdentity();
        const isNewsletterTarget = typeof jid === 'string' && jid.endsWith('@newsletter');
        const isPrivateChat = typeof jid === 'string' && !jid.endsWith('@g.us') && !jid.endsWith('@newsletter');

        // Business-mode messages are plain normal text: no Unicode
        // frame, no channel/newsletter context. Strip the internal
        // flag and send as-is (mention normalization still applies).
        if (content && typeof content === 'object' && content.plainText) {
            const { plainText, ...rest } = content;
            if (rest.contextInfo) {
                const ctx = { ...rest.contextInfo };
                delete ctx.forwardedNewsletterMessageInfo;
                delete ctx.forwardingScore;
                delete ctx.isForwarded;
                rest.contextInfo = ctx;
            }
            const normalized = await normalizeMentionsInContent(sock, jid, rest);
            // Snowfx covers private DMs too: Business-Mode replies are
            // plainText, so they must go through the same snowfall path
            // as group responses (text edits the snowflake into the
            // reply, leaving one plain message, no frame/context).
            return await sendWithSnowfx(origSendMessage, jid, normalized, options);
        }

        if (content && typeof content === 'object' && !content.react && !content.delete && !content.edit && !content.poll && !content.buttons && !content.sections) {
            const activeMeta = { ...(sock.__tresforStyleMeta || {}) };
            delete activeMeta.senderJid;
            delete activeMeta.senderTag;
            delete activeMeta.userDisplay;

            // Every command: @lid UIDs become phone mentions WhatsApp
            // renders as member names (see lib/mentionTarget.js).
            let updated = await normalizeMentionsInContent(sock, jid, { ...content });

            // Full image, no cropped/blurred sides: tell WhatsApp the
            // real aspect ratio of every image buffer we send.
            if (Buffer.isBuffer(updated.image) && !updated.width && !updated.height) {
                try {
                    const dims = imageSize(updated.image);
                    if (dims?.width && dims?.height) {
                        updated.width = dims.width;
                        updated.height = dims.height;
                    }
                } catch (_) {}
            }

            if (!isNewsletterTarget) {
                if (typeof updated.text === 'string' && updated.text.trim()) {
                    updated.text = applyNewUnicodeOverride(updated.text, activeMeta);
                }
                if (typeof updated.caption === 'string' && updated.caption.trim()) {
                    updated.caption = applyNewUnicodeOverride(updated.caption, activeMeta);
                }
            }
            // Footer must be "> *© ...*" with a space, or WhatsApp
            // shows the asterisks instead of rendering bold.
            for (const k of ['text', 'caption']) {
                if (typeof updated[k] === 'string') {
                    updated[k] = updated[k].replace(/>\*©/g, '> *©');
                }
            }

            const existingCtx = updated.contextInfo && typeof updated.contextInfo === 'object'
                ? { ...updated.contextInfo }
                : {};
            delete existingCtx.mentionedJid;

            const explicitMentions = !isNewsletterTarget && !isPrivateChat && Array.isArray(updated.mentions)
                ? [...new Set(updated.mentions.filter(Boolean))]
                : [];

            const nl = getActiveNewsletterInfo();
            updated = {
                ...updated,
                contextInfo: {
                    ...existingCtx,
                    forwardingScore: existingCtx.forwardingScore || 999,
                    isForwarded: existingCtx.isForwarded ?? true,
                    ...(explicitMentions.length > 0 ? { mentionedJid: explicitMentions } : {}),
                    forwardedNewsletterMessageInfo: {
                        ...(existingCtx.forwardedNewsletterMessageInfo || {}),
                        newsletterJid: nl.newsletterJid,
                        newsletterName: nl.newsletterName,
                        serverMessageId: nl.serverMessageId
                    }
                }
            };

            if (explicitMentions.length > 0) {
                updated.mentions = explicitMentions;
            } else {
                delete updated.mentions;
            }

            content = updated;
        }
        // Snowfall on bot responses, groups and private DMs alike
        // (rate-limited; text responses edit the snowflake into the
        // reply so no emoji bubble is left behind).
        return await sendWithSnowfx(origSendMessage, jid, content, options);
    };
}

// ============================================================================
// CHANNEL / NEWSLETTER AUTO-FOLLOW & AUTO-REACT HELPERS
// ============================================================================
const followedSockets = new WeakSet();

async function followChannelSafely(sock, newsletterJid) {
    const targetJid = DEFAULT_NEWSLETTER_JID || newsletterJid;
    if (!sock || !targetJid || typeof sock.newsletterFollow !== 'function') {
        return false;
    }
    try {
        await sock.newsletterFollow(targetJid);
        return true;
    } catch (err) {
        console.warn('[NEWSLETTER] Auto-follow skipped:', err?.message || err);
        return false;
    }
}

const followRetryAt = new WeakMap();
function triggerAutoFollowForSocket(sock) {
    if (!sock) return;
    try {
        installChannelAutoReact(sock, {
            targetNewsletterJid: DEFAULT_NEWSLETTER_JID,
            strictTarget: true
        });
    } catch (_) {}

    if (followedSockets.has(sock)) return;
    const now = Date.now();
    if ((followRetryAt.get(sock) || 0) > now) return;
    followRetryAt.set(sock, now + 60000);
    // Every linked number follows the main updates channel. Only mark
    // done after WhatsApp accepts it; failures retry (throttled above),
    // instead of the old mark-first behaviour that silently gave up.
    followChannelSafely(sock, DEFAULT_NEWSLETTER_JID)
        .then((ok) => { if (ok) followedSockets.add(sock); })
        .catch(() => {});
}

// ============================================================================
// COMMAND & FEATURE IMPORTS
// ============================================================================
const tagAllCommand = require('./commands/tagall');
const helpCommand = require('./commands/help');
const { newCommandsCommand, sectionsCommand, sectionCommand, handleMenuSelection, explainCommand } = require('./commands/help');
const progressCommandsCmd = require('./commands/progresscmds');
const banCommand = require('./commands/ban');
const { promoteCommand } = require('./commands/promote');
const { demoteCommand } = require('./commands/demote');
const muteCommand = require('./commands/mute');
const unmuteCommand = require('./commands/unmute');
const stickerCommand = require('./commands/sticker');
const stickerPackCommand = require('./commands/stickerpack');
const { stickerSearchCommand, handleStickerSearchReply } = require('./commands/stickersearch');
const isAdmin = require('./lib/isAdmin');
const warnCommand = require('./commands/warn');
const warningsCommand = require('./commands/warnings');
const ttsCommand = require('./commands/tts');
const { tictactoeCommand, handleTicTacToeMove, hasActiveTicTacToe } = require('./commands/tictactoe');
const { incrementMessageCount, topMembers } = require('./commands/topmembers');
const ownerCommand = require('./commands/owner');
const deleteCommand = require('./commands/delete');
const { handleAntilinkCommand, handleLinkDetection } = require('./commands/antilink');
const { handleAntitagCommand, handleTagDetection } = require('./commands/antitag');
const { handleMentionDetection, mentionToggleCommand, setMentionCommand } = require('./commands/mention');
const memeCommand = require('./commands/meme');
const tagCommand = require('./commands/tag');
const tagNotAdminCommand = require('./commands/tagnotadmin');
const hideTagCommand = require('./commands/hidetag');
const jokeCommand = require('./commands/joke');
const quoteCommand = require('./commands/quote');
const factCommand = require('./commands/fact');
const weatherCommand = require('./commands/weather');
const newsCommand = require('./commands/news');
const kickCommand = require('./commands/kick');
const simageCommand = require('./commands/simage');
const attpCommand = require('./commands/attp');
const { startHangman, guessLetter } = require('./commands/hangman');
const { startTrivia, answerTrivia, hasActiveTrivia } = require('./commands/trivia');
const { complimentCommand } = require('./commands/compliment');
const { insultCommand } = require('./commands/insult');
const { eightBallCommand } = require('./commands/eightball');
const { lyricsCommand } = require('./commands/lyrics');
const { dareCommand } = require('./commands/dare');
const { truthCommand } = require('./commands/truth');
const { clearCommand } = require('./commands/clear');
const pingCommand = require('./commands/ping');
const { snowfxCommand } = require('./commands/snowfx');
const aliveCommand = require('./commands/alive');
const blurCommand = require('./commands/img-blur');
const { welcomeCommand, handleJoinEvent } = require('./commands/welcome');
const { goodbyeCommand, handleLeaveEvent } = require('./commands/goodbye');
const githubCommand = require('./commands/github');
const { handleAntiBadwordCommand, handleBadwordDetection } = require('./lib/antibadword');
const antibadwordCommand = require('./commands/antibadword');
const { handleChatbotCommand, handleChatbotResponse } = require('./commands/chatbot');
const takeCommand = require('./commands/take');
const { flirtCommand } = require('./commands/flirt');
const characterCommand = require('./commands/character');
const wastedCommand = require('./commands/wasted');
const shipCommand = require('./commands/ship');
const groupInfoCommand = require('./commands/groupinfo');
const resetlinkCommand = require('./commands/resetlink');
const staffCommand = require('./commands/staff');
const unbanCommand = require('./commands/unban');
const emojimixCommand = require('./commands/emojimix');
const { handlePromotionEvent } = require('./commands/promote');
const { handleDemotionEvent } = require('./commands/demote');
const viewOnceCommand = require('./commands/viewonce');
const {
    viewonceDmCommand: vv2Command,
    antiviewonceCommand: antiViewOnceCommand,
    handleIncomingViewOnce: handleAntiViewOnce
} = viewOnceCommand;
const { installSendTracker, runWithContext, checkReply, senderIds } = require('./lib/replyGate');
const { imageSize } = require('./lib/imageSize');
const clearSessionCommand = require('./commands/clearsession');
const { autoStatusCommand, handleStatusUpdate } = require('./commands/autostatus');
const { cacheStatusMessage, saveStatusCommand } = require('./commands/save');
const toStatusCommand = require('./commands/tostatus');
const toAudioCommand = require('./commands/toaudio');
const animeAniCommand = require('./commands/animeani');
const animeSiteCommand = require('./commands/animesite');
const anicadeGuideCommand = require('./commands/anicade');
const { animeCommand, animeRecCommand, handleAnimeRecReply } = require('./commands/anime');
const { animeIndexCommand, handleAnimeIndexReply } = require('./commands/animeIndex');
const antiGroupMentionCommand = require('./commands/antigroupmention');
const { handleAntiGroupMention } = require('./commands/antigroupmention');
const apkCommand = require('./commands/apk');
const movieCommand = require('./commands/movie');
const { handleMovieSelection } = require('./commands/movie');
const docFindCommand = require('./commands/docfind');
const { handleDocFormatReply } = docFindCommand;
const { requestCommandCmd, listCommandRequestsCmd } = require('./commands/cmdreq');

// ----------------------------------------------------------------------------
// UNIVERSITY + REMINDERS (SAFE LOAD)
// ----------------------------------------------------------------------------
function safeRequire(modulePath, label) {
    try {
        return require(modulePath);
    } catch (err) {
        console.error(`[LOAD] ${label} failed to load: ${err?.message || err}`);
        return {};
    }
}

function unavailableCommand(name) {
    return async (sock, chatId, message) => {
        try {
            await sock.sendMessage(chatId, {
                text: formatError(
                    'FEATURE UNAVAILABLE',
                    `*${name}* could not load on the server. Re-upload the university, assignment and reminders command files, then restart. Check the console for [LOAD] errors.`,
                    { info: TRESFOR_BOT_INFO }
                )
            }, { quoted: message });
        } catch (_) {}
    };
}

const universityModule = safeRequire('./commands/university', 'university');
const assignmentModule = safeRequire('./commands/assignment', 'assignment');
const {
    scholarCommand = unavailableCommand('.scholar'),
    refsCommand = unavailableCommand('.refs'),
    evidenceCommand = unavailableCommand('.evidence'),
    essayPlanCommand = unavailableCommand('.essayplan'),
    grammarCommand = unavailableCommand('.grammar'),
    wordCountCommand = unavailableCommand('.wordcount')
} = assignmentModule;
const remindersModule = safeRequire('./commands/reminders', 'reminders');

const {
    defineWordCommand = unavailableCommand('.define'),
    citeCommand = unavailableCommand('.cite'),
    outlineCommand = unavailableCommand('.outline'),
    docfindCommand: uniDocfindCommand = unavailableCommand('.docfind'),
    antonymCommand = unavailableCommand('.antonym'),
    arxivCommand = unavailableCommand('.arxiv'),
    gdriveCommand = unavailableCommand('.gdrive'),
    wikiCommand = unavailableCommand('.wiki'),
    synonymCommand = unavailableCommand('.synonym'),
    gpaCommand = unavailableCommand('.gpa'),
    handleUniversitySelection = async () => false
} = universityModule;

const {
    remindCommand = unavailableCommand('.remind'),
    remindersListCommand = unavailableCommand('.reminders'),
    unremindCommand = unavailableCommand('.unremind'),
    startReminderScheduler = () => {}
} = remindersModule;

const broadcastCommand = require('./commands/broadcast');
const { recordIncomingDm, handleBroadcastSelectionReply } = require('./commands/broadcast');
const { historyCommand, recordGroupMessageForHistory, sendSilentJoinHistory } = require('./commands/history');
const audioStickerCommand = require('./commands/audiosticker');
const wallpaperCommand = require('./commands/wallpaper');
const { simpCommand } = require('./commands/simp');
const { stupidCommand } = require('./commands/stupid');
const stickerTelegramCommand = require('./commands/stickertelegram');
const textmakerCommand = require('./commands/textmaker');
const { handleAntideleteCommand, handleMessageRevocation, storeMessage, getStoredMessage } = require('./commands/antidelete');
const clearTmpCommand = require('./commands/cleartmp');
const setProfilePicture = require('./commands/setpp');
const { setGroupDescription, setGroupName, setGroupPhoto } = require('./commands/groupmanage');
const instagramCommand = require('./commands/instagram');
const facebookCommand = require('./commands/facebook');
const pinterestCommand = require('./commands/pinterest');
const spotifyCommand = require('./commands/spotify');
const cppCommand = require('./commands/cpp');
const { handleSpotifyReply } = require('./commands/spotify');
const playCommand = require('./commands/play');
const { handleMusicReply } = require('./commands/play');
const tiktokCommand = require('./commands/tiktok');
const { handleTikTokReply } = require('./commands/tiktok');
const songCommand = require('./commands/song');
const { handleSongReply } = require('./commands/song');
const aiCommand = require('./commands/ai');
const { handleExtraCommand: extraCommandsRouter } = require('./commands/extraCommands');
const urlCommand = require('./commands/url');
const { handleTranslateCommand } = require('./commands/translate');
const { handleSsCommand } = require('./commands/ss');
const { addCommandReaction, handleAreactCommand } = require('./lib/reactions');
const { goodnightCommand } = require('./commands/goodnight');
const { shayariCommand } = require('./commands/shayari');
const { rosedayCommand } = require('./commands/roseday');
const imagineCommand = require('./commands/imagine');
const videoCommand = require('./commands/video');
const sudoCommand = require('./commands/sudo');
const { miscCommand, handleHeart } = require('./commands/misc');
const { piesCommand, piesAlias } = require('./commands/pies');
const stickercropCommand = require('./commands/stickercrop');
const { checkUpdateCommand, updateCommand, startAutoUpdate } = require('./commands/update');
const removebgCommand = require('./commands/removebg');
const { reminiCommand } = require('./commands/remini');
const { igsCommand } = require('./commands/igs');
const { anticallCommand, readState: readAnticallState } = require('./commands/anticall');
const { businessCommand, handleBusinessMessage, handleBusinessImportSelection, handleBusinessSetupSelection, handleSetupImportLink, invoiceCommand, myBookingsCommand, cancelBookingCommand } = require('./commands/business');
const { transcribeCommand } = require('./commands/transcribe');
const { pmblockerCommand, readState: readPmBlockerState } = require('./commands/pmblocker');
const settingsCommand = require('./commands/settings');
const soraCommand = require('./commands/sora');
const waifuCommand = require('./commands/waifu');
const { handleCharacterClaim } = require('./commands/waifu');
const addCommand = require('./commands/add');
const infoCommand = require('./commands/info');
const vcfCommand = require('./commands/vcf');
const { recordContactName } = require('./commands/vcf');
const {
    timeoutCommand,
    untimeoutCommand,
    listTimeoutsCommand,
    sendContactCardCommand,
    handleTimedOutMessage
} = require('./commands/timeout');
const { connect4Command, handleConnect4Drop } = require('./commands/connect4');
const aviatorCommand = require('./commands/aviator');
const { roastCommand, flipCommand } = require('./commands/funpack');
const { calcCommand, qrCommand, shortenCommand } = require('./commands/tools');
const minibotCommand = require('./commands/minibot');
const getppCommand = require('./commands/getpp');
const gamesModule = safeRequire('./commands/games', 'games');
const utilitiesModule = safeRequire('./commands/utilities', 'utilities');
const gamesCommand = typeof gamesModule === 'function' ? gamesModule : unavailableCommand('Games');
const siteScanModule = safeRequire('./commands/sitescan', 'sitescan');
const siteScanCommand = typeof siteScanModule === 'function' ? siteScanModule : unavailableCommand('.sitescan');
const groupGuard = safeRequire('./commands/groupGuard', 'groupGuard');
const audioFxModule = safeRequire('./commands/audioFx', 'audioFx');
const aiStylesModule = safeRequire('./commands/aiStyles', 'aiStyles');
const extraCommands = { ...audioFxModule.commands, ...aiStylesModule.commands, ...groupGuard.commands };
delete extraCommands.dalle;
delete extraCommands.antichannelfwd; // main toggle handles both guard layers
const utilitiesCommand = typeof utilitiesModule === 'function' ? utilitiesModule : unavailableCommand('Utilities');

// ============================================================================
// ALWAYS-ON ANTICHANNEL FORWARD, ANTILINK, BURST GUARD & SUDO ANTIDELETE
// ============================================================================
const ALWAYS_ON_STATE_PATH = path.join(process.cwd(), 'data', 'alwaysOnGuards.json');

function readAlwaysOnOverrides() {
    try {
        if (fs.existsSync(ALWAYS_ON_STATE_PATH)) {
            return JSON.parse(fs.readFileSync(ALWAYS_ON_STATE_PATH, 'utf8')) || {};
        }
    } catch (_) {}
    return {};
}

function writeAlwaysOnOverride(key, value) {
    try {
        const dir = path.dirname(ALWAYS_ON_STATE_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const current = readAlwaysOnOverrides();
        current[key] = { ...(current[key] || {}), ...value };
        fs.writeFileSync(ALWAYS_ON_STATE_PATH, JSON.stringify(current, null, 2));
    } catch (_) {}
}

function isAlwaysOnAntilinkEnabled(chatId) {
    const overrides = readAlwaysOnOverrides();
    if (overrides[chatId]?.antilink === false) return false;
    return true;
}

function isAlwaysOnAntiChannelForwardEnabled(chatId) {
    const overrides = readAlwaysOnOverrides();
    if (overrides[chatId]?.antichannel === false) return false;
    return true;
}

function isForwardedFromChannel(message) {
    const m = message?.message || {};
    const candidates = [
        m.extendedTextMessage?.contextInfo,
        m.imageMessage?.contextInfo,
        m.videoMessage?.contextInfo,
        m.audioMessage?.contextInfo,
        m.documentMessage?.contextInfo,
        m.stickerMessage?.contextInfo
    ].filter(Boolean);

    for (const ctx of candidates) {
        if (ctx.forwardedNewsletterMessageInfo?.newsletterJid) return true;
        if (String(ctx.remoteJid || '').endsWith('@newsletter')) return true;
        if (ctx.isForwarded && ctx.forwardingScore >= 1 && /newsletter|channel/i.test(JSON.stringify(ctx))) {
            return true;
        }
    }
    return false;
}

async function deleteMessageSafely(sock, chatId, key, retries = 2) {
    if (!sock || !chatId || !key?.id) return false;
    const origSend = sock.__tresforOrigSendMessage || sock.sendMessage.bind(sock);

    const candidates = [
        {
            remoteJid: key.remoteJid || chatId,
            fromMe: Boolean(key.fromMe),
            id: key.id,
            ...(key.participant ? { participant: key.participant } : {})
        },
        {
            remoteJid: chatId,
            fromMe: false,
            id: key.id,
            ...(key.participant ? { participant: key.participant } : {})
        }
    ];

    for (const targetKey of candidates) {
        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                await origSend(chatId, { delete: targetKey });
                return true;
            } catch (_) {
                if (attempt < retries) {
                    await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
                }
            }
        }
    }
    return false;
}

function extractMessageBodyText(message) {
    const m = message?.message || {};
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        m.documentMessage?.caption ||
        ''
    );
}

const LINK_SPAM_WINDOW_MS = 15000;
const LINK_SPAM_THRESHOLD = 4;
const LINK_WARN_COOLDOWN_MS = 8000;
const linkSpamHistory = new Map();
const URL_REGEX = /(?:https?:\/\/|www\.|chat\.whatsapp\.com\/|whatsapp\.com\/channel\/|t\.me\/|discord\.gg\/)\S+/i;

async function handleLinkSpamBurst(sock, chatId, batch, isGroupAdminExceptionFn, getAdminStatusFn) {
    if (!chatId?.endsWith('@g.us') || !Array.isArray(batch) || batch.length === 0) return;
    if (!isAlwaysOnAntilinkEnabled(chatId)) return;

    const now = Date.now();
    const groupedBySender = new Map();

    for (const msg of batch) {
        if (!msg?.message || msg.key?.fromMe) continue;
        const text = extractMessageBodyText(msg);
        if (!URL_REGEX.test(text)) continue;

        const sender = collectMessageSenderCandidates(msg)[0] || msg.key.participant || '';
        const keyId = bareId(sender) || msg.key.id;
        if (!groupedBySender.has(keyId)) {
            groupedBySender.set(keyId, { sender, msgs: [] });
        }
        groupedBySender.get(keyId).msgs.push(msg);
    }

    if (groupedBySender.size === 0) return;

    const adminStatus = await getAdminStatusFn();
    if (!adminStatus?.isBotAdmin) return;

    for (const [senderKey, entry] of groupedBySender.entries()) {
        const isExempt = await isGroupAdminExceptionFn(entry.msgs[0], entry.sender);
        if (isExempt) continue;

        const histKey = `${chatId}::${senderKey}`;
        const rec = linkSpamHistory.get(histKey) || { timestamps: [], lastWarnAt: 0 };
        rec.timestamps = rec.timestamps.filter((t) => now - t <= LINK_SPAM_WINDOW_MS);
        for (let i = 0; i < entry.msgs.length; i++) rec.timestamps.push(now);

        await Promise.allSettled(
            entry.msgs.map((m) => deleteMessageSafely(sock, chatId, m.key, 2))
        );

        if (rec.timestamps.length >= LINK_SPAM_THRESHOLD && now - rec.lastWarnAt > LINK_WARN_COOLDOWN_MS) {
            rec.lastWarnAt = now;
            const mentionJid = mentionJidKeepLid(entry.sender);
            const tag = mentionJid ? `@${bareId(mentionJid)}` : '@User';

            try {
                const removeJid = mentionJid || resolveMentionJid(entry.sender);
                if (removeJid && typeof sock.groupParticipantsUpdate === 'function') {
                    await sock.groupParticipantsUpdate(chatId, [removeJid], 'remove');
                    rec.timestamps = [];
                    await sock.sendMessage(chatId, {
                        text: formatCard('LINK SPAM REMOVED', [
                            `${tag} was removed for flooding *${LINK_SPAM_THRESHOLD}+* links in 15s.`
                        ], { info: TRESFOR_BOT_INFO }),
                        ...(mentionJid ? { mentions: [mentionJid] } : {})
                    });
                }
            } catch (_) {
                await sock.sendMessage(chatId, {
                    text: formatCard('LINK SPAM BLOCKED', [
                        `${tag}, stop spamming links. Messages deleted.`
                    ], { info: TRESFOR_BOT_INFO }),
                    ...(mentionJid ? { mentions: [mentionJid] } : {})
                });
            }
        }

        linkSpamHistory.set(histKey, rec);
    }
}

async function handleAntiChannelForward(sock, chatId, message, senderId, isSenderAdmin, isBotAdmin) {
    if (!chatId?.endsWith('@g.us') || !message?.key || message.key.fromMe) return false;
    if (!isBotAdmin) return false;
    if (isSenderAdmin) return false;
    if (!isAlwaysOnAntiChannelForwardEnabled(chatId)) return false;
    if (!isForwardedFromChannel(message)) return false;

    await deleteMessageSafely(sock, chatId, message.key, 2);

    const { jid: resolvedJid, tag: resolvedTag } = getSenderIdentity({ senderJid: senderId }, message);
    const mentionJid = mentionJidKeepLid(resolvedJid || senderId);
    const tag = resolvedTag || (mentionJid ? `@${bareId(mentionJid)}` : '@User');

    await sock.sendMessage(chatId, {
        text: formatCard('ANTI-CHANNEL FORWARD', [
            `${tag}, forwarding channel messages is blocked by default in this group.`,
            'Message removed.'
        ], { info: TRESFOR_BOT_INFO }),
        ...(mentionJid ? { mentions: [mentionJid] } : {})
    });
    return true;
}

function getSudoRecipients() {
    const recipients = new Set();
    const addTarget = (val) => {
        if (!val) return;
        const jid = resolveMentionJid(val);
        if (jid && jid.endsWith('@s.whatsapp.net')) {
            recipients.add(jid);
        }
    };

    if (Array.isArray(settings.sudo)) settings.sudo.forEach(addTarget);
    if (typeof settings.sudo === 'string') settings.sudo.split(',').forEach(addTarget);
    if (process.env.SUDO) process.env.SUDO.split(',').forEach(addTarget);
    if (settings.ownerNumber) {
        String(settings.ownerNumber).split(',').forEach(addTarget);
    }

    try {
        const sudoPath = path.join(process.cwd(), 'data', 'sudo.json');
        if (fs.existsSync(sudoPath)) {
            const parsed = JSON.parse(fs.readFileSync(sudoPath, 'utf8'));
            if (Array.isArray(parsed)) parsed.forEach(addTarget);
            else if (Array.isArray(parsed?.sudo)) parsed.sudo.forEach(addTarget);
        }
    } catch (_) {}

    return [...recipients];
}

async function reportDeletionToSudo(sock, chatId, message) {
    // Only report what we can actually read. If the deleted message was
    // never captured, stay silent instead of sending chat/message IDs.
    const deletedId = message?.message?.protocolMessage?.key?.id;
    const original = deletedId && typeof getStoredMessage === 'function'
        ? getStoredMessage(deletedId)
        : null;
    if (!original || (!original.content && !original.mediaType)) return;

    // The owner already gets the full antidelete report (with media);
    // this is only for other sudo users, so don't double-send to owner.
    const ownerDigits = new Set([
        bareId(settings.ownerNumber || ''),
        bareId(sock?.user?.id || '')
    ].filter(Boolean));
    // Bot must not DM users: sudo DM reports disabled (owner report kept).
    const sudoList = [];
    if (sudoList.length === 0) return;

    let whereLabel = chatId?.endsWith('@g.us') ? 'Group chat' : 'Direct message';
    if (chatId?.endsWith('@g.us') && typeof sock.groupMetadata === 'function') {
        try {
            const meta = await sock.groupMetadata(chatId);
            if (meta?.subject) whereLabel = meta.subject;
        } catch (_) {}
    }

    // Phone number only; a LID is not readable as a number.
    const senderJid = [original.senderPn, original.sender]
        .find((jid) => String(jid || '').endsWith('@s.whatsapp.net'));
    const senderTag = senderJid ? `@${bareId(senderJid)}` : '';

    const lines = [];
    if (senderTag) lines.push(`From    : ${senderTag}`);
    lines.push(`Where   : ${whereLabel}`);
    if (original.content) lines.push(`Message : ${original.content}`);
    else if (original.mediaType) lines.push(`Media   : ${original.mediaType}`);

    const reportText = formatCard('DELETED MESSAGE', lines, { info: TRESFOR_BOT_INFO });

    for (const targetJid of sudoList) {
        try {
            await sock.sendMessage(targetJid, {
                text: reportText,
                ...(senderJid ? { mentions: [senderJid] } : {})
            });
        } catch (_) {}
    }
}

async function cmdGuideCommand(sock, chatId, message, filterArg = '') {
    const prefix = settings.prefix || '.';
    const guideItems = [
        ['help / menu', 'Shows main bot menu, sections, and command counts'],
        ['cmdguide', 'Lists key commands with brief explanations of what they do'],
        ['pin <query/url>', 'Fetches and sends a Pinterest image from query or pin link'],
        ['play / song', 'Searches and downloads audio tracks or MP3s'],
        ['video / ytmp4', 'Downloads videos from supported links/queries'],
        ['tiktok / fb / ig', 'Downloads media from TikTok, Facebook, or Instagram'],
        ['gpt / gemini', 'Asks the AI assistant a question or prompt'],
        ['imagine / flux', 'Generates AI images from a text prompt'],
        ['sticker / s', 'Converts an image or short video into a WhatsApp sticker'],
        ['simage', 'Converts a replied sticker back into an image'],
        ['vv / vv2 / antivv', 'Unlocks view-once media, sends to DM, or auto-forwards to DM'],
        ['anime / animerec', 'Searches anime, random rec, or .animerec <genre> top list (e.g. action)'],
        ['index', 'Opens the interactive anime index'],
        ['ban / kick / warn', 'Moderates group members (warn, mute/timeout, kick, ban)'],
        ['antilink', 'Always-on by default in groups; blocks unwanted links'],
        ['antigroupmention', 'Always-on by default in groups; blocks mass group mentions'],
        ['antidelete', 'Tracks deleted messages and reports deletions to sudo'],
        ['scholar / cite / gpa', 'Academic & study helpers for research, citations, and GPA'],
        ['remind / reminders', 'Sets and manages personal/group reminders']
    ];

    const q = String(filterArg || '').trim().toLowerCase();
    const matched = q
        ? guideItems.filter(([cmd, desc]) => cmd.toLowerCase().includes(q) || desc.toLowerCase().includes(q))
        : guideItems;

    const lines = matched.length > 0
        ? matched.map(([cmd, desc]) => `┣ ❏ *${prefix}${cmd}* — ${desc}`)
        : [`┣ ❏ No matching command guide for "${q}".`];

    await sock.sendMessage(chatId, {
        text: [
            'COMMAND GUIDE',
            `┣ ❏ Filter : ${q || 'All core commands'}`,
            ...lines,
            `┣ ❏ Tip    : Use *${prefix}cmdguide <keyword>* to filter.`
        ].join('\n'),
        ...channelInfo
    }, { quoted: message });
}

// ============================================================================
// ACCESS MODE CACHE (AVOIDS REPEATED SYNC DISK READS PER MESSAGE)
// ============================================================================
const ACCESS_MODE_PATH = path.join(process.cwd(), 'data', 'messageCount.json');
let cachedModeState = { isPublic: true, readAt: 0 };
const MODE_CACHE_TTL_MS = 2000;

function readBotAccessMode(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && now - cachedModeState.readAt < MODE_CACHE_TTL_MS) {
        return { isPublic: cachedModeState.isPublic };
    }
    try {
        if (fs.existsSync(ACCESS_MODE_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(ACCESS_MODE_PATH, 'utf8'));
            if (typeof parsed.isPublic === 'boolean') {
                cachedModeState = { isPublic: parsed.isPublic, readAt: now };
                return { isPublic: parsed.isPublic };
            }
        }
    } catch (error) {
        console.error('Error checking access mode:', error?.message || error);
    }
    cachedModeState = { isPublic: cachedModeState.isPublic, readAt: now };
    return { isPublic: cachedModeState.isPublic };
}

function writeBotAccessMode(isPublic) {
    const dir = path.dirname(ACCESS_MODE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    let data = {};
    try {
        if (fs.existsSync(ACCESS_MODE_PATH)) {
            data = JSON.parse(fs.readFileSync(ACCESS_MODE_PATH, 'utf8')) || {};
        }
    } catch (_) {}
    data.isPublic = Boolean(isPublic);
    fs.writeFileSync(ACCESS_MODE_PATH, JSON.stringify(data, null, 2));
    cachedModeState = { isPublic: data.isPublic, readAt: Date.now() };
}

// ============================================================================
// MUTED / TIMEOUT STRIKE TRACKER (5 DELETED MESSAGES -> REMOVE FROM GROUP)
// ============================================================================
const MAX_MUTED_STRIKES = 5;
const mutedStrikeCounts = new Map();

function getMutedStrikeKey(groupId, userId) {
    const cleanUser = normalizeJidUser(userId);
    return `${groupId}::${cleanUser}`;
}

function clearMutedStrikesForUser(groupId, userId) {
    mutedStrikeCounts.delete(getMutedStrikeKey(groupId, userId));
}

async function enforceMutedStrikeLimit(sock, chatId, senderId, message, wasTimedOut) {
    if (!wasTimedOut || !chatId?.endsWith('@g.us') || !senderId || message?.key?.fromMe) {
        return false;
    }

    await deleteMessageSafely(sock, chatId, message.key, 2);

    const key = getMutedStrikeKey(chatId, senderId);
    const nextCount = (mutedStrikeCounts.get(key) || 0) + 1;
    mutedStrikeCounts.set(key, nextCount);

    const mentionJid = mentionJidKeepLid(senderId);
    const removeJid = resolveMentionJid(senderId);
    const userTag = mentionJid ? `@${bareId(mentionJid)}` : `@${normalizeJidUser(senderId)}`;

    if (nextCount >= MAX_MUTED_STRIKES) {
        mutedStrikeCounts.delete(key);
        try {
            if (removeJid) {
                await sock.groupParticipantsUpdate(chatId, [removeJid], 'remove');
            }
            await sock.sendMessage(chatId, {
                text: formatCard('MUTE STRIKE REMOVAL', [
                    `${userTag} reached *${MAX_MUTED_STRIKES}/${MAX_MUTED_STRIKES}* deleted messages while muted.`,
                    'Removed from the group automatically.'
                ], { info: TRESFOR_BOT_INFO }),
                ...(mentionJid ? { mentions: [mentionJid] } : {})
            });
        } catch (kickErr) {
            console.warn('[TIMEOUT-STRIKE] Failed to remove user:', kickErr?.message || kickErr);
        }
        return true;
    }

    await sock.sendMessage(chatId, {
        text: formatCard('MUTE WARNING', [
            `${userTag}, you are muted/on timeout.`,
            'Message deleted to keep chat clean.',
            `Strikes : *${nextCount}/${MAX_MUTED_STRIKES}* (Removal at *${MAX_MUTED_STRIKES}*)`
        ], { info: TRESFOR_BOT_INFO }),
        ...(mentionJid ? { mentions: [mentionJid] } : {})
    });
    return true;
}

// ============================================================================
// GLOBAL SETTINGS & FORWARDED MESSAGE CONTEXT
// ============================================================================
global.packname = settings.packname;
global.author = settings.author;
global.channelLink = "";
global.ytch = "";

async function groupJidCommand(sock, chatId, message) {
    const groupJid = message.key.remoteJid;

    if (!groupJid.endsWith('@g.us')) {
        return await sock.sendMessage(chatId, {
            text: formatError('GROUP ONLY', 'This command can only be used in a group.', { info: TRESFOR_BOT_INFO })
        }, {
            quoted: message
        });
    }

    await sock.sendMessage(chatId, {
        text: formatCard('GROUP JID', [
            `JID : ${groupJid}`
        ], { info: TRESFOR_BOT_INFO })
    }, {
        quoted: message
    });
}

// ============================================================================
// MAIN INCOMING MESSAGE HANDLER
// ============================================================================
const REPLY_FAMILIES = {
    docfind: ['.docfind', '.finddoc'],
    menus: ['.play', '.mp3', '.ytmp3', '.song', '.music', '.spotify', '.video', '.ytmp4', '.tiktok', '.tt'],
    waifu: ['.character', '.char', '.waifu', '.roll', '.harem', '.wallet']
};

function isReplyToBotMessage(sock, message) {
    const ctx = message?.message?.extendedTextMessage?.contextInfo;
    if (!ctx?.quotedMessage || !ctx?.participant) return false;
    const quotedUser = normalizeJidUser(ctx.participant);
    if (!quotedUser) return false;

    const botIds = new Set([
        normalizeJidUser(sock?.user?.id),
        normalizeJidUser(sock?.user?.lid)
    ].filter(Boolean));

    return botIds.has(quotedUser);
}

function extractSelectionId(message) {
    // Unwrap ephemeral/view-once/device-sent wrappers first: a tap from
    // the owner's own phone arrives wrapped in deviceSentMessage, and
    // group taps can arrive inside ephemeralMessage.
    let m = message?.message || {};
    for (let i = 0; i < 8; i++) {
        const next =
            m.ephemeralMessage?.message ||
            m.viewOnceMessage?.message ||
            m.viewOnceMessageV2?.message ||
            m.viewOnceMessageV2Extension?.message ||
            m.deviceSentMessage?.message ||
            m.documentWithCaptionMessage?.message ||
            m.editedMessage?.message;
        if (!next) break;
        m = next;
    }
    const params = m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
    let interactiveId = '';
    if (params) {
        try {
            const parsed = JSON.parse(params) || {};
            interactiveId = parsed.id || parsed.selectedId || parsed.rowId || '';
        } catch (_) {}
    }
    return (
        m.buttonsResponseMessage?.selectedButtonId ||
        m.templateButtonReplyMessage?.selectedId ||
        m.listResponseMessage?.singleSelectReply?.selectedRowId ||
        interactiveId ||
        ''
    ).trim();
}

function extractCommandText(message) {
    const m = message?.message || {};
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        extractSelectionId(message) ||
        ''
    ).trim().toLowerCase().replace(/\.\s+/g, '.').trim();
}

function syncSocketStyleMeta(sock, commandName = '', modeLabel = null) {
    enforceBotIdentity();
    const activeMode = modeLabel || (readBotAccessMode().isPublic ? 'Public' : 'Private');
    attachGlobalNewsletterToSocket(sock, {
        prefix: settings.prefix || '.',
        mode: activeMode,
        command: commandName || ''
    });
}

async function handleMessages(sock, messageUpdate, printLog) {
    enforceBotIdentity();
    const isSingle = Boolean(messageUpdate && messageUpdate.key && messageUpdate.message);
    const rawBatch = isSingle
        ? [messageUpdate]
        : (Array.isArray(messageUpdate?.messages) ? messageUpdate.messages : []);
    const type = isSingle ? 'notify' : messageUpdate?.type;
    if (type !== 'notify') return;

    const batch = rawBatch.filter((m) => m?.message && !isStaleMessage(m));
    if (!batch.length) return;

    const first = batch[0];
    const modeLabel = readBotAccessMode().isPublic ? 'Public' : 'Private';
    const text = extractCommandText(first);
    const cmdName = text.startsWith('.') ? text.split(/\s+/)[0] : '';

    syncSocketStyleMeta(sock, cmdName, modeLabel);

    try { installSendTracker(sock); } catch (_) {}

    triggerAutoFollowForSocket(sock);

    try { startReminderScheduler(sock); } catch (_) {}

    try { groupGuard.initSchedulers?.(sock); } catch (_) {}

    try {
        startAutoUpdate(sock, `${normalizeJidUser(sock?.user?.id)}@s.whatsapp.net`);
    } catch (_) {}

    for (const m of batch) {
        if (!m?.message) continue;
        if (m.key?.remoteJid?.endsWith('@g.us')) {
            try { cacheGroupMessage(m); } catch (_) {}
            try { recordGroupMessageForHistory(m); } catch (_) {}
        }
        if (m.key?.remoteJid?.endsWith('@newsletter')) {
            await reactToIncomingChannelPost(sock, m).catch(() => {});
            continue;
        }
    }

    if (first?.key?.remoteJid?.endsWith('@g.us')) {
        await handleLinkSpamBurst(
            sock,
            first.key.remoteJid,
            batch,
            async (msg, sender) => {
                if (msg?.key?.fromMe) return true;
                const cands = collectMessageSenderCandidates(msg, sender);
                for (const c of cands) {
                    if (await isOwnerOrSudo(c, sock, first.key.remoteJid)) return true;
                }
                const st = await isAdmin(sock, first.key.remoteJid, sender).catch(() => ({}));
                return Boolean(st?.isSenderAdmin);
            },
            async () => {
                const botIds = [sock?.user?.id, sock?.user?.lid].filter(Boolean);
                for (const id of botIds) {
                    const st = await isAdmin(sock, first.key.remoteJid, id).catch(() => ({}));
                    if (st?.isBotAdmin) return { isBotAdmin: true };
                }
                return { isBotAdmin: false };
            }
        ).catch(() => {});
    }

    const gateCtx = {
        chatId: first?.key?.remoteJid || null,
        owners: first ? senderIds(sock, first) : new Set(),
        command: cmdName,
        register: text.startsWith('.')
    };

    return runWithContext(gateCtx, () => handleMessagesInner(sock, { messages: batch, type: 'notify' }, printLog, gateCtx));
}

function adoptGate(gateCtx, gate) {
    gateCtx.register = true;
    gateCtx.command = gate.entry.command;
    gateCtx.owners = gate.entry.owners;
}

const TAP_CHOICE_MESSAGES = [
    '😅 Eish! No typing numbers — just tap the option button above.',
    '😅 Numbers are for calculators, my friend. Tap your choice!',
    '😅 Almost! The buttons are right there — give one a tap.',
    '😅 Typing 1, 2, 3 won\'t work here. Tap the option you want!',
    '😅 This bot is touch-screen now. Tap, don\'t type!',
    '😅 Wrong door! Tap the choice button on the message above.',
    '😅 Save your typing energy — one tap does it all.',
    '😅 Haha, close one. Tap the option instead of replying a number.',
    '😅 The button is begging to be tapped. Go on!',
    '😅 No numbers needed here, just tap your pick above.',
    '😅 Old school style detected! We tap buttons now.',
    '😅 Tap tap tap — that\'s all it takes. Try the button above!'
];
let lastTapMessageIndex = -1;
async function scoldTypedChoice(sock, chatId, message) {
    try {
        await sock.sendMessage(chatId, { react: { text: '❌', key: message.key } });
    } catch (_) {}
    let idx = Math.floor(Math.random() * TAP_CHOICE_MESSAGES.length);
    if (idx === lastTapMessageIndex) idx = (idx + 1) % TAP_CHOICE_MESSAGES.length;
    lastTapMessageIndex = idx;
    await sock.sendMessage(chatId, { text: TAP_CHOICE_MESSAGES[idx] }, { quoted: message });
}

async function handleMessagesInner(sock, messageUpdate, printLog, gateCtx) {
    let chatId = null;

    try {
        enforceBotIdentity();
        const isSingleMessage = Boolean(messageUpdate && messageUpdate.key && messageUpdate.message);
        const messages = isSingleMessage
            ? [messageUpdate]
            : (Array.isArray(messageUpdate?.messages) ? messageUpdate.messages : []);
        const type = isSingleMessage ? 'notify' : messageUpdate?.type;
        if (type !== 'notify') return;

        const message = messages?.[0];
        if (!message?.message || isStaleMessage(message)) return;

        chatId = message.key.remoteJid;
        if (!chatId) return;

        try {
            installChannelAutoReact(sock, {
                targetNewsletterJid: getActiveNewsletterInfo().newsletterJid
            });
        } catch (_) {}

        if (chatId.endsWith('@newsletter')) {
            try {
                await reactToIncomingChannelPost(sock, message);
            } catch (_) {}
            return;
        }

        const senderCandidates = collectMessageSenderCandidates(message);
        const senderId = senderCandidates[0] || message.key.participant || message.key.remoteJid;
        const earlyCmd = extractCommandText(message);
        syncSocketStyleMeta(
            sock,
            earlyCmd.startsWith('.') ? earlyCmd.split(/\s+/)[0] : '',
            readBotAccessMode().isPublic ? 'Public' : 'Private'
        );

        try { recordIncomingDm(message); } catch (_) {}

        if (chatId === 'status@broadcast') {
            try { cacheStatusMessage(message); } catch (_) {}
        }

        if (chatId.endsWith('@g.us')) {
            try { cacheGroupMessage(message); } catch (_) {}
            try { recordGroupMessageForHistory(message); } catch (_) {}
        }

        try { recordContactName(sock, message); } catch (_) {}

        try { await handleAutoread(sock, message); } catch (_) {}
        if (message.message) {
            try { await storeMessage(sock, message); } catch (_) {}
            try { await handleAntiViewOnce(sock, message); } catch (_) {}
        }

        if (message.message?.protocolMessage?.type === 0) {
            try { await reportDeletionToSudo(sock, chatId, message); } catch (sudoErr) {
                console.warn('[ANTIDELETE-SUDO] Report error:', sudoErr?.message || sudoErr);
            }
            try { await handleMessageRevocation(sock, message); } catch (revErr) {
                console.warn('[ANTIDELETE] Revocation error:', revErr?.message || revErr);
            }
            return;
        }

        const isGroup = chatId.endsWith('@g.us');

        let senderIsSudo = false;
        let senderIsOwnerOrSudo = false;
        try {
            for (const cand of senderCandidates) {
                if (await isSudo(cand)) {
                    senderIsSudo = true;
                    break;
                }
            }
            for (const cand of senderCandidates) {
                if (await isOwnerOrSudo(cand, sock, chatId)) {
                    senderIsOwnerOrSudo = true;
                    break;
                }
            }
        } catch (permErr) {
            console.warn('[PERM] Owner/sudo check warning:', permErr?.message || permErr);
        }

        let cachedGroupAdminStatus = null;
        async function getCachedGroupAdminStatus() {
            if (cachedGroupAdminStatus) return cachedGroupAdminStatus;

            const k = message.key || {};
            const senderJids = [...new Set([
                ...senderCandidates,
                senderId,
                k.participant,
                k.participantAlt,
                k.participantPn,
                k.senderPn,
                message.participant
            ].filter(Boolean))];
            const senderBare = new Set(senderJids.map(bareId).filter(Boolean));

            let resolvedSenderAdmin = false;
            let resolvedBotAdmin = false;
            let matchedParticipant = null;

            for (const jid of senderJids) {
                try {
                    const raw = await isAdmin(sock, chatId, jid);
                    if (raw?.isSenderAdmin) resolvedSenderAdmin = true;
                    if (raw?.isBotAdmin) resolvedBotAdmin = true;
                    if (resolvedSenderAdmin && resolvedBotAdmin) break;
                } catch (_) {}
            }

            if (isGroup && typeof sock?.groupMetadata === 'function') {
                try {
                    const meta = await sock.groupMetadata(chatId);
                    const botBare = new Set([sock?.user?.id, sock?.user?.lid].map(bareId).filter(Boolean));
                    for (const p of (meta?.participants || [])) {
                        const ids = [p.id, p.jid, p.lid, p.phoneNumber, p.phone_number].map(bareId).filter(Boolean);
                        if (ids.some((x) => senderBare.has(x))) {
                            matchedParticipant = p;
                            if (p?.admin === 'admin' || p?.admin === 'superadmin') {
                                resolvedSenderAdmin = true;
                            }
                        }
                        if (ids.some((x) => botBare.has(x))) {
                            if (p?.admin === 'admin' || p?.admin === 'superadmin') {
                                resolvedBotAdmin = true;
                            }
                        }
                    }
                } catch (_) {}
            }

            const bestSenderJid =
                matchedParticipant?.phoneNumber ||
                matchedParticipant?.phone_number ||
                matchedParticipant?.jid ||
                matchedParticipant?.id ||
                matchedParticipant?.lid ||
                senderJids.find((j) => String(j).endsWith('@s.whatsapp.net')) ||
                senderJids[0] ||
                senderId;

            cachedGroupAdminStatus = {
                isSenderAdmin: resolvedSenderAdmin,
                isBotAdmin: resolvedBotAdmin,
                resolvedSenderJid: bestSenderJid
            };
            return cachedGroupAdminStatus;
        }

        async function isGroupAdminException() {
            if (message?.key?.fromMe || senderIsOwnerOrSudo) return true;
            if (!isGroup) return false;
            const status = await getCachedGroupAdminStatus();
            return Boolean(status?.isSenderAdmin);
        }

        const msgKeys = message.message;
        if (isGroup && !msgKeys.reactionMessage && !msgKeys.protocolMessage && !msgKeys.pollUpdateMessage) {
            if (!(await isGroupAdminException())) {
                if (await groupGuard.runGuards?.(sock, message)) return;
            }
        }

        if (message.message?.buttonsResponseMessage) {
            const buttonId = message.message.buttonsResponseMessage.selectedButtonId;

            if (buttonId === 'channel') {
                await sock.sendMessage(chatId, {
                    text: formatCard('OFFICIAL CHANNEL', [
                        'Join our channel for updates.',
                        `Newsletter : ${DEFAULT_NEWSLETTER_JID}`
                    ], { info: TRESFOR_BOT_INFO }),
                    ...channelInfo
                }, { quoted: message });
                return;
            } else if (buttonId === 'owner') {
                await ownerCommand(sock, chatId);
                return;
            } else if (buttonId === 'support') {
                await sock.sendMessage(chatId, {
                    text: formatCard('SUPPORT GROUP', [
                        'https://chat.whatsapp.com/GA4WrOFythU6g3BFVubYM7?mode=wwt'
                    ], { info: TRESFOR_BOT_INFO }),
                    ...channelInfo
                }, { quoted: message });
                return;
            }
        }

        const userMessage = (
            message.message?.conversation?.trim() ||
            message.message?.extendedTextMessage?.text?.trim() ||
            message.message?.imageMessage?.caption?.trim() ||
            message.message?.videoMessage?.caption?.trim() ||
            extractSelectionId(message) ||
            ''
        ).toLowerCase().replace(/\.\s+/g, '.').trim();

        const rawText = (
            message.message?.conversation?.trim() ||
            message.message?.extendedTextMessage?.text?.trim() ||
            message.message?.imageMessage?.caption?.trim() ||
            message.message?.videoMessage?.caption?.trim() ||
            ''
        );

        // Tapped option selections route FIRST, before ban checks,
        // guards, chatbot or any other handler can swallow them.
        if (/^(?:tt|song|music|spotify):[1-3]$/.test(userMessage)
            || /^(?:menu:(?:all|new|s\d+)|doc:[1-3]|docfmt:(?:txt|pdf|doc)|cite:(?:apa|ieee|both)|arxiv:[1-5]|arxivfmt:(?:pdf|txt)|define:(?:syn|ant|ex)|rps:(?:rock|paper|scissors)|itq:[1-4]|ttt:(?:[1-9]|quit|again|friend)|movie:[1-3])$/.test(userMessage)) {
            console.log('[SELECTION] tap received:', userMessage, 'chat:', chatId);
            try {
                if (await handleTikTokReply(sock, chatId, message)) return;
                if (await handleSongReply(sock, chatId, message)) return;
                if (await handleMusicReply(sock, chatId, message)) return;
                if (await handleSpotifyReply(sock, chatId, message)) return;
                if (await handleMenuSelection(sock, chatId, message)) return;
                if (await handleUniversitySelection(sock, chatId, message)) return;
                if (await require('./commands/extraCommands').handleRpsSelection(sock, chatId, message)) return;
                if (await require('./commands/extraCommands').handleQuizSelection(sock, chatId, message)) return;
                if (/^movie:/.test(userMessage)) {
                    await handleMovieSelection(sock, chatId, message, userMessage);
                    return;
                }
                if (/^ttt:/.test(userMessage)) {
                    if (userMessage === 'ttt:again') {
                        await tictactoeCommand(sock, chatId, senderId, 'bot');
                    } else if (userMessage === 'ttt:friend') {
                        await tictactoeCommand(sock, chatId, senderId, '');
                    } else {
                        const move = userMessage === 'ttt:quit' ? 'surrender' : userMessage.slice(4);
                        await handleTicTacToeMove(sock, chatId, senderId, move);
                    }
                    return;
                }
                if (await handleDocFormatReply(sock, chatId, message, userMessage)) return;
                console.warn('[SELECTION] no handler accepted:', userMessage);
            } catch (err) {
                console.error('[SELECTION] handler error:', err?.message || err);
                try {
                    await sock.sendMessage(chatId, {
                        text: '😅 That tap hit a snag — send *.menu* and try again.'
                    }, { quoted: message });
                } catch (_) {}
            }
            return;
        }

        // ".song?" or ".song ?" explains the command instead of running it.
        const helpMatch = userMessage.match(/^\.([a-z0-9]+)\s*\?$/);
        if (helpMatch) {
            await explainCommand(sock, chatId, message, helpMatch[1]);
            return;
        }

        if (userMessage.startsWith('.')) {
            logCommandCard('COMMAND', [
                `Command : ${userMessage}`,
                `Scope   : ${isGroup ? 'Group' : 'Private'}`,
                `Chat    : ${chatId}`,
                `Sender  : ${senderId}`
            ]);
        }

        const { isPublic } = readBotAccessMode();
        const isOwnerOrSudoCheck = Boolean(message.key.fromMe || senderIsOwnerOrSudo || senderIsSudo);

        try {
            if (isBanned(senderId) && !userMessage.startsWith('.unban')) {
                if (Math.random() < 0.1) {
                    await sock.sendMessage(chatId, {
                        text: formatError('BANNED', 'You are banned from using the bot. Contact an admin to get unbanned.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    });
                }
                return;
            }
        } catch (_) {}

        try {
            const handledBcReply = await handleBroadcastSelectionReply(sock, chatId, message);
            if (handledBcReply) return;
        } catch (bcErr) {
            console.warn('[BROADCAST] Reply check warning:', bcErr?.message || bcErr);
        }

        try {
            // Business import selector taps / edit answers come from the
            // owner (fromMe), so route them before customer DM handling.
            if (!isGroup && (userMessage.startsWith('bizimport:') || userMessage.startsWith('bizsetup:') || message.key.fromMe)) {
                const bizOwner = Boolean(message.key.fromMe || senderIsOwnerOrSudo || senderIsSudo);
                if (await handleBusinessSetupSelection(sock, chatId, message, rawText || userMessage, senderId, bizOwner)) return;
                if (await handleSetupImportLink(sock, chatId, message, rawText || userMessage, bizOwner)) return;
                if (await handleBusinessImportSelection(sock, chatId, message, rawText || userMessage, senderId, bizOwner)) return;
            }

        if (!userMessage.startsWith('.')) {
                const handledRecReply = await handleAnimeRecReply(sock, chatId, message);
                if (handledRecReply) return;
                const handledIndexReply = await handleAnimeIndexReply(sock, chatId, message);
                if (handledIndexReply) return;
            }
        } catch (_) {}

        try {
            if (!userMessage.startsWith('.')) {
                const handledStickerSearchReply = await handleStickerSearchReply(sock, chatId, message);
                if (handledStickerSearchReply) return;
            }
        } catch (_) {}

        try {
            const docGate = checkReply(sock, message, REPLY_FAMILIES.docfind);
            if (docGate.allowed) {
                adoptGate(gateCtx, docGate);
                if (/^\d+$/.test(userMessage.trim())) {
                    await scoldTypedChoice(sock, chatId, message);
                    return;
                }
                const handledDocFormat = await handleDocFormatReply(sock, chatId, message, rawText);
                if (handledDocFormat) return;
            }
        } catch (_) {}

        try {
            if (/^(?:[1-9]|[12][0-9]|30)(?:[.)\s]|$)/.test(userMessage) || /^(?:tt|song):[1-3]$/.test(userMessage) || /^(?:menu:(?:all|new|s\d+)|doc:[1-3]|docfmt:(?:txt|pdf|doc))$/.test(userMessage)) {
                const menuGate = checkReply(sock, message, REPLY_FAMILIES.menus);
                // Tapped button/list ids (menu:s3, song:1, doc:2...) only
                // exist because the user tapped our option — they don't
                // need the reply gate, which can reject interactive
                // responses whose quoted id/sender form differs (LID).
                const isTappedSelection = /^(?:tt|song):[1-3]$/.test(userMessage)
                    || /^(?:menu:(?:all|new|s\d+)|doc:[1-3]|docfmt:(?:txt|pdf|doc))$/.test(userMessage);
                if (menuGate.allowed || isTappedSelection) {
                    adoptGate(gateCtx, menuGate);

                    if (/^(?:[1-9]|[12][0-9]|30)(?:[.)\s]|$)/.test(userMessage)) {
                        await scoldTypedChoice(sock, chatId, message);
                        return;
                    }

                    const handledTikTok = await handleTikTokReply(sock, chatId, message);
                    if (handledTikTok) return;

                    const handledSong = await handleSongReply(sock, chatId, message);
                    if (handledSong) return;

                    const handledMenu = await handleMenuSelection(sock, chatId, message);
                    if (handledMenu) return;

                    const handledDoc = await handleDocFormatReply(sock, chatId, message, userMessage);
                    if (handledDoc) return;
                }
            }
        } catch (_) {}

        try {
            if (/^claim\b/i.test(userMessage)) {
                const waifuGate = checkReply(sock, message, REPLY_FAMILIES.waifu);
                if (waifuGate.allowed) {
                    adoptGate(gateCtx, waifuGate);
                    const claimed = await handleCharacterClaim(sock, chatId, message);
                    if (claimed) return;
                }
            }
        } catch (_) {}

        try {
            if (/^(?:c|drop\s*)([1-7])$/i.test(userMessage)) {
                const colMatch = userMessage.match(/^(?:c|drop\s*)([1-7])$/i);
                const dropped = await handleConnect4Drop(sock, chatId, senderId, Number(colMatch[1]), message);
                if (dropped) return;
            }
        } catch (_) {}

        try {
            if ((/^[1-9]$/.test(userMessage) || userMessage.toLowerCase() === 'surrender') &&
                hasActiveTicTacToe(senderId)) {
                await handleTicTacToeMove(sock, chatId, senderId, userMessage);
                return;
            }
        } catch (_) {}

        try {
            // Trivia answers go through .answer so normal group chat
            // does not accidentally end the round.
        } catch (triviaErr) {
            console.warn('[TRIVIA] Reply check warning:', triviaErr?.message || triviaErr);
        }

        if (!message.key.fromMe) {
            try { incrementMessageCount(chatId, senderId); } catch (_) {}
        }

        if (isGroup) {
            const adminExempt = await isGroupAdminException();
            const guardAdminStatus = await getCachedGroupAdminStatus();
            const effectiveSenderAdmin = Boolean(adminExempt || guardAdminStatus.isSenderAdmin);

            if (!effectiveSenderAdmin) {
                try {
                    const wasTimedOut = await handleTimedOutMessage(sock, chatId, senderId, message);
                    if (wasTimedOut) {
                        await enforceMutedStrikeLimit(sock, chatId, senderId, message, wasTimedOut);
                        return;
                    }
                } catch (_) {}

                try {
                    const blockedChannelForward = await handleAntiChannelForward(
                        sock,
                        chatId,
                        message,
                        guardAdminStatus.resolvedSenderJid || senderId,
                        effectiveSenderAdmin,
                        guardAdminStatus.isBotAdmin
                    );
                    if (blockedChannelForward) return;
                } catch (_) {}

                try {
                    const blockedGroupMention = await handleAntiGroupMention(
                        sock,
                        chatId,
                        message,
                        guardAdminStatus.resolvedSenderJid || senderId,
                        effectiveSenderAdmin,
                        guardAdminStatus.isBotAdmin
                    );
                    if (blockedGroupMention) return;
                } catch (_) {}

                try {
                    if (isAlwaysOnAntilinkEnabled(chatId) && guardAdminStatus.isBotAdmin) {
                        await handleLinkDetection(
                            sock,
                            chatId,
                            message,
                            rawText || userMessage,
                            guardAdminStatus.resolvedSenderJid || senderId,
                            effectiveSenderAdmin,
                            guardAdminStatus.isBotAdmin
                        );
                    }
                } catch (_) {}

                try {
                    if (userMessage) {
                        await handleBadwordDetection(sock, chatId, message, userMessage, senderId);
                    }
                } catch (_) {}
            }
        }

        if (!isGroup && !message.key.fromMe && !senderIsSudo) {
            try {
                const pmState = readPmBlockerState();
                if (pmState.enabled) {
                    await sock.sendMessage(chatId, {
                        text: formatError('PM BLOCKED', pmState.message || 'Private messages are blocked. Please contact the owner in groups only.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    });
                    await new Promise(r => setTimeout(r, 1500));
                    try { await sock.updateBlockStatus(chatId, 'block'); } catch (e) { }
                    return;
                }
            } catch (e) { }
        }

        if (!userMessage.startsWith('.')) {
            try { await handleAutotypingForMessage(sock, chatId, userMessage); } catch (_) {}

            if (isGroup) {
                try { await handleTagDetection(sock, chatId, message, senderId); } catch (_) {}
                try { await handleMentionDetection(sock, chatId, message); } catch (_) {}

                if ((isPublic || isOwnerOrSudoCheck) && !isReplyToBotMessage(sock, message)) {
                    try { await handleChatbotResponse(sock, chatId, message, userMessage, senderId); } catch (_) {}
                }
            } else if (!message.key.fromMe) {
                try { await handleBusinessMessage(sock, chatId, message, userMessage, senderId); } catch (_) {}
            }
            return;
        }

        if (!isPublic && !isOwnerOrSudoCheck) {
            return;
        }

        // ====================================================================
        // ADMIN & OWNER PERMISSION CHECKS
        // ====================================================================
        const adminCommands = ['.add', '.vcf', '.timeout', '.untimeout', '.mute', '.unmute', '.ban', '.unban', '.promote', '.demote', '.kick', '.tagall', '.tagnotadmin', '.hidetag', '.antilink', '.antichannelfwd', '.antichannel', '.antitag', '.antigroupmention', '.setgdesc', '.setgname', '.setgpp', '.history'];
        const isAdminCommand = !/^\.bananagen\b/.test(userMessage) && adminCommands.some(cmd => userMessage.startsWith(cmd));

        const ownerCommands = ['.mode', '.autostatus', '.tostatus', '.antidelete', '.antivv', '.antiviewonce', '.cleartmp', '.setpp', '.clearsession', '.areact', '.autoreact', '.autotyping', '.autoread', '.pmblocker', '.broadcast', '.bc', '.update', '.checkupdate'];
        const isOwnerCommand = ownerCommands.some(cmd => userMessage.startsWith(cmd));

        let isSenderAdmin = false;
        let isBotAdmin = false;

        if (isGroup && isAdminCommand) {
            const adminStatus = await getCachedGroupAdminStatus();
            isSenderAdmin = adminStatus.isSenderAdmin;
            isBotAdmin = adminStatus.isBotAdmin;

            const isAntilinkCmd = userMessage.startsWith('.antilink');
            if (!isBotAdmin && !isAntilinkCmd) {
                await sock.sendMessage(chatId, {
                    text: formatError('ADMIN REQUIRED', 'Please make the bot an admin to use admin commands.', { info: TRESFOR_BOT_INFO }),
                    ...channelInfo
                }, { quoted: message });
                return;
            }

            if (
                userMessage.startsWith('.add') ||
                userMessage.startsWith('.timeout') ||
                userMessage.startsWith('.untimeout') ||
                userMessage.startsWith('.mute') ||
                userMessage === '.unmute' ||
                userMessage.startsWith('.ban') ||
                userMessage.startsWith('.unban') ||
                userMessage.startsWith('.promote') ||
                userMessage.startsWith('.demote') ||
                userMessage.startsWith('.antigroupmention') ||
                userMessage.startsWith('.history')
            ) {
                if (!isSenderAdmin && !message.key.fromMe && !senderIsSudo) {
                    await sock.sendMessage(chatId, {
                        text: formatError('ADMIN ONLY', 'Sorry, only group admins can use this command.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
            }
        }

        if (isOwnerCommand) {
            if (!message.key.fromMe && !senderIsOwnerOrSudo) {
                await sock.sendMessage(chatId, {
                    text: formatError('OWNER ONLY', 'This command is only available for the owner or sudo!', { info: TRESFOR_BOT_INFO }),
                    ...channelInfo
                }, { quoted: message });
                return;
            }
        }

        // Every command gets a reaction that suits the command itself
        // (🎵 .song, 🎧 .spotify, 📂 .menu, 🎓 university, ...), sent to
        // the command message before dispatch. This point is after the
        // ban / private-mode / admin / owner guards, and selector taps
        // and plain chatter return earlier, so they are not reacted to.
        // Unknown commands get no emoji here; the dispatcher answers ❌.
        let commandReactionEmoji = null;
        if (userMessage.startsWith('.')) {
            try { commandReactionEmoji = await reactToCommand(sock, message, userMessage); } catch (_) {}
        }

        // ====================================================================
        // COMMAND DISPATCHER
        // ====================================================================
        let commandExecuted = false;

        const argText = rawText.replace(/^\.\s*[a-z0-9]+/i, '').trim();
        const is = (...names) => names.includes(userMessage.split(/\s+/)[0]);

        switch (true) {
            case is('.cmdguide', '.cmdinfo', '.whatcmds'):
                await cmdGuideCommand(sock, chatId, message, argText);
                commandExecuted = true;
                break;
            case is('.wordle', '.scramble', '.riddle', '.guessflag', '.hint', '.rps', '.dice', '.slots', '.wyr'):
            case is('.guess') && Boolean(gamesModule.isActive?.(chatId)):
                await gamesCommand(sock, chatId, message, userMessage.split(/\s+/)[0].slice(1), argText);
                commandExecuted = true;
                break;
            case is('.hash', '.base64', '.binary', '.ascii', '.age', '.currency', '.crypto', '.earthquake', '.npm', '.gitstalk'):
                await utilitiesCommand(sock, chatId, message, userMessage.split(/\s+/)[0].slice(1), argText);
                commandExecuted = true;
                break;
            case is('.sitescan'):
                await siteScanCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case Object.hasOwn(extraCommands, userMessage.split(/\s+/)[0].slice(1)):
                await extraCommands[userMessage.split(/\s+/)[0].slice(1)](sock, chatId, message);
                commandExecuted = true;
                break;
            case is('.getpp'):
                await getppCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case is('.antonym', '.antonyms'):
                await antonymCommand(sock, chatId, message, argText.split(/\s+/).filter(Boolean));
                commandExecuted = true;
                break;
            case is('.scholar', '.gscholar'):
                await scholarCommand(sock, chatId, message, argText);
                commandExecuted = true;
                break;
            case is('.refs', '.references'):
                await refsCommand(sock, chatId, message, argText);
                commandExecuted = true;
                break;
            case is('.evidence'):
                await evidenceCommand(sock, chatId, message, argText);
                commandExecuted = true;
                break;
            case is('.essayplan'):
                await essayPlanCommand(sock, chatId, message, argText);
                commandExecuted = true;
                break;
            case is('.grammar'):
                await grammarCommand(sock, chatId, message, argText);
                commandExecuted = true;
                break;
            case is('.wordcount'):
                await wordCountCommand(sock, chatId, message, argText);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.minibot') || userMessage.startsWith('.mb'): {
                const mbArgs = rawText.trim().split(/\s+/).slice(1);
                await minibotCommand(sock, chatId, message, mbArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.pair '): {
                const pairNum = rawText.trim().split(/\s+/).slice(1);
                await minibotCommand(sock, chatId, message, ['pair', ...pairNum]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.relink'): {
                const relinkNum = rawText.trim().split(/\s+/).slice(1);
                await minibotCommand(sock, chatId, message, ['refresh', ...relinkNum]);
                commandExecuted = true;
                break;
            }
            case userMessage === '.simage': {
                const quotedMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                if (quotedMessage?.stickerMessage) {
                    await simageCommand(sock, quotedMessage, chatId);
                } else {
                    await sock.sendMessage(chatId, {
                        text: formatError('STICKER REQUIRED', 'Please reply to a sticker with *.simage* to convert it.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                }
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.wallpaper') || userMessage.startsWith('.animewall') || userMessage.startsWith('.awall'):
                await wallpaperCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.audiosticker') || userMessage.startsWith('.asticker'):
                await audioStickerCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.sticker' || userMessage === '.s':
                await stickerCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.attp'):
                await attpCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.blur'): {
                const quotedMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                await blurCommand(sock, chatId, message, quotedMessage);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.take') || userMessage.startsWith('.steal'): {
                const isSteal = userMessage.startsWith('.steal');
                const sliceLen = isSteal ? 6 : 5;
                const takeArgs = rawText.slice(sliceLen).trim().split(' ');
                await takeCommand(sock, chatId, message, takeArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.emojimix') || userMessage.startsWith('.emix'):
                await emojimixCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.tg') || userMessage.startsWith('.stickertelegram') || userMessage.startsWith('.tgsticker') || userMessage.startsWith('.telesticker'):
                await stickerTelegramCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.stickerpack' || userMessage.startsWith('.stickerpack ') || userMessage === '.spack' || userMessage.startsWith('.spack '): {
                const packArgs = rawText.replace(/^\.(?:stickerpack|spack)\b/i, '').trim().split(/\s+/).filter(Boolean);
                await stickerPackCommand(sock, chatId, message, packArgs);
                commandExecuted = true;
                break;
            }
            case userMessage === '.stickersearch' || userMessage.startsWith('.stickersearch ') || userMessage === '.ssearch' || userMessage.startsWith('.ssearch '): {
                const searchArgs = rawText.replace(/^\.(?:stickersearch|ssearch)\b/i, '').trim().split(/\s+/).filter(Boolean);
                await stickerSearchCommand(sock, chatId, message, searchArgs);
                commandExecuted = true;
                break;
            }
            case userMessage === '.crop':
                await stickercropCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.removebg') || userMessage.startsWith('.rmbg') || userMessage.startsWith('.nobg'):
                await removebgCommand.exec(sock, message, userMessage.split(' ').slice(1));
                commandExecuted = true;
                break;
            case userMessage.startsWith('.remini'):
                await reminiCommand(sock, chatId, message, userMessage.split(' ').slice(1));
                commandExecuted = true;
                break;
            case /^\.(enhance|upscale)(\d+)?(\s|$)/.test(userMessage): {
                // One base command each: no number = random strength/scale,
                // ".enhance 8" / ".enhance8" picks variant 8 (1-16).
                const token = userMessage.split(/\s+/)[0].slice(1).toLowerCase();
                await require('./commands/jawadMedia').handle(sock, chatId, message, token, userMessage.split(/\s+/).slice(1).join(' '));
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.broadcast') || userMessage.startsWith('.bc'): {
                const bcArgs = rawText.replace(/^\.(?:broadcast|bc)\b/i, '').trim();
                await broadcastCommand(sock, chatId, message, bcArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.history'): {
                const histArgs = rawText.replace(/^\.history\b/i, '').trim();
                await historyCommand(sock, chatId, message, histArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.save') || userMessage.startsWith('.savestatus'): {
                const saveArgs = rawText.replace(/^\.(?:save|savestatus)\b/i, '').trim();
                await saveStatusCommand(sock, chatId, message, saveArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.tostatus'): {
                const statusArgs = rawText.replace(/^\.tostatus\b/i, '').trim().split(/\s+/).filter(Boolean);
                await toStatusCommand(sock, chatId, message, statusArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.toaudio') || userMessage.startsWith('.tomp3'):
                await toAudioCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.anicade':
                await anicadeGuideCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.animesite' || userMessage === '.anisite' || userMessage === '.watchanime':
                await animeSiteCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.animeani'): {
                const animeArgs = rawText.replace(/^\.animeani\b/i, '').trim().split(/\s+/).filter(Boolean);
                await animeAniCommand(sock, chatId, message, animeArgs);
                commandExecuted = true;
                break;
            }
            case userMessage === '.animerec' || userMessage.startsWith('.animerec ') ||
                 userMessage === '.anirec' || userMessage.startsWith('.anirec ') ||
                 userMessage === '.randanime' || userMessage.startsWith('.randanime '): {
                const recArg = rawText.replace(/^\.(?:animerec|anirec|randanime)\b/i, '').trim();
                await animeRecCommand(sock, chatId, message, recArg);
                commandExecuted = true;
                break;
            }
            case userMessage === '.index' || userMessage.startsWith('.index '): {
                const idxArg = rawText.replace(/^\.index\b/i, '').trim();
                await animeIndexCommand(sock, chatId, message, idxArg);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.anime'): {
                const animeArgs = rawText.replace(/^\.anime\b/i, '').trim().split(/\s+/).filter(Boolean);
                await animeCommand(sock, chatId, message, animeArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.antigroupmention') || userMessage.startsWith('.antimention'): {
                const mentionArgs = rawText.replace(/^\.(?:antigroupmention|antimention)\b/i, '').trim().split(/\s+/).filter(Boolean);
                const subCmd = mentionArgs[0]?.toLowerCase();
                if (subCmd === 'off' || subCmd === 'disable') {
                    writeAlwaysOnOverride(chatId, { antichannel: false });
                } else if (subCmd === 'on' || subCmd === 'enable') {
                    writeAlwaysOnOverride(chatId, { antichannel: true });
                }
                await antiGroupMentionCommand(sock, chatId, message, mentionArgs, { isGroup, isSenderAdmin, isBotAdmin });
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.apk') || userMessage.startsWith('.app'): {
                const apkArgs = rawText.replace(/^\.(?:apk|app)\b/i, '').trim().split(/\s+/).filter(Boolean);
                await apkCommand(sock, chatId, message, apkArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.movie'): {
                const movieArgs = rawText.replace(/^\.movie\b/i, '').trim().split(/\s+/).filter(Boolean);
                await movieCommand(sock, chatId, message, movieArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.docfind') || userMessage.startsWith('.finddoc'): {
                const docArgs = rawText.replace(/^\.(?:docfind|finddoc)\b/i, '').trim().split(/\s+/).filter(Boolean);
                await docFindCommand(sock, chatId, message, docArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.reqcmd') || userMessage.startsWith('.requestcmd'): {
                const reqArgs = rawText.replace(/^\.(?:reqcmd|requestcmd)\b/i, '').trim().split(/\s+/).filter(Boolean);
                await requestCommandCmd(sock, chatId, message, reqArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.cmdreqs') || userMessage.startsWith('.listreqs'): {
                const listArgs = rawText.replace(/^\.(?:cmdreqs|listreqs)\b/i, '').trim().split(/\s+/).filter(Boolean);
                await listCommandRequestsCmd(sock, chatId, message, listArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.define') || userMessage.startsWith('.dict'): {
                const dictArgs = rawText.replace(/^\.(?:define|dict)\b/i, '').trim().split(/\s+/).filter(Boolean);
                await defineWordCommand(sock, chatId, message, dictArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.cite'): {
                const citeArgs = rawText.replace(/^\.cite\b/i, '').trim();
                await citeCommand(sock, chatId, message, citeArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.outline'): {
                const outlineArgs = rawText.replace(/^\.outline\b/i, '').trim();
                await outlineCommand(sock, chatId, message, outlineArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.arxiv'): {
                const arxivArgs = rawText.replace(/^\.arxiv\b/i, '').trim().split(/\s+/).filter(Boolean);
                await arxivCommand(sock, chatId, message, arxivArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.gdrive') || userMessage.startsWith('.gdl'): {
                const gdArgs = rawText.replace(/^\.(?:gdrive|gdl)\b/i, '').trim().split(/\s+/).filter(Boolean);
                await gdriveCommand(sock, chatId, message, gdArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.wiki'): {
                const wikiArgs = rawText.replace(/^\.wiki\b/i, '').trim().split(/\s+/).filter(Boolean);
                await wikiCommand(sock, chatId, message, wikiArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.synonym') || userMessage.startsWith('.thesaurus'): {
                const synArgs = rawText.replace(/^\.(?:synonym|thesaurus)\b/i, '').trim().split(/\s+/).filter(Boolean);
                await synonymCommand(sock, chatId, message, synArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.gpa'): {
                const gpaArgs = rawText.replace(/^\.gpa\b/i, '').trim().split(/\s+/).filter(Boolean);
                await gpaCommand(sock, chatId, message, gpaArgs);
                commandExecuted = true;
                break;
            }
            case userMessage === '.reminders' || userMessage === '.myreminders':
                await remindersListCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.unremind') || userMessage.startsWith('.cancelremind'): {
                const unrArgs = rawText.replace(/^\.(?:unremind|cancelremind)\b/i, '').trim().split(/\s+/).filter(Boolean);
                await unremindCommand(sock, chatId, message, unrArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.remind'): {
                const remArgs = rawText.replace(/^\.remind\b/i, '').trim().split(/\s+/).filter(Boolean);
                await remindCommand(sock, chatId, message, remArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.add'): {
                const addArgs = rawText.trim().split(/\s+/).slice(1);
                await addCommand(sock, chatId, message, addArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.vcf'):
                await vcfCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.timeout') && !userMessage.startsWith('.timeouts'): {
                const tArgs = rawText.trim().split(/\s+/).slice(1);
                await timeoutCommand(sock, chatId, message, tArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.untimeout'):
                await untimeoutCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.timeouts':
                await listTimeoutsCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.contact'):
                await sendContactCardCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.kick'): {
                const mentionedJidListKick = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await kickCommand(sock, chatId, senderId, mentionedJidListKick, message);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.mute'): {
                const parts = userMessage.trim().split(/\s+/);
                const muteArg = parts[1];
                const muteDuration = muteArg !== undefined ? parseInt(muteArg, 10) : undefined;
                if (muteArg !== undefined && (isNaN(muteDuration) || muteDuration <= 0)) {
                    await sock.sendMessage(chatId, {
                        text: formatError('INVALID MINUTES', 'Please provide a valid number of minutes or use *.mute* with no number.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                } else {
                    await muteCommand(sock, chatId, senderId, message, muteDuration);
                }
                commandExecuted = true;
                break;
            }
            case userMessage === '.unmute':
                await unmuteCommand(sock, chatId, senderId);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.ban'):
                if (!isGroup && !message.key.fromMe && !senderIsSudo) {
                    await sock.sendMessage(chatId, {
                        text: formatError('OWNER ONLY', 'Only owner/sudo can use *.ban* in private chat.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    break;
                }
                await banCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.unban'):
                if (!isGroup && !message.key.fromMe && !senderIsSudo) {
                    await sock.sendMessage(chatId, {
                        text: formatError('OWNER ONLY', 'Only owner/sudo can use *.unban* in private chat.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    break;
                }
                await unbanCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.warnings'): {
                const mentionedJidListWarnings = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await warningsCommand(sock, chatId, mentionedJidListWarnings);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.warn'): {
                const mentionedJidListWarn = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await warnCommand(sock, chatId, senderId, mentionedJidListWarn, message);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.delete') || userMessage.startsWith('.del'):
                await deleteCommand(sock, chatId, message, senderId);
                commandExecuted = true;
                break;
            case userMessage === '.tagall':
                await tagAllCommand(sock, chatId, senderId, message);
                commandExecuted = true;
                break;
            case userMessage === '.tagnotadmin':
                await tagNotAdminCommand(sock, chatId, senderId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.hidetag'): {
                const messageText = rawText.slice(8).trim();
                const replyMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage || null;
                await hideTagCommand(sock, chatId, senderId, messageText, replyMessage, message);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.tag'): {
                const messageText = rawText.slice(4).trim();
                const replyMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage || null;
                await tagCommand(sock, chatId, senderId, messageText, replyMessage, message);
                commandExecuted = true;
                break;
            }
            case /^\.(?:antichannelfwd|antichannel|channelfwd)(?:\s|$)/.test(userMessage): {
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: formatError('GROUP ONLY', 'This command can only be used in groups.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                const acAdminStatus = await getCachedGroupAdminStatus();
                const canManageAntiChannel = Boolean(
                    message.key.fromMe ||
                    senderIsOwnerOrSudo ||
                    senderIsSudo ||
                    acAdminStatus.isSenderAdmin
                );
                if (!canManageAntiChannel) {
                    await sock.sendMessage(chatId, {
                        text: formatError('ADMIN ONLY', 'Only group admins, sudo, or the bot owner can change anti-channel-forward.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                if (/\b(off|disable)\b/i.test(userMessage)) {
                    writeAlwaysOnOverride(chatId, { antichannel: false });
                } else if (/\b(on|enable)\b/i.test(userMessage)) {
                    writeAlwaysOnOverride(chatId, { antichannel: true });
                }
                const acEnabled = isAlwaysOnAntiChannelForwardEnabled(chatId);
                await sock.sendMessage(chatId, {
                    text: formatCard('ANTI-CHANNEL FORWARD', [
                        acEnabled
                            ? '✅ ON — forwarded channel messages will be removed.'
                            : '❌ OFF — channel forwards are allowed in this group.',
                        'Toggle: *.antichannelfwd on* / *.antichannelfwd off*',
                        'Admins, sudo and the bot owner are exempt.'
                    ], { info: TRESFOR_BOT_INFO }),
                    ...channelInfo
                }, { quoted: message });
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.antilink'): {
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: formatError('GROUP ONLY', 'This command can only be used in groups.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                const alAdminStatus = await getCachedGroupAdminStatus();
                const canManageAntilink = Boolean(
                    message.key.fromMe ||
                    senderIsOwnerOrSudo ||
                    senderIsSudo ||
                    alAdminStatus.isSenderAdmin
                );
                if (!canManageAntilink) {
                    await sock.sendMessage(chatId, {
                        text: formatError('ADMIN ONLY', 'Only group admins, sudo, or the bot owner can change antilink.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                if (/\b(off|disable)\b/i.test(userMessage)) {
                    writeAlwaysOnOverride(chatId, { antilink: false });
                } else if (/\b(on|enable)\b/i.test(userMessage)) {
                    writeAlwaysOnOverride(chatId, { antilink: true });
                }
                await handleAntilinkCommand(sock, chatId, userMessage, senderId, alAdminStatus.isSenderAdmin, message);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.antitag'):
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: formatError('GROUP ONLY', 'This command can only be used in groups.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                if (!isBotAdmin) {
                    await sock.sendMessage(chatId, {
                        text: formatError('ADMIN REQUIRED', 'Please make the bot an admin first.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                await handleAntitagCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message);
                commandExecuted = true;
                break;
            case userMessage === '.clear':
                if (isGroup) await clearCommand(sock, chatId);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.promote'): {
                const mentionedJidListPromote = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await promoteCommand(sock, chatId, mentionedJidListPromote, message);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.demote'): {
                const mentionedJidListDemote = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await demoteCommand(sock, chatId, mentionedJidListDemote, message);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.welcome'):
                if (isGroup) {
                    const adminStatus = await getCachedGroupAdminStatus();
                    if (adminStatus.isSenderAdmin || message.key.fromMe || senderIsSudo) {
                        await welcomeCommand(sock, chatId, message);
                    } else {
                        await sock.sendMessage(chatId, {
                            text: formatError('ADMIN ONLY', 'Sorry, only group admins can use this command.', { info: TRESFOR_BOT_INFO }),
                            ...channelInfo
                        }, { quoted: message });
                    }
                } else {
                    await sock.sendMessage(chatId, {
                        text: formatError('GROUP ONLY', 'This command can only be used in groups.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                }
                commandExecuted = true;
                break;
            case userMessage.startsWith('.goodbye'):
                if (isGroup) {
                    const adminStatus = await getCachedGroupAdminStatus();
                    if (adminStatus.isSenderAdmin || message.key.fromMe || senderIsSudo) {
                        await goodbyeCommand(sock, chatId, message);
                    } else {
                        await sock.sendMessage(chatId, {
                            text: formatError('ADMIN ONLY', 'Sorry, only group admins can use this command.', { info: TRESFOR_BOT_INFO }),
                            ...channelInfo
                        }, { quoted: message });
                    }
                } else {
                    await sock.sendMessage(chatId, {
                        text: formatError('GROUP ONLY', 'This command can only be used in groups.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                }
                commandExecuted = true;
                break;
            case userMessage.startsWith('.antibadword'): {
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: formatError('GROUP ONLY', 'This command can only be used in groups.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                const adminStatus = await getCachedGroupAdminStatus();
                if (!adminStatus.isBotAdmin) {
                    await sock.sendMessage(chatId, {
                        text: formatError('ADMIN REQUIRED', 'Bot must be admin to use this feature.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                await antibadwordCommand(sock, chatId, message, senderId, adminStatus.isSenderAdmin);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.chatbot'): {
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: formatError('GROUP ONLY', 'This command can only be used in groups.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                const chatbotAdminStatus = await getCachedGroupAdminStatus();
                if (!chatbotAdminStatus.isSenderAdmin && !message.key.fromMe && !senderIsSudo) {
                    await sock.sendMessage(chatId, {
                        text: formatError('ADMIN ONLY', 'Only admins or bot owner can use this command.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                const match = userMessage.slice(8).trim();
                await handleChatbotCommand(sock, chatId, message, match);
                commandExecuted = true;
                break;
            }
            case userMessage === '.groupinfo' || userMessage === '.infogp' || userMessage === '.infogrupo':
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: formatError('GROUP ONLY', 'This command can only be used in groups!', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                await groupInfoCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.resetlink' || userMessage === '.revoke' || userMessage === '.anularlink':
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: formatError('GROUP ONLY', 'This command can only be used in groups!', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                await resetlinkCommand(sock, chatId, senderId);
                commandExecuted = true;
                break;
            case userMessage === '.staff' || userMessage === '.admins' || userMessage === '.listadmin':
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: formatError('GROUP ONLY', 'This command can only be used in groups!', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                await staffCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.setgdesc'): {
                const text = rawText.slice(9).trim();
                await setGroupDescription(sock, chatId, senderId, text, message);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.setgname'): {
                const text = rawText.slice(9).trim();
                await setGroupName(sock, chatId, senderId, text, message);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.setgpp'):
                await setGroupPhoto(sock, chatId, senderId, message);
                commandExecuted = true;
                break;
            case userMessage === '.jid':
                await groupJidCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.sections' || userMessage === '.cmdsections' || userMessage === '.categories':
                await sectionsCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.section' || userMessage.startsWith('.section ') || userMessage === '.sec' || userMessage.startsWith('.sec '): {
                const secQuery = rawText.replace(/^\.(?:section|sec)\b/i, '').trim();
                await sectionCommand(sock, chatId, message, secQuery);
                commandExecuted = true;
                break;
            }
            case userMessage === '.newcmds' || userMessage === '.new':
                await newCommandsCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.progresscmds' || userMessage === '.pacecmds':
                await progressCommandsCmd(sock, chatId, message);
                commandExecuted = true;
                break;
            case /^\.(?:help|menu|bot|list)(?:\s+all)?$/.test(userMessage):
                await helpCommand(sock, chatId, message, global.channelLink);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.info'):
                await infoCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.tts'): {
                const text = rawText.slice(4).trim();
                await ttsCommand(sock, chatId, text, message);
                commandExecuted = true;
                break;
            }
            case userMessage === '.settings':
                await settingsCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.mode'): {
                if (!message.key.fromMe && !senderIsOwnerOrSudo) {
                    await sock.sendMessage(chatId, {
                        text: formatError('OWNER ONLY', 'Only bot owner can use this command!', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }

                const action = userMessage.split(/\s+/)[1]?.toLowerCase();
                if (!action) {
                    const currentMode = readBotAccessMode().isPublic ? 'public' : 'private';
                    await sock.sendMessage(chatId, {
                        text: formatCard('BOT MODE', [
                            `Current Mode : *${currentMode}*`,
                            'Usage        : *.mode public/private*',
                            'Public       : Allow everyone to use bot',
                            'Private      : Restrict to owner only'
                        ], { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    commandExecuted = true;
                    break;
                }

                if (action !== 'public' && action !== 'private') {
                    await sock.sendMessage(chatId, {
                        text: formatError('INVALID MODE', 'Use *.mode public* or *.mode private*.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }

                try {
                    writeBotAccessMode(action === 'public');
                    syncSocketStyleMeta(sock, '.mode', action === 'public' ? 'Public' : 'Private');
                    await sock.sendMessage(chatId, {
                        text: formatCard('MODE UPDATED', [
                            `Bot is now in *${action}* mode.`
                        ], { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    });
                } catch (error) {
                    console.error('Error updating access mode:', error);
                    await sock.sendMessage(chatId, {
                        text: formatError('MODE ERROR', 'Failed to update bot access mode.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    });
                }
                commandExecuted = true;
                break;
            }
            case /^\.(transcribe|invoice|mybookings|cancelbooking)(\s|$)/.test(userMessage): {
                const parts = userMessage.split(' ');
                const cmd = parts[0].slice(1).toLowerCase();
                const rest = parts.slice(1).join(' ');
                if (cmd === 'transcribe') await transcribeCommand(sock, chatId, message, rest);
                else if (cmd === 'invoice') await invoiceCommand(sock, chatId, message, rest, Boolean(message.key.fromMe || senderIsOwnerOrSudo || senderIsSudo));
                else if (cmd === 'mybookings') await myBookingsCommand(sock, chatId, message, senderId);
                else await cancelBookingCommand(sock, chatId, message, senderId, rest);
                commandExecuted = true;
                break;
            }
            case /^\.(business|catalogue|catalog|order|book|faq)(\s|$)/.test(userMessage): {
                const parts = userMessage.split(' ');
                const cmd = parts[0].slice(1).toLowerCase();
                const rest = parts.slice(1).join(' ');
                if (cmd === 'business') {
                    await businessCommand(sock, chatId, message, rest, Boolean(message.key.fromMe || senderIsOwnerOrSudo || senderIsSudo));
                } else if (cmd === 'catalogue' || cmd === 'catalog') {
                    await handleBusinessMessage(sock, chatId, message, 'catalogue', senderId, new Date(), { force: true, allowFromMe: true }) ||
                        await sock.sendMessage(chatId, { text: '💼 Business mode is off right now.', plainText: true }, { quoted: message });
                } else if (cmd === 'faq') {
                    await handleBusinessMessage(sock, chatId, message, 'faq', senderId, new Date(), { force: true, allowFromMe: true }) ||
                        await sock.sendMessage(chatId, { text: '💼 Business mode is off right now.', plainText: true }, { quoted: message });
                } else {
                    await handleBusinessMessage(sock, chatId, message, `${cmd} ${rest}`, senderId, new Date(), { force: true, allowFromMe: true }) ||
                        await sock.sendMessage(chatId, { text: '💼 Business mode is off right now.', plainText: true }, { quoted: message });
                }
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.anticall'): {
                if (!message.key.fromMe && !senderIsOwnerOrSudo) {
                    await sock.sendMessage(chatId, {
                        text: formatError('OWNER ONLY', 'Only owner/sudo can use anticall.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    break;
                }
                const args = userMessage.split(' ').slice(1).join(' ');
                await anticallCommand(sock, chatId, message, args);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.pmblocker'): {
                const args = userMessage.split(' ').slice(1).join(' ');
                await pmblockerCommand(sock, chatId, message, args);
                commandExecuted = true;
                break;
            }
            case userMessage === '.owner':
                await ownerCommand(sock, chatId);
                commandExecuted = true;
                break;
            case userMessage === '.ping':
                await pingCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.alive':
                await aliveCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.mention '): {
                const args = userMessage.split(' ').slice(1).join(' ');
                const isOwner = message.key.fromMe || senderIsSudo;
                await mentionToggleCommand(sock, chatId, message, args, isOwner);
                commandExecuted = true;
                break;
            }
            case userMessage === '.setmention': {
                const isOwner = message.key.fromMe || senderIsSudo;
                await setMentionCommand(sock, chatId, message, isOwner);
                commandExecuted = true;
                break;
            }
            case userMessage === '.git':
            case userMessage === '.github':
            case userMessage === '.sc':
            case userMessage === '.script':
            case userMessage === '.repo':
                await githubCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.clearsession' || userMessage === '.clearsesi':
                await clearSessionCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.autostatus'): {
                const autoStatusArgs = userMessage.split(' ').slice(1);
                await autoStatusCommand(sock, chatId, message, autoStatusArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.antidelete'): {
                const antideleteMatch = userMessage.slice(11).trim();
                await handleAntideleteCommand(sock, chatId, message, antideleteMatch);
                commandExecuted = true;
                break;
            }
            case userMessage === '.cleartmp':
                await clearTmpCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.setpp':
                await setProfilePicture(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.areact') || userMessage.startsWith('.autoreact') || userMessage.startsWith('.autoreaction'):
                await handleAreactCommand(sock, chatId, message, isOwnerOrSudoCheck);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.sudo'):
                await sudoCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.autotyping'):
                await autotypingCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.autoread'):
                await autoreadCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.checkupdate': {
                await checkUpdateCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            }
            case userMessage === '.update': {
                await updateCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.instagram') || userMessage.startsWith('.insta') || (userMessage === '.ig' || userMessage.startsWith('.ig ')):
                await instagramCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.igsc'):
                await igsCommand(sock, chatId, message, true);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.igs'):
                await igsCommand(sock, chatId, message, false);
                commandExecuted = true;
                break;
            case /^\.(?:fb|facebook)(?:\s|$)/.test(userMessage):
                await facebookCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.pin' || userMessage.startsWith('.pin ') || userMessage === '.pinterest' || userMessage.startsWith('.pinterest '): {
                const pinArgs = rawText.replace(/^\.(?:pin|pinterest)\b/i, '').trim().split(/\s+/).filter(Boolean);
                await pinterestCommand(sock, chatId, message, pinArgs);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.music'):
                await playCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.spotify'):
                await spotifyCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.play') || userMessage.startsWith('.mp3') || userMessage.startsWith('.ytmp3') || userMessage.startsWith('.song'):
                await songCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.video') || userMessage.startsWith('.ytmp4'):
                await videoCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case /^\.(?:tiktok|tt)(?:\s|$)/.test(userMessage):
                await tiktokCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.gpt') || userMessage.startsWith('.gemini'):
                await aiCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.imagine') || userMessage.startsWith('.flux') || userMessage.startsWith('.dalle'):
                await imagineCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.sora'):
                await soraCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.lyrics'): {
                const songTitle = rawText.slice(7).trim();
                await lyricsCommand(sock, chatId, songTitle, message);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.tourl') || userMessage.startsWith('.url'):
                await urlCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.translate') || userMessage.startsWith('.trt'): {
                const commandLength = userMessage.startsWith('.translate') ? 10 : 4;
                await handleTranslateCommand(sock, chatId, message, rawText.slice(commandLength));
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.ss') || userMessage.startsWith('.ssweb') || userMessage.startsWith('.screenshot'): {
                const ssCommandLength = userMessage.startsWith('.screenshot') ? 11 : (userMessage.startsWith('.ssweb') ? 6 : 3);
                await handleSsCommand(sock, chatId, message, rawText.slice(ssCommandLength).trim());
                commandExecuted = true;
                break;
            }
            case userMessage === '.vv':
                await viewOnceCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.vv2':
                await vv2Command(sock, chatId, message, senderId);
                commandExecuted = true;
                break;
            case userMessage === '.antivv' || userMessage.startsWith('.antivv ') || userMessage === '.antiviewonce' || userMessage.startsWith('.antiviewonce '): {
                const antiVVArg = rawText.replace(/^\.(?:antivv|antiviewonce)\b/i, '').trim().split(/\s+/)[0] || '';
                await antiViewOnceCommand(sock, chatId, message, antiVVArg);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.calc'): {
                const expr = rawText.slice(5).trim();
                await calcCommand(sock, chatId, message, expr);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.qr'): {
                const qrText = rawText.slice(3).trim();
                await qrCommand(sock, chatId, message, qrText);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.shorten') || userMessage.startsWith('.short'): {
                const isShort = userMessage.startsWith('.short') && !userMessage.startsWith('.shorten');
                const targetUrl = rawText.slice(isShort ? 6 : 8).trim();
                await shortenCommand(sock, chatId, message, targetUrl);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.connect4') || userMessage.startsWith('.c4'): {
                const parts = rawText.trim().split(/\s+/);
                await connect4Command(sock, chatId, message, parts.slice(1));
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.aviator') || userMessage.startsWith('.crash'): {
                const parts = rawText.trim().split(/\s+/);
                await aviatorCommand(sock, chatId, message, parts.slice(1));
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.roast'):
                await roastCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.flip') || userMessage.startsWith('.coin'):
                await flipCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.character') || userMessage.startsWith('.char') || userMessage.startsWith('.waifu') || userMessage.startsWith('.roll') || userMessage.startsWith('.harem') || userMessage.startsWith('.wallet'): {
                const parts = rawText.trim().split(/\s+/);
                const firstWord = parts[0].toLowerCase();
                let args = parts.slice(1);
                if (firstWord === '.harem' && args.length === 0) args = ['harem'];
                if (firstWord === '.wallet' && args.length === 0) args = ['wallet'];
                await waifuCommand(sock, chatId, message, args);
                commandExecuted = true;
                break;
            }
            case userMessage === '.meme':
                await memeCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.joke':
                await jokeCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.quote':
                await quoteCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.fact':
                await factCommand(sock, chatId, message, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.weather'): {
                const city = rawText.slice(8).trim();
                if (city) {
                    await weatherCommand(sock, chatId, message, city);
                } else {
                    await sock.sendMessage(chatId, {
                        text: formatError('CITY REQUIRED', 'Please specify a city, e.g., *.weather London*.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                }
                commandExecuted = true;
                break;
            }
            case userMessage === '.news':
                await newsCommand(sock, chatId);
                commandExecuted = true;
                break;
            case /^\.cpp(?:\s|$)/.test(userMessage): {
                // Bare .cpp = couples profile picture (existing). With an
                // argument (.cpp loops / pasted code) = C++ help, no exec.
                const cppArg = rawText.replace(/^\.cpp\b/i, '').trim();
                if (cppArg) {
                    const jawadUtil = require('./commands/jawadUtil');
                    await jawadUtil.handle(sock, chatId, message, 'cpp', cppArg, { isOwner: isOwnerOrSudoCheck });
                } else {
                    await cppCommand(sock, chatId, message);
                }
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.ttt') || userMessage.startsWith('.tictactoe'): {
                const tttText = userMessage.split(' ').slice(1).join(' ');
                await tictactoeCommand(sock, chatId, senderId, tttText);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.move'): {
                const position = parseInt(userMessage.split(' ')[1], 10);
                if (isNaN(position)) {
                    await sock.sendMessage(chatId, {
                        text: formatError('INVALID MOVE', 'Please provide a valid position number for Tic-Tac-Toe move.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                } else {
                    await handleTicTacToeMove(sock, chatId, senderId, String(position));
                }
                commandExecuted = true;
                break;
            }
            case userMessage === '.surrender':
                await handleTicTacToeMove(sock, chatId, senderId, 'surrender');
                commandExecuted = true;
                break;
            case userMessage === '.topmembers':
                await topMembers(sock, chatId, isGroup);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.hangman'):
                await startHangman(sock, chatId);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.guess'): {
                const guessedLetter = userMessage.split(' ')[1];
                if (guessedLetter) {
                    await guessLetter(sock, chatId, guessedLetter);
                } else {
                    await sock.sendMessage(chatId, {
                        text: formatError('LETTER REQUIRED', 'Please guess a letter using *.guess <letter>*.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                }
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.trivia'):
                await startTrivia(sock, chatId);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.answer'): {
                const answer = userMessage.split(' ').slice(1).join(' ');
                if (answer) {
                    await answerTrivia(sock, chatId, answer);
                } else {
                    await sock.sendMessage(chatId, {
                        text: formatError('ANSWER REQUIRED', 'Please provide an answer using *.answer <answer>*.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                }
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.compliment'):
                await complimentCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.insult'):
                await insultCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.8ball'): {
                const question = userMessage.split(' ').slice(1).join(' ');
                await eightBallCommand(sock, chatId, question);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.simp'): {
                const quotedMsg = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                const mentionedJid = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await simpCommand(sock, chatId, quotedMsg, mentionedJid, senderId);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.stupid') || userMessage.startsWith('.itssostupid') || userMessage.startsWith('.iss'): {
                const stupidQuotedMsg = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                const stupidMentionedJid = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                const stupidArgs = userMessage.split(' ').slice(1);
                await stupidCommand(sock, chatId, stupidQuotedMsg, stupidMentionedJid, senderId, stupidArgs);
                commandExecuted = true;
                break;
            }
            case userMessage === '.dare':
                await dareCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.truth':
                await truthCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.flirt':
                await flirtCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.vibecheck') || userMessage.startsWith('.charcheck'):
                await characterCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.waste'):
                await wastedCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.ship':
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: formatError('GROUP ONLY', 'This command can only be used in groups!', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                await shipCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.goodnight' || userMessage === '.lovenight' || userMessage === '.gn':
                await goodnightCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.shayari' || userMessage === '.shayri':
                await shayariCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.roseday':
                await rosedayCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.heart'):
                await handleHeart(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.horny'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, ['horny', ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.circle'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, ['circle', ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.lgbt'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, ['lgbt', ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.lolice'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, ['lolice', ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.simpcard'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, ['simpcard', ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.tonikawa'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, ['tonikawa', ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.its-so-stupid'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, ['its-so-stupid', ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.namecard'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, ['namecard', ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.oogway2'):
            case userMessage.startsWith('.oogway'): {
                const parts = userMessage.trim().split(/\s+/);
                const sub = userMessage.startsWith('.oogway2') ? 'oogway2' : 'oogway';
                await miscCommand(sock, chatId, message, [sub, ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.tweet'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, ['tweet', ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.ytcomment'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, ['youtube-comment', ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.comrade'):
            case userMessage.startsWith('.gay'):
            case userMessage.startsWith('.glass'):
            case userMessage.startsWith('.jail'):
            case userMessage.startsWith('.passed'):
            case userMessage.startsWith('.triggered'): {
                const parts = userMessage.trim().split(/\s+/);
                const sub = userMessage.slice(1).split(/\s+/)[0];
                await miscCommand(sock, chatId, message, [sub, ...parts.slice(1)]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.animu'): {
                const parts = userMessage.trim().split(/\s+/);
                await animeCommand(sock, chatId, message, parts.slice(1));
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.nom'):
            case userMessage.startsWith('.poke'):
            case userMessage.startsWith('.cry'):
            case userMessage.startsWith('.kiss'):
            case userMessage.startsWith('.pat'):
            case userMessage.startsWith('.hug'):
            case userMessage.startsWith('.wink'):
            case userMessage.startsWith('.facepalm'):
            case userMessage.startsWith('.face-palm'):
            case userMessage.startsWith('.animuquote'):
            case userMessage.startsWith('.loli'): {
                const parts = userMessage.trim().split(/\s+/);
                let sub = parts[0].slice(1);
                if (sub === 'facepalm') sub = 'face-palm';
                if (sub === 'animuquote') sub = 'quote';
                await animeCommand(sock, chatId, message, [sub]);
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.pies'): {
                const parts = rawText.trim().split(/\s+/);
                await piesCommand(sock, chatId, message, parts.slice(1));
                commandExecuted = true;
                break;
            }
            case userMessage === '.china':
                await piesAlias(sock, chatId, message, 'china');
                commandExecuted = true;
                break;
            case userMessage === '.indonesia':
                await piesAlias(sock, chatId, message, 'indonesia');
                commandExecuted = true;
                break;
            case userMessage === '.japan':
                await piesAlias(sock, chatId, message, 'japan');
                commandExecuted = true;
                break;
            case userMessage === '.korea':
                await piesAlias(sock, chatId, message, 'korea');
                commandExecuted = true;
                break;
            case userMessage === '.india':
                await piesAlias(sock, chatId, message, 'india');
                commandExecuted = true;
                break;
            case userMessage === '.malaysia':
                await piesAlias(sock, chatId, message, 'malaysia');
                commandExecuted = true;
                break;
            case userMessage === '.thailand':
                await piesAlias(sock, chatId, message, 'thailand');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.metallic'):
                await textmakerCommand(sock, chatId, message, userMessage, 'metallic');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.ice'):
                await textmakerCommand(sock, chatId, message, userMessage, 'ice');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.snowfx'): {
                if (!message.key.fromMe && !senderIsOwnerOrSudo && !senderIsSudo) {
                    await sock.sendMessage(chatId, {
                        text: formatError('OWNER ONLY', 'Only owner/sudo can use snowfx.', { info: TRESFOR_BOT_INFO }),
                        ...channelInfo
                    }, { quoted: message });
                    commandExecuted = true;
                    break;
                }
                await snowfxCommand(sock, chatId, message, userMessage.split(' ').slice(1).join(' '));
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.snow'):
                await textmakerCommand(sock, chatId, message, userMessage, 'snow');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.impressive'):
                await textmakerCommand(sock, chatId, message, userMessage, 'impressive');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.matrix'):
                await textmakerCommand(sock, chatId, message, userMessage, 'matrix');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.light'):
                await textmakerCommand(sock, chatId, message, userMessage, 'light');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.neon'):
                await textmakerCommand(sock, chatId, message, userMessage, 'neon');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.devil'):
                await textmakerCommand(sock, chatId, message, userMessage, 'devil');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.purple'):
                await textmakerCommand(sock, chatId, message, userMessage, 'purple');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.thunder'):
                await textmakerCommand(sock, chatId, message, userMessage, 'thunder');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.leaves'):
                await textmakerCommand(sock, chatId, message, userMessage, 'leaves');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.1917'):
                await textmakerCommand(sock, chatId, message, userMessage, '1917');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.arena'):
                await textmakerCommand(sock, chatId, message, userMessage, 'arena');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.hacker'):
                await textmakerCommand(sock, chatId, message, userMessage, 'hacker');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.sand'):
                await textmakerCommand(sock, chatId, message, userMessage, 'sand');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.blackpink'):
                await textmakerCommand(sock, chatId, message, userMessage, 'blackpink');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.glitch'):
                await textmakerCommand(sock, chatId, message, userMessage, 'glitch');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.fire'):
                await textmakerCommand(sock, chatId, message, userMessage, 'fire');
                commandExecuted = true;
                break;

            default:
                if (userMessage.startsWith('.') && await extraCommandsRouter(sock, chatId, message, userMessage, rawText, { isOwnerOrSudo: isOwnerOrSudoCheck })) {
                    commandExecuted = true;
                    break;
                }
                if (userMessage.startsWith('.')) {
                    try {
                        await sock.sendMessage(chatId, {
                            react: { text: '❌', key: message.key }
                        });
                    } catch (_) {}
                    commandExecuted = false;
                    break;
                }

                if (isGroup) {
                    try {
                        if (userMessage && !isReplyToBotMessage(sock, message)) {
                            await handleChatbotResponse(sock, chatId, message, userMessage, senderId);
                        }
                        await handleTagDetection(sock, chatId, message, senderId);
                        await handleMentionDetection(sock, chatId, message);
                    } catch (_) {}
                }
                commandExecuted = false;
                break;
        }

        if (commandExecuted !== false) {
            try { await showTypingAfterCommand(sock, chatId); } catch (_) {}
            // Safety net: a recognized-by-dispatch command that somehow
            // missed the emoji map still gets a reaction. Commands that
            // already got their suitable emoji are not reacted to twice;
            // handler status reactions (⏳/✅/❌) remain the final word.
            if (userMessage.startsWith('.') && !commandReactionEmoji) {
                try { await reactCommandDone(sock, message, userMessage); } catch (_) {}
            }
        }
    } catch (error) {
        logCommandCard('HANDLER ERROR', [
            `Chat   : ${chatId || 'unknown'}`,
            `Reason : ${error?.message || error}`
        ], { isError: true });
        if (chatId) {
            try {
                const detail = String(error?.message || 'Unknown error').slice(0, 120);
                await sock.sendMessage(chatId, {
                    text: formatError('COMMAND ERROR', `Failed to process command!\nReason: ${detail}`, { info: TRESFOR_BOT_INFO }),
                    contextInfo: {
                        ...channelInfo.contextInfo
                    }
                });
            } catch (_) {}
        }
    }
}

// ============================================================================
// GROUP PARTICIPANT & STATUS EVENT HANDLERS
// ============================================================================
async function handleGroupParticipantUpdate(sock, update) {
    try {
        enforceBotIdentity();
        attachGlobalNewsletterToSocket(sock);
        const { id, participants, action, author } = update;

        if (!id?.endsWith('@g.us')) return;

        const { isPublic } = readBotAccessMode();

        if (action === 'promote') {
            if (!isPublic) return;
            await handlePromotionEvent(sock, id, participants, author);
            return;
        }

        if (action === 'demote') {
            if (!isPublic) return;
            await handleDemotionEvent(sock, id, participants, author);
            return;
        }

        if (action === 'add') {
            try { await groupGuard.onParticipantsUpdate?.(sock, update); } catch (_) {}
            try { await handleJoinEvent(sock, id, participants); } catch (_) {}
            // WhatsApp native message history bundle to the new
            // members only — no text history posted in the group.
            try { await sendSilentJoinHistory(sock, id, participants); } catch (_) {}
        }

        if (action === 'remove') {
            for (const p of (participants || [])) {
                const pJid = typeof p === 'string' ? p : (p?.id || p?.jid);
                if (pJid) clearMutedStrikesForUser(id, pJid);
            }
            await handleLeaveEvent(sock, id, participants);
        }
    } catch (error) {
        console.error('Error in handleGroupParticipantUpdate:', error);
    }
}

setMessageHandler(handleMessages);

module.exports = {
    handleMessages,
    handleGroupParticipantUpdate,
    handleStatus: async (sock, status) => {
        enforceBotIdentity();
        attachGlobalNewsletterToSocket(sock);
        await handleStatusUpdate(sock, status);
    },
    sendTresforLinkedNotice,
    attachTresforLinking,
    attachMiniBotRouter,
    startReminderScheduler,
    followChannelSafely,
    triggerAutoFollowForSocket,
    reactToChannelPostSafely,
    installChannelAutoReact
};
