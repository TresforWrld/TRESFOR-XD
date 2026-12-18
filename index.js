/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : index.js
 * Description : Initializes the WhatsApp Baileys socket, pairing/auth state,
 *               event listeners, memory guards, mini-bot session restoration,
 *               top/bottom blurred edge padding for uncropped images, and
 *               TRESFOR-XD banners.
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
const readline = require('readline');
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

function getBrandTitle() {
    return global.botname || settings?.botName || 'TRESFOR-XD';
}

function toBoldSansText(str = '') {
    const map = {
        A: '𝐀', B: '𝐁', C: '𝐂', D: '𝐃', E: '𝐄', F: '𝐅', G: '𝐆', H: '𝐇', I: '𝐈', J: '𝐉', K: '𝐊', L: '𝐋', M: '𝐌',
        N: '𝐍', O: '𝐎', P: '𝐏', Q: '𝐐', R: '𝐑', S: '𝐒', T: '𝐓', U: '𝐔', V: '𝐕', W: '𝐖', X: '𝐗', Y: '𝐘', Z: '𝐙',
        a: '𝐚', b: '𝐛', c: '𝐜', d: '𝐝', e: '𝐞', f: '𝐟', g: '𝐠', h: '𝐡', i: '𝐢', j: '𝐣', k: '𝐤', l: '𝐥', m: '𝐦',
        n: '𝐧', o: '𝐨', p: '𝐩', q: '𝐪', r: '𝐫', s: '𝐬', t: '𝐭', u: '𝐮', v: '𝐯', w: '𝐰', x: '𝐱', y: '𝐲', z: '𝐳',
        '0': '𝟎', '1': '𝟏', '2': '𝟐', '3': '𝟑', '4': '𝟒', '5': '𝟓', '6': '𝟔', '7': '𝟕', '8': '𝟖', '9': '𝟗'
    };
    return [...String(str)].map((ch) => map[ch] || ch).join('');
}

function buildConsoleFooter(brand = 'TRESFOR-XD') {
    return `> *© ${brand} • ᴀɴɪᴄᴀᴅᴇ™ ᴛᴇᴄʜ*`;
}

function formatConsoleUnicodeCard(title, rows = [], options = {}) {
    const { isError = false, isWarn = false, mode = 'System' } = options;
    const brand = toBoldSansText(getBrandTitle());
    const levelTag = isError ? 'ERROR' : (isWarn ? 'WARN' : 'INFO');
    const cleanTitle = String(title || 'LOG').trim();

    const bodyLines = (Array.isArray(rows) ? rows : [String(rows ?? '')])
        .flatMap((entry) => String(entry ?? '').split('\n'))
        .map((line) => line.replace(/^\s*-\s*/, '').trim())
        .filter(Boolean)
        .map((line) => {
            if (line.startsWith('┃')) return line;
            return `┃ ⌬ ${line}`;
        });

    return [
        `╭┅┅┅『 *${brand}* 』┅┅┅┈⊷`,
        `┃ ⌬ 𝐌𝐨𝐝𝐞 : ${mode} | ${levelTag} | ${cleanTitle}`,
        `┣┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`,
        ...bodyLines,
        `┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`,
        buildConsoleFooter(getBrandTitle())
    ].join('\n');
}

// Override console output so stdout/stderr match the WhatsApp unicode frame
const CONSOLE_UNICODE_ENABLED = process.env.CONSOLE_UNICODE_UI !== 'false';
const RAW_INDEX_CONSOLE = {
    log: console.log.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console)
};
let isFormattingIndexCard = false;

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

if (CONSOLE_UNICODE_ENABLED) {
    const installUnicodeConsole = (level, fn, opts) => {
        console[level] = (...args) => {
            if (isFormattingIndexCard) return fn(...args);

            const joined = args
                .map((item) => {
                    if (item instanceof Error) return item.stack || item.message;
                    if (typeof item === 'object' && item !== null) {
                        try { return JSON.stringify(item, null, 2); } catch (_) { return String(item); }
                    }
                    return String(item);
                })
                .join(' ')
                .trim();

            if (!joined) return;
            if (joined.startsWith('╭┅┅┅『') || joined.startsWith('+------------------------------------------+')) {
                return fn(joined);
            }

            let rows = [joined];
            let title = level === 'error' ? 'CONSOLE ERROR' : (level === 'warn' ? 'CONSOLE WARN' : 'CONSOLE LOG');

            const connMatch = joined.match(/Connected to =>\s*(\{[\s\S]*\})/);
            if (connMatch) {
                title = 'CONNECTION';
                rows = formatConnectedUserRows(connMatch[1]);
            }

            const card = formatConsoleUnicodeCard(title, rows, opts);
            isFormattingIndexCard = true;
            try {
                fn(card);
            } finally {
                isFormattingIndexCard = false;
            }
        };
    };

    installUnicodeConsole('log', RAW_INDEX_CONSOLE.log, { isError: false, isWarn: false });
    installUnicodeConsole('warn', RAW_INDEX_CONSOLE.warn, { isError: false, isWarn: true });
    installUnicodeConsole('error', RAW_INDEX_CONSOLE.error, { isError: true, isWarn: false });
}

function formatIndexBanner(lines, headerTag = '⚡ TRESFOR-XD') {
    const brand = toBoldSansText(getBrandTitle());
    const body = lines
        .filter((line) => line !== '')
        .map((line) => `┃ ⌬ ${line}`)
        .join('\n');

    return [
        `╭┅┅┅『 *${brand}* 』┅┅┅┈⊷`,
        `┃ ⌬ 𝐌𝐨𝐝𝐞 : ${headerTag}`,
        `┣┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`,
        body,
        `┗┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┈⊷`,
        '',
        buildConsoleFooter(getBrandTitle())
    ].join('\n');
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

const phoneNumber = settings.phoneNumber || '260769563483';
let owner = [];
try {
    owner = JSON.parse(fs.readFileSync('./data/owner.json', 'utf8'));
} catch (_) {
    owner = settings.ownerNumber ? [settings.ownerNumber] : [];
}

global.botname = settings.botName || 'TRESFOR-XD';
global.themeemoji = settings.themeEmoji || '•';

const pairingCode = Boolean(phoneNumber) || process.argv.includes('--pairing-code');
const useMobile = process.argv.includes('--mobile');

const rl = process.stdin.isTTY
    ? readline.createInterface({ input: process.stdin, output: process.stdout })
    : null;

const question = (promptText) => {
    if (rl) {
        return new Promise((resolve) => rl.question(promptText, resolve));
    }
    return Promise.resolve(settings.ownerNumber || phoneNumber);
};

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

        if (global.__mainWhatsAppSock?.ws) {
            try {
                global.__mainWhatsAppSock.ev.removeAllListeners();
                global.__mainWhatsAppSock.ws.close();
            } catch (_) {}
        }

        const { version } = await fetchLatestBaileysVersion();
        const { state, saveCreds } = await useMultiFileAuthState('./session');
        const msgRetryCounterCache = new NodeCache({ stdTTL: 300, checkperiod: 120 });

        const sock = makeWASocket({
            version,
            logger: pino({ level: 'silent' }),
            printQRInTerminal: !pairingCode,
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

        if (pairingCode && !sock.authState.creds.registered) {
            if (useMobile) {
                throw new Error('Cannot use pairing code with mobile api');
            }

            let targetNumber = phoneNumber;
            if (!targetNumber) {
                targetNumber = await question(
                    chalk.bgBlack(
                        chalk.greenBright(
                            'Please type your WhatsApp number\nFormat: 260769563483 (without + or spaces) : '
                        )
                    )
                );
            }

            targetNumber = String(targetNumber || '').replace(/[^0-9]/g, '');
            const pn = PhoneNumber('+' + targetNumber);
            if (!pn.isValid()) {
                console.log(
                    chalk.red('Invalid phone number. Please enter your full international number without + or spaces.')
                );
                process.exit(1);
            }

            setTimeout(async () => {
                try {
                    let code = await sock.requestPairingCode(targetNumber);
                    code = code?.match(/.{1,4}/g)?.join('-') || code;
                    console.log(chalk.black(chalk.bgGreen('Your Pairing Code : ')), chalk.black(chalk.white(code)));
                    console.log(
                        chalk.yellow(
                            '\nPlease enter this code in your WhatsApp app:\n1. Open WhatsApp\n2. Go to Settings > Linked Devices\n3. Tap "Link a Device"\n4. Enter the code shown above'
                        )
                    );
                } catch (error) {
                    console.error('[PAIRING] Error requesting pairing code:', error?.message || error);
                    console.log(chalk.red('Failed to get pairing code. Please check your phone number and try again.'));
                }
            }, 3000);
        }

        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect, qr } = update;

            if (qr) {
                console.log(chalk.yellow('📱 QR Code generated. Please scan with WhatsApp.'));
            }

            if (connection === 'connecting') {
                console.log(chalk.yellow('🔄 Connecting to WhatsApp...'));
            }

            if (connection === 'open') {
                isReconnecting = false;
                console.log(chalk.yellow('🌿 Connected to => ' + JSON.stringify(sock.user, null, 2)));

                const updatedRestart = hasPendingUpdateNotice();
                sendUpdateNotice(sock).catch((err) => {
                    console.error('[UPDATE] notice failed:', err?.message || err);
                });

                try {
                    const ownerDigits = String(settings.ownerNumber || '').replace(/\D/g, '');
                    if (ownerDigits) startAutoUpdate(sock, `${ownerDigits}@s.whatsapp.net`);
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
                                'Bot Connected Successfully!',
                                `Time   : ${new Date().toLocaleString()}`,
                                'Status : Online and Ready!'
                            ], 'Online')
                        });
                    }
                } catch (error) {
                    console.error('[CONNECTION] Error sending connection message:', error?.message || error);
                }

                await delay(1500);
                console.log(
                    formatConsoleUnicodeCard('BOOT SUMMARY', [
                        `Creator : Tresfor Wrld (ANICADE Tech)`,
                        `GitHub  : tresforwrld`,
                        `Owner   : ${JSON.stringify(owner)}`,
                        updatedRestart ? '✅ Bot Update Complete!' : '🤖 Bot Connected Successfully!',
                        `Version : ${settings.version || '1.0.0'}`
                    ], { mode: 'Boot' })
                );
            }

            if (connection === 'close') {
                const statusCode = lastDisconnect?.error?.output?.statusCode;
                const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

                console.log(
                    chalk.red(`Connection closed due to ${lastDisconnect?.error}, reconnecting=${shouldReconnect}`)
                );

                if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
                    try {
                        if (fs.existsSync('./session')) {
                            fs.rmSync('./session', { recursive: true, force: true });
                            console.log(chalk.yellow('Session folder deleted. Please re-authenticate.'));
                        }
                    } catch (error) {
                        console.error('[SESSION] Error deleting session:', error?.message || error);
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
                                    'Anticall is enabled.',
                                    'Your call was rejected and you will be blocked.'
                                ], 'Anticall')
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
