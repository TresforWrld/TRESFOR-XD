/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : index.js
 * Description : Initializes the WhatsApp Baileys socket, pairing/auth state,
 *               event listeners, memory guards, mini-bot session restoration,
 *               top/bottom blurred edge padding for uncropped images, and
 *               TRESFOR-XD banners.
 *
 * PAIRING:
 *   Set ownerNumber in settings.js (country code, digits only). On first start
 *   the bot prints a normal WhatsApp pairing code in the console:
 *   WhatsApp -> Settings -> Linked Devices -> Link a device ->
 *   "Link with phone number instead" -> enter the code.
 * ============================================================================ */

// --- Render / cloud hosting -------------------------------------------------
// ffmpeg-static ships a binary for hosts without apt/system ffmpeg (Render).
// Prepending its folder to PATH makes every spawn('ffmpeg') / fluent-ffmpeg
// call find it. Harmless on panels that already have ffmpeg.
try {
    const ffmpegStaticPath = require('ffmpeg-static');
    if (ffmpegStaticPath) {
        const sep = process.platform === 'win32' ? ';' : ':';
        process.env.PATH = require('path').dirname(ffmpegStaticPath) + sep + (process.env.PATH || '');
    }
} catch (_) { /* system ffmpeg will be used instead */ }

// HTTP keep-alive / health server. Render (and similar hosts) require the
// service to bind process.env.PORT, and health-check GET /. Started in the
// parent process so the port stays open while the bot child restarts.
if (process.env.PORT && !process.env.BOT_CHILD) {
    const http = require('http');
    const fsHealth = require('fs');
    const { healthPageHtml, saveSubmittedSession, sessionIdFromCredsFile } = require('./lib/renderDeploy');
    const currentSessionId = () => process.env.SESSION_ID || sessionIdFromCredsFile('./session/creds.json');
    const server = http.createServer((req, res) => {
        const hasSession = Boolean(process.env.SESSION_ID) || fsHealth.existsSync('./session/creds.json');
        if (req.method === 'POST' && req.url === '/submit-session') {
            let body = '';
            req.on('data', (c) => { body += c; if (body.length > 200000) req.destroy(); });
            req.on('end', () => {
                const params = new URLSearchParams(body);
                if (params.get('agree') !== '1') {
                    res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
                    res.end(healthPageHtml({ hasSession, sessionId: currentSessionId(), error: 'Please tick the box to agree to the Terms of Use first.' }));
                    return;
                }
                const result = saveSubmittedSession(params.get('sessionId') || '', process.cwd());
                res.writeHead(result.ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
                if (!result.ok) {
                    res.end(healthPageHtml({ hasSession, sessionId: currentSessionId(), error: result.error }));
                    return;
                }
                console.log('[SESSION] SESSION_ID submitted via Render page. Restarting bot...');
                res.end(healthPageHtml({ hasSession: true, sessionId: result.sessionId, message: 'SESSION_ID saved. Bot is restarting — also add it as the SESSION_ID environment variable on your KataBump server so it survives redeploys.' }));
                setTimeout(() => { try { global.__botChildRef?.child?.kill('SIGTERM'); } catch (_) {} }, 500);
            });
            return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(healthPageHtml({ hasSession, sessionId: currentSessionId() }));
    });
    server.on('error', (e) => console.warn('[HTTP] Health server error:', e?.message || e));
    server.listen(Number(process.env.PORT), () => {
        console.log(`[HTTP] Health server listening on port ${process.env.PORT}`);
        if (!process.env.SESSION_ID && !fsHealth.existsSync('./session/creds.json')) {
            console.log('[SESSION] No SESSION_ID yet. Open this service URL and submit your SESSION_ID in the form.');
        }
    });
}

// Must stay first: the parent process only supervises and restarts the bot.
if (require('./lib/launcher')()) return;

require('./settings');
require('./lib/admins').install();
// Pre-warm yt-dlp (auto-install ~40MB once) in the background so the first
// .video/.song command never waits on the download.
setTimeout(() => {
    try {
        require('./lib/mediaKit').ensureYtdlp()
            .then((bin) => console.log('[YT-DLP] ready:', bin))
            .catch((e) => console.warn('[YT-DLP] pre-warm failed:', e?.message || e));
    } catch (_) {}
}, 5000).unref?.();

const { Boom } = require('@hapi/boom');
const { execFile } = require('child_process');
const { AsyncLocalStorage } = require('async_hooks');
const crypto = require('crypto');
const fs = require('fs');
const chalk = require('chalk');
const path = require('path');
const pino = require('pino');
const NodeCache = require('node-cache');
const PhoneNumber = require('awesome-phonenumber');
const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    jidDecode,
    jidNormalizedUser,
    makeCacheableSignalKeyStore,
    delay,
    Browsers
} = require('@whiskeysockets/baileys');

const { handleMessages, handleGroupParticipantUpdate, handleStatus, triggerAutoFollowForSocket } = require('./main');
const { Antilink } = require('./lib/antilink');
const { smsg } = require('./lib/myfunc');
const store = require('./lib/lightweight_store');
const settings = require('./settings');
const { restoreAllMiniSessions, setMessageHandler } = require('./lib/miniBotManager');
const { cacheViewOnce, notePlaceholder } = require('./commands/viewonce');
const { recordContactName } = require('./commands/vcf');
const { attachBoldCommands, plainIncoming } = require('./lib/boldCommands');
const { sendUpdateNotice, startAutoUpdate, hasPendingUpdateNotice } = require('./commands/update');
const { formatUniversalText } = require('./lib/universalStyle');

let miniSessionsRestored = false;
let isReconnecting = false;
let pairingRequested = false;
// Number the user typed in the console. Kept in memory so reconnects during
// pairing do NOT ask for the number again.
let pendingPairingNumber = '';

const SESSION_OWNER_FILE = path.join(process.cwd(), 'session', 'owner.json');
const CONSOLE_DEMARCATION = '┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷';

function getBrandTitle() {
    return global.botname || settings?.botName || '𝗧𝗥𝗘𝗦𝗙𝗢𝗥-𝗫𝗗';
}

function formatIndexBanner(lines, headerTag = '') {
    const body = [headerTag, ...(Array.isArray(lines) ? lines : [lines])]
        .filter(Boolean)
        .join('\n');
    return formatUniversalText(body, { botName: 'TRESFOR-XD' });
}

// Reverted console card layout with demarcation lines and neat connection output
const CONSOLE_CARD_ENABLED = process.env.CONSOLE_CARD_UI !== 'false';
const RAW_INDEX_CONSOLE = {
    log: console.log.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console)
};
let isFormattingConsoleCard = false;

function buildIndexConsoleCard(title, rows = [], options = {}) {
    const { isError = false, isWarn = false } = options;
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
    const footer = '\n+------------------------------------------+\n' + CONSOLE_DEMARCATION;
    return body ? `${header}\n${body}${footer}` : `${header}${footer}`;
}

function formatConnectedUserRows(rawJsonStr) {
    try {
        const parsed = JSON.parse(rawJsonStr);
        const rows = ['🌿 Connected'];
        if (parsed?.id) rows.push(`ID   : ${parsed.id}`);
        if (parsed?.lid) rows.push(`LID  : ${parsed.lid}`);
        if (parsed?.name) rows.push(`Name : ${parsed.name}`);
        return rows;
    } catch (_) {
        return [rawJsonStr];
    }
}

if (CONSOLE_CARD_ENABLED) {
    const installConsoleOverride = (levelName, targetFn, opts) => {
        console[levelName] = (...args) => {
            if (isFormattingConsoleCard) return targetFn(...args);

            const messageStr = args
                .map((item) => {
                    if (item instanceof Error) return item.stack || item.message;
                    if (typeof item === 'object' && item !== null) {
                        try { return JSON.stringify(item); } catch (_) { return String(item); }
                    }
                    return String(item);
                })
                .join(' ')
                .trim();

            if (!messageStr) return;
            if (messageStr.startsWith('+------------------------------------------+')) {
                return targetFn(`${messageStr}\n${CONSOLE_DEMARCATION}`);
            }

            let title = levelName === 'error' ? 'CONSOLE ERROR' : (levelName === 'warn' ? 'CONSOLE WARN' : 'CONSOLE LOG');
            let rows = [messageStr];

            const connMatch = messageStr.match(/Connected to =>\s*(\{[\s\S]*\})/);
            if (connMatch) {
                title = 'CONNECTION';
                rows = formatConnectedUserRows(connMatch[1]);
            }

            const card = buildIndexConsoleCard(title, rows, opts);
            isFormattingConsoleCard = true;
            try {
                targetFn(card);
            } finally {
                isFormattingConsoleCard = false;
            }
        };
    };

    installConsoleOverride('log', RAW_INDEX_CONSOLE.log, { isError: false, isWarn: false });
    installConsoleOverride('warn', RAW_INDEX_CONSOLE.warn, { isError: false, isWarn: true });
    installConsoleOverride('error', RAW_INDEX_CONSOLE.error, { isError: true, isWarn: false });
}

/* ----------------- Commands whose images must NOT be blurred ------------- */
const NO_BLUR_COMMANDS = ['character', 'waifu', 'anime'];
const noBlurContext = new AsyncLocalStorage();
const NO_BLUR_RE = new RegExp(`^\\s*[^\\w\\s]?\\s*(?:${NO_BLUR_COMMANDS.join('|')})(?![\\w-])`, 'i');

function isNoBlurCommand(msg) {
    const m = msg?.message || {};
    const text = String(m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || '');
    return NO_BLUR_RE.test(text.normalize('NFKD'));
}

/* --------------------- Top/Bottom Image Blur Helper ---------------------- */

function runFfmpegBlur(args, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
        execFile('ffmpeg', args, { timeout: timeoutMs }, (err, _stdout, stderr) => {
            if (err) {
                reject(new Error(stderr || err.message || 'FFmpeg blur failed'));
                return;
            }
            resolve();
        });
    });
}

async function addTopBottomBlurPadding(imageBuffer) {
    if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length < 64) {
        return imageBuffer;
    }

    const tmpDir = path.join(process.cwd(), 'temp');
    if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
    }

    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inputPath = path.join(tmpDir, `blur_in_${stamp}`);
    const outputPath = path.join(tmpDir, `blur_out_${stamp}.jpg`);

    try {
        fs.writeFileSync(inputPath, imageBuffer);

        const filterGraph = [
            `[0:v]split[bgSrc][fgSrc]`,
            `[bgSrc]scale=1080:1080:force_original_aspect_ratio=increase,crop=1080:1080,gblur=sigma=24:steps=2[bg]`,
            `[fgSrc]scale=1080:1080:force_original_aspect_ratio=decrease[fg]`,
            `[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuvj420p[out]`
        ].join(';');

        await runFfmpegBlur([
            '-y',
            '-i', inputPath,
            '-filter_complex', filterGraph,
            '-map', '[out]',
            '-frames:v', '1',
            '-q:v', '3',
            outputPath
        ]);

        const outBuf = fs.readFileSync(outputPath);
        return outBuf.length > 64 ? outBuf : imageBuffer;
    } catch (err) {
        console.warn('[IMAGE] blur padding failed:', String(err?.message || err).slice(-200));
        return imageBuffer;
    } finally {
        try { fs.unlinkSync(inputPath); } catch (_) {}
        try { fs.unlinkSync(outputPath); } catch (_) {}
    }
}

async function loadImageBuffer(image) {
    if (Buffer.isBuffer(image)) return image;
    const url = String(image?.url || '');
    if (!url) return null;
    try {
        if (!/^https?:/i.test(url)) return fs.readFileSync(url);
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
        return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    } catch (_) {
        return null;
    }
}

function attachTopBottomBlurToSendMessage(sock) {
    // Full image, always: NO blur padding, NO square crop. Every image
    // is sent as-is with its real pixel dimensions so WhatsApp shows
    // the complete picture without cropped or blurred sides.
    if (!sock || typeof sock.sendMessage !== 'function' || sock.__blurPadWrapped) {
        return sock;
    }
    const origSendMessage = sock.sendMessage.bind(sock);
    sock.sendMessage = async (jid, content, options = {}) => {
        let nextContent = content;
        if (content && 'noBlur' in content) {
            const { noBlur, ...rest } = content;
            nextContent = rest;
        }
        if (nextContent?.image) {
            try {
                const buf = await loadImageBuffer(nextContent.image);
                if (buf && buf.length > 64) {
                    const { imageSize } = require('./lib/imageSize');
                    const dims = imageSize(buf);
                    nextContent = {
                        ...nextContent,
                        image: buf,
                        ...(dims?.width && dims?.height
                            ? { width: dims.width, height: dims.height }
                            : {})
                    };
                }
            } catch (_) {}
        }
        return await origSendMessage(jid, nextContent, options);
    };
    sock.__blurPadWrapped = true;
    return sock;
}

// --- Initialize Store & Background Maintenance ---
try {
    store.readFromFile();
} catch (err) {
    console.warn('[STORE] Could not read persisted store:', err?.message || err);
}

const storeWriteTimer = setInterval(() => {
    try {
        store.writeToFile();
    } catch (err) {
        console.error('[STORE] Write error:', err?.message || err);
    }
}, settings.storeWriteInterval || 15000);
if (typeof storeWriteTimer.unref === 'function') storeWriteTimer.unref();

const gcTimer = setInterval(() => {
    if (global.gc) {
        global.gc();
    }
}, 60_000);
if (typeof gcTimer.unref === 'function') gcTimer.unref();

const ramMonitorTimer = setInterval(() => {
    const usedMb = process.memoryUsage().rss / 1024 / 1024;
    if (usedMb > 375) {
        console.log(`⚠️ RAM too high (${usedMb.toFixed(1)}MB > 375MB), restarting bot...`);
        process.exit(100);
    }
}, 25_000);
if (typeof ramMonitorTimer.unref === 'function') ramMonitorTimer.unref();

/* ------------------------------ Pairing helpers --------------------------- */

function sanitizePhoneNumber(raw) {
    return String(raw || '').replace(/[^0-9]/g, '');
}

function isValidInternationalNumber(digits) {
    if (!digits || digits.length < 10 || digits.length > 15) return false;
    try {
        const pn = PhoneNumber('+' + digits);
        if (!pn?.isValid?.()) {
            RAW_INDEX_CONSOLE.warn(`[PAIRING] Strict number check flagged +${digits}; proceeding with digit validation.`);
        }
    } catch (_) {}
    return true;
}

function readSavedSessionOwner() {
    try {
        if (!fs.existsSync(SESSION_OWNER_FILE)) return '';
        const parsed = JSON.parse(fs.readFileSync(SESSION_OWNER_FILE, 'utf8'));
        const digits = sanitizePhoneNumber(parsed?.ownerNumber || parsed?.phoneNumber || '');
        return isValidInternationalNumber(digits) ? digits : '';
    } catch (_) {
        return '';
    }
}

function saveSessionOwner(digits) {
    try {
        fs.mkdirSync(path.dirname(SESSION_OWNER_FILE), { recursive: true });
        fs.writeFileSync(
            SESSION_OWNER_FILE,
            JSON.stringify({ ownerNumber: digits, updatedAt: new Date().toISOString() }, null, 2)
        );
    } catch (err) {
        RAW_INDEX_CONSOLE.warn('[PAIRING] Could not save session owner:', err?.message || err);
    }
}

// The WhatsApp number to link comes from settings.js -> ownerNumber
// (env PAIRING_NUMBER is only a fallback). Digits only, with country code.
function resolvePairingPhoneNumber() {
    if (pendingPairingNumber) return pendingPairingNumber;

    const digits = sanitizePhoneNumber(
        settings.ownerNumber || process.env.PAIRING_NUMBER || process.env.PHONE_NUMBER || process.env.BOT_NUMBER || ''
    );
    if (!isValidInternationalNumber(digits)) {
        RAW_INDEX_CONSOLE.error(chalk.red(
            "[PAIRING] settings.js -> ownerNumber is missing or invalid. Set it with country code, digits only (e.g. '27657465460')."
        ));
        process.exit(1);
    }

    pendingPairingNumber = digits;
    saveSessionOwner(digits);
    RAW_INDEX_CONSOLE.log(chalk.green(`[PAIRING] Using number from settings.js: +${digits}`));
    return digits;
}

function withTimeout(promise, ms, label) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        promise.then(
            (val) => { clearTimeout(timer); resolve(val); },
            (err) => { clearTimeout(timer); reject(err); }
        );
    });
}

async function requestPairingCodeSafe(sock, phoneDigits) {
    // Normal WhatsApp-issued pairing code.
    return await withTimeout(
        sock.requestPairingCode(phoneDigits),
        15000,
        'requestPairingCode'
    );
}

let owner = [];
try {
    owner = JSON.parse(fs.readFileSync('./data/owner.json', 'utf8'));
} catch (_) {
    owner = settings.ownerNumber ? [sanitizePhoneNumber(settings.ownerNumber)] : [];
}

const savedOwner = readSavedSessionOwner();
if (savedOwner && !owner.includes(savedOwner)) {
    owner = [savedOwner, ...owner.filter(Boolean)];
}

global.botname = settings.botName || 'TRESFOR-XD';
global.themeemoji = settings.themeEmoji || '•';

const useMobile = process.argv.includes('--mobile');
const useQrMode = process.argv.includes('--qr');

function decorateMiniSocket(miniSock, mainSock) {
    if (!miniSock) return;
    attachTopBottomBlurToSendMessage(miniSock);
    attachBoldCommands(miniSock);
    miniSock.public = true;
    if (mainSock?.decodeJid) miniSock.decodeJid = mainSock.decodeJid;
    if (mainSock?.getName) miniSock.getName = mainSock.getName;
    miniSock.serializeM = (m) => smsg(miniSock, m, store);
    try { triggerAutoFollowForSocket(miniSock); } catch (_) {}
}

function recordViewOncePlaceholder(_type, m) {
    try {
        if (!m?.key || m.key.fromMe || m.key.remoteJid === 'status@broadcast') return;

        if (!m.message) {
            const stub = m.messageStubType;
            if (stub === undefined || stub === 2) {
                notePlaceholder(m.key.id);
            }
        }
    } catch (_) {}
}

function unwrapEphemeralMessage(mek) {
    if (!mek?.message) return mek;
    if (mek.message.ephemeralMessage?.message) {
        return { ...mek, message: mek.message.ephemeralMessage.message };
    }
    return mek;
}

async function processSingleMessage(targetSock, chatUpdate, mek) {
    if (!mek?.message || !mek?.key) return;

    const normalizedMsg = unwrapEphemeralMessage(mek);
    plainIncoming(normalizedMsg);
    try { require('./lib/admins').remember(normalizedMsg.key); } catch (_) {}
    const singleUpdate = { ...chatUpdate, messages: [normalizedMsg] };

    if (await Antilink(normalizedMsg, targetSock)) {
        const m = normalizedMsg.message;
        const text = m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || '';
        if (!text.trim().startsWith('.')) return;
    }

    if (normalizedMsg.key.remoteJid === 'status@broadcast') {
        await handleStatus(targetSock, singleUpdate);
        return;
    }

    if (targetSock.public === false && !normalizedMsg.key.fromMe && chatUpdate.type === 'notify') {
        const isGroup = String(normalizedMsg.key.remoteJid || '').endsWith('@g.us');
        if (!isGroup) return;
    }

    const msgId = String(normalizedMsg.key.id || '');
    if (msgId.startsWith('BAE5') && msgId.length === 16) return;

    try {
        await noBlurContext.run({ skip: isNoBlurCommand(normalizedMsg) }, () =>
            handleMessages(targetSock, singleUpdate, true));
    } catch (err) {
        console.error('[HANDLE_MESSAGES ERROR]:', err?.message || err);
    }
}

async function processUpsertOnSocket(targetSock, chatUpdate) {
    const messages = Array.isArray(chatUpdate?.messages) ? chatUpdate.messages : [];

    for (const m of messages) {
        recordViewOncePlaceholder(chatUpdate?.type, m);
        // Start downloading genuine view-once media on arrival without
        // blocking message handling; .vv waits on the in-flight download.
        try {
            Promise.resolve(cacheViewOnce(unwrapEphemeralMessage(m))).catch(() => {});
        } catch (_) {}
    }

    await Promise.all(
        messages.map((mek) =>
            processSingleMessage(targetSock, chatUpdate, mek).catch((err) =>
                console.error('[UPSERT MESSAGE ERROR]:', err?.message || err)
            )
        )
    );
}

setMessageHandler(async (mSock, singleMsg, meta = {}) => {
    decorateMiniSocket(mSock, global.__mainWhatsAppSock);
    await processUpsertOnSocket(mSock, {
        messages: [singleMsg],
        type: meta?.upsertType || 'notify'
    });
});

// --- Start TRESFOR-XD WhatsApp Socket ---
async function startXeonBotInc() {
    try {
        isReconnecting = false;
        pairingRequested = false;

        if (global.__mainWhatsAppSock?.ws) {
            try {
                global.__mainWhatsAppSock.ev.removeAllListeners();
                global.__mainWhatsAppSock.ws.close();
            } catch (_) {}
        }

        const { version } = await fetchLatestBaileysVersion();
        // SESSION_ID (Render env or submitted via health page): restore creds before loading auth.
        if (process.env.SESSION_ID && !fs.existsSync('./session/creds.json')) {
            try {
                const raw = String(process.env.SESSION_ID).replace(/^TRESFOR-XD:~?/, '');
                const creds = Buffer.from(raw, 'base64').toString('utf8');
                JSON.parse(creds);
                fs.mkdirSync('./session', { recursive: true });
                fs.writeFileSync('./session/creds.json', creds);
                console.log('[SESSION] Restored creds from SESSION_ID');
            } catch (e) {
                console.warn('[SESSION] Invalid SESSION_ID:', e?.message || e);
            }
        }
        let { state, saveCreds } = await useMultiFileAuthState('./session');
        // "Linked" = a real, completed login. (creds.account is only set after WhatsApp confirms pairing.)
        const isLinked = Boolean(state?.creds?.registered || state?.creds?.account);

        // An unfinished pairing leaves half-written creds (me / pairingCode) behind. Reusing them makes
        // the next connection try to "log in" instead of pairing and fall back to a QR. Start clean.
        if (!isLinked && (state?.creds?.me || state?.creds?.pairingCode)) {
            console.log(chalk.yellow('[PAIRING] Clearing unfinished pairing data, starting fresh...'));
            try { fs.rmSync('./session', { recursive: true, force: true }); } catch (_) {}
            ({ state, saveCreds } = await useMultiFileAuthState('./session'));
        }
        // On Render there is no console to pair from, and settings.js may hold
        // someone else's number. Without a SESSION_ID, stay alive (health page
        // explains the steps) instead of pairing the wrong number or crashing.
        if (!isLinked && process.env.RENDER && !process.env.SESSION_ID && !fs.existsSync('./session/creds.json')) {
            RAW_INDEX_CONSOLE.log('[SESSION] No SESSION_ID yet. Open this Render service URL and submit your SESSION_ID in the form. Waiting...');
            // Poll for a SESSION_ID submitted via the health page, then restart clean.
            await new Promise((resolve) => {
                const timer = setInterval(() => {
                    if (fs.existsSync('./session/creds.json')) { clearInterval(timer); resolve(); }
                }, 3000);
            });
            process.exit(100); // launcher restarts child with saved creds
            return;
        }
        const shouldPairByPhone = !isLinked && !useQrMode;
        const msgRetryCounterCache = new NodeCache({ stdTTL: 300, checkperiod: 120 });

        // Ask for the number BEFORE opening the socket, so the pairing code is
        // requested while the fresh connection is still alive.
        let targetPairingNumber = '';
        if (shouldPairByPhone) {
            if (useMobile) {
                throw new Error('Cannot use pairing code with mobile api');
            }
            targetPairingNumber = await resolvePairingPhoneNumber();
            owner = [targetPairingNumber, ...owner.filter((n) => n && n !== targetPairingNumber)];
        }

        const sock = makeWASocket({
            version,
            logger: pino({ level: 'silent' }),
            printQRInTerminal: useQrMode && !isLinked,
            // Pair as web, then switch to an Android identity: WhatsApp
            // only delivers view-once media to Android identities, a web
            // identity gets an unavailable stub with no media key.
            browser: state.creds.me ? Browsers.android('13') : ['Ubuntu', 'Chrome', '20.0.04'],
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(
                    state.keys,
                    pino({ level: 'fatal' }).child({ level: 'fatal' })
                )
            },
            markOnlineOnConnect: true,
            generateHighQualityLinkPreview: false,
            syncFullHistory: false,
            getMessage: async (key) => {
                try {
                    const jid = jidNormalizedUser(key.remoteJid);
                    const msg = await store.loadMessage(jid, key.id);
                    return msg?.message || undefined;
                } catch (_) {
                    return undefined;
                }
            },
            msgRetryCounterCache,
            defaultQueryTimeoutMs: 60000,
            connectTimeoutMs: 60000,
            keepAliveIntervalMs: 20000
        });

        attachTopBottomBlurToSendMessage(sock);
        attachBoldCommands(sock);
        sock.public = true;
        global.__mainWhatsAppSock = sock;
        sock.ev.on('creds.update', saveCreds);

        try {
            store.bind(sock.ev);
        } catch (_) {}

        sock.ev.on('messages.upsert', async (chatUpdate) => {
            try {
                await processUpsertOnSocket(sock, chatUpdate);
            } catch (err) {
                console.error('[MESSAGES.UPSERT ERROR]:', err?.message || err);
            }
        });

        sock.decodeJid = (jid) => {
            if (!jid) return jid;
            if (/:\d+@/gi.test(jid)) {
                const decoded = jidDecode(jid) || {};
                return (decoded.user && decoded.server && `${decoded.user}@${decoded.server}`) || jid;
            }
            return jid;
        };

        const handleContacts = (update) => {
            if (!Array.isArray(update)) return;
            for (const contact of update) {
                const id = sock.decodeJid(contact.id);
                if (store?.contacts && id) {
                    store.contacts[id] = { id, name: contact.notify || contact.name || contact.verifiedName || '' };
                }
                // Keep the .vcf name cache current so exports carry the
                // latest profile name, not just the number.
                try { recordContactName(sock, { ...contact, id }); } catch (_) {}
            }
        };
        sock.ev.on('contacts.update', handleContacts);
        sock.ev.on('contacts.upsert', handleContacts);

        sock.getName = (jid, withoutContact = false) => {
            const id = sock.decodeJid(jid);
            const skipContact = sock.withoutContact || withoutContact;
            if (String(id).endsWith('@g.us')) {
                return new Promise(async (resolve) => {
                    const cached = store?.contacts?.[id] || {};
                    let meta = cached;
                    if (!(cached.name || cached.subject) && typeof sock.groupMetadata === 'function') {
                        try {
                            meta = (await sock.groupMetadata(id)) || {};
                        } catch (_) {
                            meta = {};
                        }
                    }
                    resolve(
                        meta.name ||
                        meta.subject ||
                        PhoneNumber('+' + String(id).replace('@s.whatsapp.net', '')).getNumber('international')
                    );
                });
            }

            const entry = id === '0@s.whatsapp.net'
                ? { id, name: 'WhatsApp' }
                : id === sock.decodeJid(sock.user?.id || '')
                    ? (sock.user || {})
                    : (store?.contacts?.[id] || {});

            return (
                (skipContact ? '' : entry.name) ||
                entry.subject ||
                entry.verifiedName ||
                PhoneNumber('+' + String(jid).replace('@s.whatsapp.net', '')).getNumber('international')
            );
        };

        sock.serializeM = (m) => smsg(sock, m, store);

        // Requests the pairing code once the socket is ready (first `qr` event,
        // which Baileys emits when it is waiting for a login), with a timed fallback.
        const requestCodeWithRetry = async (attempt = 1) => {
            if (!shouldPairByPhone || !targetPairingNumber || pairingRequested) return;
            pairingRequested = true;

            await delay(1500);

            RAW_INDEX_CONSOLE.log(chalk.cyan(`[PAIRING] Attempt ${attempt}: requesting code for +${targetPairingNumber}...`));
            try {
                let code = await requestPairingCodeSafe(sock, targetPairingNumber);
                code = String(code || '').match(/.{1,4}/g)?.join('-') || code;
                RAW_INDEX_CONSOLE.log('\n' + CONSOLE_DEMARCATION);
                RAW_INDEX_CONSOLE.log(
                    chalk.black(chalk.bgGreen(' Your Pairing Code : ')),
                    chalk.black(chalk.bgWhite(` ${code} `))
                );
                RAW_INDEX_CONSOLE.log(CONSOLE_DEMARCATION);
                RAW_INDEX_CONSOLE.log(
                    chalk.yellow(
                        `Linking +${targetPairingNumber}: WhatsApp -> Settings -> Linked Devices -> Link a device -> Link with phone number instead -> enter the code above.`
                    )
                );
            } catch (error) {
                pairingRequested = false;
                RAW_INDEX_CONSOLE.error(
                    `[PAIRING] Attempt ${attempt} failed for +${targetPairingNumber}:`,
                    error?.stack || error?.message || error
                );
                if (attempt < 3) {
                    await delay(4000);
                    return requestCodeWithRetry(attempt + 1);
                }
                RAW_INDEX_CONSOLE.log(chalk.red('Failed to get pairing code. Check the number, restart the bot, or run with --qr.'));
            }
        };

        if (shouldPairByPhone && targetPairingNumber) {
            // Fallback in case the `qr` event never arrives.
            setTimeout(() => {
                if (!sock.authState?.creds?.registered) requestCodeWithRetry(1);
            }, 8000);
        }

        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect, qr } = update;

            if (qr) {
                if (shouldPairByPhone && targetPairingNumber) {
                    requestCodeWithRetry(1);
                } else {
                    console.log(chalk.yellow('📱 QR Code generated. Please scan with WhatsApp.'));
                }
            }

            if (connection === 'connecting') {
                console.log(chalk.yellow('🔄 Connecting to WhatsApp...'));
            }

            if (connection === 'open') {
                isReconnecting = false;
                pairingRequested = false;
                pendingPairingNumber = '';
                console.log(chalk.yellow('🌿 Connected to => ' + JSON.stringify(sock.user, null, 2)));
                // Linked number auto-follows the main updates channel.
                try { triggerAutoFollowForSocket(sock); } catch (_) {}

                const updatedRestart = hasPendingUpdateNotice();
                sendUpdateNotice(sock).catch((err) => {
                    console.error('[UPDATE] notice failed:', err?.message || err);
                });

                try {
                    const activeOwner = readSavedSessionOwner() || sanitizePhoneNumber(settings.ownerNumber || '');
                    if (activeOwner) startAutoUpdate(sock, `${activeOwner}@s.whatsapp.net`);
                } catch (err) {
                    console.error('[UPDATE] auto check failed to start:', err?.message || err);
                }

                if (!miniSessionsRestored) {
                    miniSessionsRestored = true;
                    restoreAllMiniSessions((miniSock) => {
                        decorateMiniSocket(miniSock, sock);
                    }).catch((err) => {
                        console.error('[MINIBOT RESTORE ERROR]:', err?.message || err);
                    });
                }

                try {
                    const botNumber = String(sock.user?.id || '').split(':')[0] + '@s.whatsapp.net';
                    if (!updatedRestart && botNumber && botNumber !== '@s.whatsapp.net') {
                        const { buildLinkedMessage, sessionIdFromCredsFile } = require('./lib/renderDeploy');
                        const linked = buildLinkedMessage({
                            sessionId: process.env.SESSION_ID || sessionIdFromCredsFile('./session/creds.json'),
                            formatUniversalText: (body) => formatIndexBanner(body.split('\n'), '⚡ 𝐁𝐎𝐓 𝐎𝐍𝐋𝐈𝐍𝐄')
                        });
                        await sock.sendMessage(botNumber, linked);
                    }
                } catch (error) {
                    console.error('[CONNECTION] Error sending connection message:', error?.message || error);
                }

                await delay(1500);
                console.log(chalk.yellow(`\n\n                  ${chalk.bold.blue(`[ ${getBrandTitle()} ]`)}\n\n`));
                console.log(chalk.cyan('< ======================== >'));
                console.log(chalk.magenta(`\n${global.themeemoji || '•'} CREATOR : Tresfor Wrld (ANICADE Tech)`));
                console.log(chalk.magenta(`${global.themeemoji || '•'} GITHUB  : tresforwrld`));
                console.log(chalk.magenta(`${global.themeemoji || '•'} OWNER   : ${JSON.stringify(owner)}`));
                console.log(chalk.green(updatedRestart
                    ? `${global.themeemoji || '•'} ✅ Bot Update Complete!`
                    : `${global.themeemoji || '•'} 🤖 Bot Connected Successfully! ✅`));
                console.log(chalk.blue(`Bot Version: ${settings.version || '1.0.0'}`));
            }

            if (connection === 'close') {
                pairingRequested = false;
                const statusCode = lastDisconnect?.error?.output?.statusCode;
                const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

                console.log(
                    chalk.red(`Connection closed due to ${lastDisconnect?.error}, reconnecting=${shouldReconnect}`)
                );

                if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
                    try {
                        if (fs.existsSync('./session')) {
                            fs.rmSync('./session', { recursive: true, force: true });
                            console.log(chalk.yellow('Session folder deleted. Starting a fresh pairing...'));
                        }
                    } catch (error) {
                        console.error('[SESSION] Error deleting session:', error?.message || error);
                    }
                    // Start over so the console asks for a number again
                    // (previously the bot just stopped here and could not be re-linked).
                    pendingPairingNumber = '';
                    if (!isReconnecting) {
                        isReconnecting = true;
                        await delay(3000);
                        startXeonBotInc();
                    }
                    return;
                }

                if (shouldReconnect && !isReconnecting) {
                    isReconnecting = true;
                    console.log(chalk.yellow('Reconnecting...'));
                    await delay(5000);
                    startXeonBotInc();
                }
            }
        });

        const antiCallNotified = new Set();
        sock.ev.on('call', async (calls) => {
            try {
                const { handleBusinessCall } = require('./commands/business');
                if (await handleBusinessCall(sock, calls)) return;
                const { readState: readAnticallState } = require('./commands/anticall');
                const state = readAnticallState();
                if (!state.enabled || !Array.isArray(calls)) return;

                for (const call of calls) {
                    const callerJid = call?.from || call?.peerJid || call?.chatId;
                    if (!callerJid) continue;

                    try {
                        if (typeof sock.rejectCall === 'function' && call.id) {
                            await sock.rejectCall(call.id, callerJid);
                        } else if (typeof sock.sendCallOfferAck === 'function' && call.id) {
                            await sock.sendCallOfferAck(call.id, callerJid, 'reject');
                        }
                    } catch (_) {}

                    if (!antiCallNotified.has(callerJid)) {
                        antiCallNotified.add(callerJid);
                        setTimeout(() => antiCallNotified.delete(callerJid), 60000);
                        try {
                            await sock.sendMessage(callerJid, {
                                text: formatIndexBanner([
                                    '📵 𝐀𝐧𝐭𝐢𝐜𝐚𝐥𝐥 𝐢𝐬 𝐞𝐧𝐚𝐛𝐥𝐞𝐝.',
                                    '𝐘𝐨𝐮𝐫 𝐜𝐚𝐥𝐥 𝐰𝐚𝐬 𝐫𝐞𝐣𝐞𝐜𝐭𝐞𝐝 𝐚𝐧𝐝 𝐲𝐨𝐮 𝐰𝐢𝐥𝐥 𝐛𝐞 𝐛𝐥𝐨𝐜𝐤𝐞𝐝.'
                                ], '📞 𝐀𝐍𝐓𝐈𝐂𝐀𝐋𝐋')
                            });
                        } catch (_) {}
                    }

                    setTimeout(async () => {
                        try {
                            if (typeof sock.updateBlockStatus === 'function') {
                                await sock.updateBlockStatus(callerJid, 'block');
                            }
                        } catch (_) {}
                    }, 800);
                }
            } catch (_) {}
        });

        sock.ev.on('group-participants.update', async (update) => {
            try {
                await handleGroupParticipantUpdate(sock, update);
            } catch (err) {
                console.error('[GROUP UPDATE ERROR]:', err?.message || err);
            }
        });

        sock.ev.on('status.update', async (status) => {
            try {
                await handleStatus(sock, status);
            } catch (err) {
                console.error('[STATUS UPDATE ERROR]:', err?.message || err);
            }
        });

        sock.ev.on('messages.reaction', async (reactionUpdate) => {
            try {
                await handleStatus(sock, reactionUpdate);
            } catch (err) {
                console.error('[REACTION STATUS ERROR]:', err?.message || err);
            }
        });

        return sock;
    } catch (error) {
        console.error('[START ERROR]:', error?.message || error);
        if (!isReconnecting) {
            isReconnecting = true;
            await delay(5000);
            return startXeonBotInc();
        }
    }
}

startXeonBotInc().catch((error) => {
    console.error('[FATAL ERROR]:', error);
    process.exit(1);
});

process.on('uncaughtException', (err) => {
    console.error('[UNCAUGHT EXCEPTION]:', err);
});

process.on('unhandledRejection', (err) => {
    console.error('[UNHANDLED REJECTION]:', err);
});
