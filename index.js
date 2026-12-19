/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : index.js
 * Description : Initializes the WhatsApp Baileys socket, pairing/auth state,
 *               event listeners, memory guards, mini-bot session restoration,
 *               top/bottom blurred edge padding for uncropped images, and
 *               TRESFOR-XD banners.
 *
 * PAIRING (Katabump / any panel):
 *   1. Start the bot and open the Console tab.
 *   2. Provide your WhatsApp number (country code, no +) by ANY of:
 *        - typing it in the console (optionally: 260769563483 ANICADE1)
 *        - a file named pairing_number.txt in the bot folder
 *        - the PAIRING_NUMBER env variable
 *   3. The pairing code is printed in the console.
 *   4. WhatsApp -> Settings -> Linked Devices -> Link a device ->
 *      "Link with phone number instead" -> enter the code.
 *   Optional: set PAIRING_NUMBER in the Startup/Env variables to skip the prompt.
 * ============================================================================ */

// Must stay first: the parent process only supervises and restarts the bot.
if (require('./lib/launcher')()) return;

require('./settings');
require('./lib/admins').install();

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
    delay
} = require('@whiskeysockets/baileys');

const { handleMessages, handleGroupParticipantUpdate, handleStatus } = require('./main');
const { Antilink } = require('./lib/antilink');
const { smsg } = require('./lib/myfunc');
const store = require('./lib/lightweight_store');
const settings = require('./settings');
const { restoreAllMiniSessions, setMessageHandler } = require('./lib/miniBotManager');
const { cacheViewOnce, notePlaceholder } = require('./commands/viewonce');
const { attachBoldCommands, plainIncoming } = require('./lib/boldCommands');
const { sendUpdateNotice, startAutoUpdate, hasPendingUpdateNotice } = require('./commands/update');

let miniSessionsRestored = false;
let isReconnecting = false;
let pairingRequested = false;
// Number the user typed in the console. Kept in memory so reconnects during
// pairing do NOT ask for the number again.
let pendingPairingNumber = '';

const SESSION_OWNER_FILE = path.join(process.cwd(), 'session', 'owner.json');
// Custom pairing codes (exactly 8 chars, A-Z / 0-9). Tried in order; if WhatsApp or
// the Baileys build rejects them, a normal WhatsApp-issued code is used instead.
// Override with PAIRING_CODE_CUSTOM="CODE1,CODE2" in the panel env variables.
const CUSTOM_PAIRING_CODES = String(process.env.PAIRING_CODE_CUSTOM || 'TRESFOR2,ANICADE1')
    .split(/[,\s]+/)
    .map((c) => c.toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .filter((c) => c.length === 8);
// Set when the user types "<number> <CODE>" to pick one specific code.
let chosenPairingCode = '';
// Optional file the user can create/edit in the panel File Manager instead of typing.
const PAIRING_FILE = path.join(process.cwd(), 'pairing_number.txt');
const CONSOLE_DEMARCATION = '┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷';

function getBrandTitle() {
    return global.botname || settings?.botName || '𝗧𝗥𝗘𝗦𝗙𝗢𝗥-𝗫𝗗';
}

function formatIndexBanner(lines, headerTag = '⚡ 𝗧𝗥𝗘𝗦𝗙𝗢𝗥-𝗫𝗗') {
    const brand = getBrandTitle();
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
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
    if (!sock || typeof sock.sendMessage !== 'function' || sock.__blurPadWrapped) {
        return sock;
    }

    const origSendMessage = sock.sendMessage.bind(sock);
    sock.sendMessage = async (jid, content, options = {}) => {
        let nextContent = content;
        const skipBlur = content?.noBlur === true || noBlurContext.getStore()?.skip === true;
        if (content && 'noBlur' in content) {
            const { noBlur, ...rest } = content;
            nextContent = rest;
        }
        const imageBuffer = !skipBlur && content?.image ? await loadImageBuffer(content.image) : null;
        if (imageBuffer) {
            nextContent = { ...nextContent, image: await addTopBottomBlurPadding(imageBuffer) };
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

// Accepts "260769563483" or "260769563483 ANICADE1" (number + optional 8-char custom code).
function parsePairingInput(raw) {
    const tokens = String(raw || '').split(/[\s,;]+/).filter(Boolean);
    let code = '';
    const rest = [];
    for (const t of tokens) {
        const up = t.toUpperCase();
        if (!code && /^[A-Z0-9]{8}$/.test(up) && /[A-Z]/.test(up)) code = up;
        else rest.push(t);
    }
    return { digits: sanitizePhoneNumber(rest.join('')), code };
}

function readPairingFile() {
    try {
        if (!fs.existsSync(PAIRING_FILE)) return null;
        const parsed = parsePairingInput(fs.readFileSync(PAIRING_FILE, 'utf8'));
        if (!parsed.digits) return null;
        return parsed;
    } catch (_) {
        return null;
    }
}

// Non-blocking console reader: collects typed lines and notices when stdin is closed.
function createConsoleLineQueue() {
    const lines = [];
    let ended = false;
    let buf = '';
    const stdin = process.stdin;
    const handlers = [];

    if (!stdin || stdin.destroyed || stdin.readableEnded) {
        return { lines, isEnded: () => true, dispose() {} };
    }

    const onData = (chunk) => {
        buf += String(chunk || '');
        let i;
        while ((i = buf.search(/[\r\n]/)) !== -1) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (line) lines.push(line);
        }
    };
    const onEnd = () => {
        if (buf.trim()) lines.push(buf.trim());
        buf = '';
        ended = true;
    };

    stdin.setEncoding('utf8');
    stdin.on('data', onData);
    handlers.push(['data', onData]);
    for (const ev of ['end', 'close', 'error']) {
        stdin.once(ev, onEnd);
        handlers.push([ev, onEnd]);
    }
    if (typeof stdin.resume === 'function') stdin.resume();

    return {
        lines,
        isEnded: () => ended,
        dispose() {
            for (const [ev, fn] of handlers) stdin.removeListener(ev, fn);
            try { stdin.pause(); } catch (_) {}
        }
    };
}

async function resolvePairingPhoneNumber() {
    // 1) Already provided in this run (reconnect during pairing) -> never ask twice.
    if (pendingPairingNumber) return pendingPairingNumber;

    const accept = (digits, code, source) => {
        pendingPairingNumber = digits;
        if (code) chosenPairingCode = code;
        saveSessionOwner(digits);
        RAW_INDEX_CONSOLE.log(chalk.green(
            `[PAIRING] Accepted +${digits} (${source})${code ? ` with code ${code}` : ''}. Requesting pairing code...`
        ));
        return digits;
    };

    // 2) Panel environment variables.
    const envParsed = parsePairingInput(
        process.env.PAIRING_NUMBER || process.env.PHONE_NUMBER || process.env.BOT_NUMBER || ''
    );
    if (isValidInternationalNumber(envParsed.digits)) {
        return accept(envParsed.digits, envParsed.code, 'env');
    }

    // 3) Console typing OR pairing_number.txt, whichever comes first.
    RAW_INDEX_CONSOLE.log(chalk.cyanBright(
        '\n[PAIRING] No linked WhatsApp session found.\n' +
        '  Option A: type your number in the console (country code, no +), e.g. 260769563483\n' +
        '            Optional custom code: 260769563483 ANICADE1\n' +
        '  Option B: put the number in a file named pairing_number.txt in the bot folder\n' +
        '  Option C: set PAIRING_NUMBER in the Startup/Env variables'
    ));
    RAW_INDEX_CONSOLE.log(chalk.greenBright('📲 Waiting for WhatsApp number...'));

    const queue = createConsoleLineQueue();
    let warnedClosed = false;
    try {
        while (true) {
            const fileParsed = readPairingFile();
            if (fileParsed) {
                try { fs.unlinkSync(PAIRING_FILE); } catch (_) {}
                if (isValidInternationalNumber(fileParsed.digits)) {
                    return accept(fileParsed.digits, fileParsed.code, 'pairing_number.txt');
                }
                RAW_INDEX_CONSOLE.log(chalk.red('pairing_number.txt did not contain a valid number (10-15 digits with country code).'));
            }

            while (queue.lines.length) {
                const parsed = parsePairingInput(queue.lines.shift());
                if (isValidInternationalNumber(parsed.digits)) {
                    return accept(parsed.digits, parsed.code, 'console');
                }
                RAW_INDEX_CONSOLE.log(chalk.red('Invalid phone number. Enter 10-15 digits with country code (no + or spaces).'));
            }

            if (queue.isEnded() && !warnedClosed) {
                warnedClosed = true;
                RAW_INDEX_CONSOLE.log(chalk.yellow(
                    '[PAIRING] This panel is not passing console input to the bot (stdin closed). ' +
                    'Use Option B (pairing_number.txt) or Option C (PAIRING_NUMBER) instead - still waiting...'
                ));
            }
            await delay(1500);
        }
    } finally {
        queue.dispose();
    }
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
    const candidates = chosenPairingCode ? [chosenPairingCode] : CUSTOM_PAIRING_CODES;
    for (const custom of candidates) {
        try {
            const code = await withTimeout(
                sock.requestPairingCode(phoneDigits, custom),
                15000,
                `custom requestPairingCode (${custom})`
            );
            if (code) return code;
        } catch (err) {
            RAW_INDEX_CONSOLE.warn(`[PAIRING] Custom code ${custom} failed: ${err?.message || err}`);
        }
    }
    if (candidates.length) {
        RAW_INDEX_CONSOLE.warn('[PAIRING] Custom codes not accepted; using a WhatsApp-issued code instead.');
    }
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
        try {
            await cacheViewOnce(unwrapEphemeralMessage(m));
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
        const { state, saveCreds } = await useMultiFileAuthState('./session');
        const isRegistered = Boolean(state?.creds?.registered);
        const shouldPairByPhone = !isRegistered && !useQrMode;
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
            printQRInTerminal: useQrMode && !isRegistered,
            browser: ['Ubuntu', 'Chrome', '20.0.04'],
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

        sock.ev.on('contacts.update', (update) => {
            if (!Array.isArray(update)) return;
            for (const contact of update) {
                const id = sock.decodeJid(contact.id);
                if (store?.contacts && id) {
                    store.contacts[id] = { id, name: contact.notify };
                }
            }
        });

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
                        await sock.sendMessage(botNumber, {
                            text: formatIndexBanner([
                                '🤖 𝐁𝐨𝐭 𝐂𝐨𝐧𝐧𝐞𝐜𝐭𝐞𝐝 𝐒𝐮𝐜𝐜𝐞𝐬𝐬𝐟𝐮𝐥𝐥𝐲!',
                                `⏰ 𝐓𝐢𝐦𝐞   : ${new Date().toLocaleString()}`,
                                '✅ 𝐒𝐭𝐚𝐭𝐮𝐬 : 𝐎𝐧𝐥𝐢𝐧𝐞 𝐚𝐧𝐝 𝐑𝐞𝐚𝐝𝐲!'
                            ], '⚡ 𝐁𝐎𝐓 𝐎𝐍𝐋𝐈𝐍𝐄')
                        });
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
