/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : index.js
 * Description : Initializes the WhatsApp Baileys socket, pairing/auth state,
 *               event listeners, memory guards, mini-bot session restoration,
 *               and TRESFOR-XD banners.
 * ============================================================================ */

require('./settings');

const { Boom } = require('@hapi/boom');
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
const { smsg } = require('./lib/myfunc');
const store = require('./lib/lightweight_store');
const settings = require('./settings');
const { restoreAllMiniSessions, setMessageHandler } = require('./lib/miniBotManager');
const { cacheViewOnce, notePlaceholder } = require('./commands/viewonce');

let miniSessionsRestored = false;
let isReconnecting = false;

function getBrandTitle() {
    return global.botname || settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatIndexBanner(lines, headerTag = '⚡ 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃') {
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
        process.exit(1);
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
    miniSock.public = true;
    if (mainSock?.decodeJid) miniSock.decodeJid = mainSock.decodeJid;
    if (mainSock?.getName) miniSock.getName = mainSock.getName;
    miniSock.serializeM = (m) => smsg(miniSock, m, store);
}

// Tracks empty placeholder messages quietly without spamming console logs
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

async function processSingleMessage(targetSock, chatUpdate, mek) {
    if (!mek?.message || !mek?.key) return;

    // Avoid mutating original message object in-place; pass a shallow unwrapped view if ephemeral
    const normalizedMsg = mek.message.ephemeralMessage?.message
        ? { ...mek, message: mek.message.ephemeralMessage.message }
        : mek;

    const singleUpdate = { ...chatUpdate, messages: [normalizedMsg] };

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
        await handleMessages(targetSock, singleUpdate, true);
    } catch (err) {
        console.error('[HANDLE_MESSAGES ERROR]:', err?.message || err);
    }
}

async function processUpsertOnSocket(targetSock, chatUpdate) {
    const messages = Array.isArray(chatUpdate?.messages) ? chatUpdate.messages : [];

    // Save view-once media FIRST, before any filtering below can drop the message.
    // WhatsApp strips the media key from quoted copies, so this is the only reliable moment.
    for (const m of messages) {
        try {
            await cacheViewOnce(m);
        } catch (_) {}
        recordViewOncePlaceholder(chatUpdate?.type, m);
    }

    // Handle EVERY message in the batch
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

        sock.public = true;
        global.__mainWhatsAppSock = sock;

        // Bind lightweight store to capture incoming messages for fallbacks
        store.bind(sock.ev);

        sock.decodeJid = (jid) => {
            if (!jid) return jid;
            if (/:\d+@/gi.test(jid)) {
                const decode = jidDecode(jid) || {};
                return (decode.user && decode.server && `${decode.user}@${decode.server}`) || jid;
            }
            return jid;
        };

        sock.getName = async (jid, withoutContact = false) => {
            const id = sock.decodeJid(jid);
            withoutContact = sock.withoutContact || withoutContact;
            let v;
            if (id.endsWith('@g.us')) {
                return new Promise(async (resolve) => {
                    v = store.contacts[id] || {};
                    if (!(v.name || v.subject)) {
                        try {
                            v = await sock.groupMetadata(id);
                        } catch (_) {}
                    }
                    resolve(
                        v.name ||
                        v.subject ||
                        PhoneNumber('+' + id.replace('@s.whatsapp.net', '')).getNumber('international')
                    );
                });
            } else {
                v = id === '0@s.whatsapp.net'
                    ? { id, name: 'WhatsApp' }
                    : id === sock.decodeJid(sock.user?.id)
                        ? sock.user
                        : store.contacts[id] || {};
                return (
                    (withoutContact ? '' : v.name) ||
                    v.subject ||
                    v.verifiedName ||
                    PhoneNumber('+' + jid.replace('@s.whatsapp.net', '')).getNumber('international')
                );
            }
        };

        sock.serializeM = (m) => smsg(sock, m, store);

        // --- Pairing Code Handling ---
        if (pairingCode && !sock.authState.creds.registered) {
            if (useMobile) throw new Error('Cannot use pairing code with mobile api');

            let targetPhone = phoneNumber;
            if (!targetPhone) {
                targetPhone = await question(
                    chalk.bgBlack(chalk.greenBright('Please type your WhatsApp number (e.g. 260769563483): '))
                );
            }
            targetPhone = String(targetPhone).replace(/[^0-9]/g, '');

            setTimeout(async () => {
                try {
                    let code = await sock.requestPairingCode(targetPhone);
                    code = code?.match(/.{1,4}/g)?.join('-') || code;
                    console.log(
                        formatIndexBanner(
                            [`Pairing Number : ${targetPhone}`, `Pairing Code   : ${code}`],
                            '🔑 𝐏𝐀𝐈𝐑𝐈𝐍𝐆 𝐂𝐎𝐃𝐄'
                        )
                    );
                } catch (err) {
                    console.error('[PAIRING ERROR]:', err?.message || err);
                }
            }, 3000);
        }

        // --- Core Message Listeners ---
        sock.ev.on('messages.upsert', async (chatUpdate) => {
            try {
                await processUpsertOnSocket(sock, chatUpdate);
            } catch (err) {
                console.error('[UPSERT ERROR]:', err?.message || err);
            }
        });

        // CRITICAL FIX: Catch decrypted view-once payloads delivered via messages.update
        // after an initial empty placeholder stub in messages.upsert
        sock.ev.on('messages.update', async (updates) => {
            if (!Array.isArray(updates)) return;
            for (const item of updates) {
                try {
                    if (item?.update?.message) {
                        await cacheViewOnce({
                            key: item.key,
                            message: item.update.message
                        });
                    }
                } catch (_) {}
            }
        });

        sock.ev.on('group-participants.update', async (anu) => {
            try {
                await handleGroupParticipantUpdate(sock, anu);
            } catch (err) {
                console.error('[GROUP UPDATE ERROR]:', err?.message || err);
            }
        });

        sock.ev.on('creds.update', saveCreds);

        // --- Connection Lifecycle ---
        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect } = update;

            if (connection === 'open') {
                console.log(
                    formatIndexBanner(
                        [
                            `Bot Connected : ${sock.user?.name || getBrandTitle()}`,
                            `User JID      : ${sock.decodeJid(sock.user?.id || '')}`,
                            `Mode          : ${sock.public ? 'Public' : 'Self'}`
                        ],
                        '✅ 𝐂𝐎𝐍𝐍𝐄𝐂𝐓𝐄𝐃'
                    )
                );

                if (!miniSessionsRestored) {
                    miniSessionsRestored = true;
                    try {
                        await restoreAllMiniSessions(sock);
                    } catch (err) {
                        console.warn('[MINI-BOT RESTORE]:', err?.message || err);
                    }
                }
            }

            if (connection === 'close') {
                const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode;
                const shouldReconnect =
                    statusCode !== DisconnectReason.loggedOut &&
                    statusCode !== DisconnectReason.badSession;

                console.log(
                    chalk.yellow(`[CONNECTION CLOSED] Code: ${statusCode || 'Unknown'} | Reconnecting: ${shouldReconnect}`)
                );

                if (shouldReconnect && !isReconnecting) {
                    isReconnecting = true;
                    await delay(3000);
                    startXeonBotInc();
                } else if (!shouldReconnect) {
                    console.log(chalk.red('[SESSION INVALID] Logged out or bad session. Delete ./session and re-pair.'));
                }
            }
        });

        return sock;
    } catch (err) {
        console.error('[START BOT ERROR]:', err?.stack || err?.message || err);
        if (!isReconnecting) {
            isReconnecting = true;
            await delay(5000);
            startXeonBotInc();
        }
    }
}

startXeonBotInc();

process.on('uncaughtException', (err) => {
    const msg = String(err?.message || err);
    if (
        msg.includes('Conflict') ||
        msg.includes('Socket connection timeout') ||
        msg.includes('rate-overlimit')
    ) {
        return;
    }
    console.error('[UNCAUGHT EXCEPTION]:', err?.stack || err);
});

process.on('unhandledRejection', (err) => {
    console.error('[UNHANDLED REJECTION]:', err?.stack || err);
});
