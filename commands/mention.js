const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

const DATA_DIR = path.join(__dirname, '..', 'data');
const ASSETS_DIR = path.join(__dirname, '..', 'assets');
const STATE_FILE = path.join(DATA_DIR, 'mention.json');

function formatMentionBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function loadState() {
    try {
        const raw = fs.readFileSync(STATE_FILE, 'utf8');
        const state = JSON.parse(raw);

        if (state && typeof state.assetPath === 'string' && state.assetPath.endsWith('assets/mention_default.webp')) {
            return { enabled: Boolean(state.enabled), assetPath: '', type: 'text' };
        }

        return {
            enabled: Boolean(state?.enabled),
            assetPath: typeof state?.assetPath === 'string' ? state.assetPath : '',
            type: state?.type || 'text',
            mimetype: state?.mimetype,
            ptt: state?.ptt,
            gifPlayback: state?.gifPlayback
        };
    } catch {
        return { enabled: false, assetPath: '', type: 'text' };
    }
}

function saveState(state) {
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

async function ensureDefaultSticker(state) {
    try {
        if (!state?.assetPath || !state.assetPath.endsWith('mention_default.webp')) return;
        const assetPath = path.join(__dirname, '..', state.assetPath);
        if (!fs.existsSync(assetPath)) {
            const defaultStickerPath = path.join(ASSETS_DIR, 'stickintro.webp');
            if (fs.existsSync(defaultStickerPath)) {
                fs.copyFileSync(defaultStickerPath, assetPath);
            } else {
                if (!fs.existsSync(ASSETS_DIR)) {
                    fs.mkdirSync(ASSETS_DIR, { recursive: true });
                }
                fs.writeFileSync(assetPath.replace(/\.webp$/i, '.txt'), 'Default mention sticker not available');
            }
        }
    } catch (e) {
        console.warn('[MENTION] ensureDefaultSticker failed:', e?.message || e);
    }
}

function collectMentionedJids(message) {
    const msg = message?.message || {};
    const contexts = [
        msg.extendedTextMessage?.contextInfo,
        msg.imageMessage?.contextInfo,
        msg.videoMessage?.contextInfo,
        msg.documentMessage?.contextInfo,
        msg.stickerMessage?.contextInfo,
        msg.buttonsResponseMessage?.contextInfo,
        msg.listResponseMessage?.contextInfo
    ].filter(Boolean);

    let mentioned = [];
    for (const c of contexts) {
        if (Array.isArray(c.mentionedJid)) {
            mentioned = mentioned.concat(c.mentionedJid);
        }
    }

    const directMentionLists = [
        msg.extendedTextMessage?.mentionedJid,
        msg.mentionedJid
    ].filter(Array.isArray);

    for (const arr of directMentionLists) {
        mentioned = mentioned.concat(arr);
    }

    return [...new Set(mentioned.filter(Boolean))];
}

function extractMessageText(message) {
    const msg = message?.message || {};
    return String(
        msg.conversation ||
        msg.extendedTextMessage?.text ||
        msg.imageMessage?.caption ||
        msg.videoMessage?.caption ||
        ''
    );
}

async function handleMentionDetection(sock, chatId, message) {
    try {
        if (!message || message.key?.fromMe) return;

        const state = loadState();
        await ensureDefaultSticker(state);
        if (!state.enabled) return;

        const rawId = sock?.user?.id || sock?.user?.jid || '';
        if (!rawId) return;

        const botNum = rawId.split('@')[0].split(':')[0];
        const botLidRaw = sock?.user?.lid || '';
        const botLidNum = botLidRaw ? botLidRaw.split('@')[0].split(':')[0] : '';

        const botCandidates = new Set([
            `${botNum}@s.whatsapp.net`,
            `${botNum}@whatsapp.net`,
            rawId,
            ...(botLidRaw ? [botLidRaw, `${botLidNum}@lid`] : [])
        ]);

        const mentioned = collectMentionedJids(message);
        const mentionedNums = mentioned.map((j) => String(j).split('@')[0].split(':')[0]);

        const isExplicitlyMentioned =
            mentioned.some((j) => botCandidates.has(j)) ||
            mentionedNums.includes(botNum) ||
            (botLidNum && mentionedNums.includes(botLidNum));

        if (!isExplicitlyMentioned) {
            const rawText = extractMessageText(message);
            if (!rawText) return;
            const safeBot = botNum.replace(/[^\d]/g, '');
            const safeLid = botLidNum.replace(/[^\d]/g, '');
            const compactText = rawText.replace(/\s+/g, '');
            const matchesBotNum = safeBot && new RegExp(`@?${safeBot}\\b`).test(compactText);
            const matchesBotLid = safeLid && new RegExp(`@?${safeLid}\\b`).test(compactText);
            if (!matchesBotNum && !matchesBotLid) return;
        }

        const fallbackBanner = formatMentionBanner([
            '👋 𝐇𝐞𝐲 𝐓𝐡𝐞𝐫𝐞!',
            '𝐈 𝐚𝐦 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃.'
        ]);

        if (!state.assetPath) {
            await sock.sendMessage(chatId, { text: fallbackBanner }, { quoted: message });
            return;
        }

        const assetPath = path.join(__dirname, '..', state.assetPath);
        if (!fs.existsSync(assetPath)) {
            await sock.sendMessage(chatId, { text: fallbackBanner }, { quoted: message });
            return;
        }

        try {
            if (state.type === 'sticker') {
                await sock.sendMessage(chatId, { sticker: fs.readFileSync(assetPath) }, { quoted: message });
                return;
            }

            const payload = {};
            if (state.type === 'image') {
                payload.image = fs.readFileSync(assetPath);
                payload.caption = formatMentionBanner(['✨ 𝐌𝐞𝐧𝐭𝐢𝐨𝐧 𝐑𝐞𝐩𝐥𝐲']);
            } else if (state.type === 'video') {
                payload.video = fs.readFileSync(assetPath);
                payload.caption = formatMentionBanner(['✨ 𝐌𝐞𝐧𝐭𝐢𝐨𝐧 𝐑𝐞𝐩𝐥𝐲']);
                if (state.gifPlayback) payload.gifPlayback = true;
            } else if (state.type === 'audio') {
                payload.audio = fs.readFileSync(assetPath);
                payload.mimetype = state.mimetype || 'audio/mpeg';
                if (typeof state.ptt === 'boolean') payload.ptt = state.ptt;
            } else if (state.type === 'text') {
                const customText = fs.readFileSync(assetPath, 'utf8').trim();
                payload.text = customText ? formatMentionBanner([customText]) : fallbackBanner;
            } else {
                payload.text = fallbackBanner;
            }

            await sock.sendMessage(chatId, payload, { quoted: message });
        } catch {
            await sock.sendMessage(chatId, { text: fallbackBanner }, { quoted: message });
        }
    } catch (err) {
        console.error('[MENTION] handleMentionDetection error:', err?.message || err);
    }
}

async function mentionToggleCommand(sock, chatId, message, args, isOwner) {
    if (!isOwner && !message?.key?.fromMe) {
        return sock.sendMessage(chatId, {
            text: formatMentionBanner([
                '❌ 𝐀𝐜𝐜𝐞𝐬𝐬 𝐃𝐞𝐧𝐢𝐞𝐝',
                '𝐎𝐧𝐥𝐲 𝐎𝐰𝐧𝐞𝐫 𝐨𝐫 𝐒𝐮𝐝𝐨 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
            ])
        }, { quoted: message });
    }

    const onoff = String(args || '').trim().toLowerCase();
    if (!onoff || !['on', 'off'].includes(onoff)) {
        return sock.sendMessage(chatId, {
            text: formatMentionBanner([
                '⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐦𝐞𝐧𝐭𝐢𝐨𝐧 𝐨𝐧|𝐨𝐟𝐟*'
            ])
        }, { quoted: message });
    }

    const state = loadState();
    state.enabled = onoff === 'on';
    saveState(state);

    return sock.sendMessage(chatId, {
        text: formatMentionBanner([
            '🔔 𝐌𝐞𝐧𝐭𝐢𝐨𝐧 𝐑𝐞𝐩𝐥𝐲',
            `𝐒𝐭𝐚𝐭𝐮𝐬 : ${state.enabled ? '𝐄𝐧𝐚𝐛𝐥𝐞𝐝' : '𝐃𝐢𝐬𝐚𝐛𝐥𝐞𝐝'}`
        ])
    }, { quoted: message });
}

async function setMentionCommand(sock, chatId, message, isOwner) {
    if (!isOwner && !message?.key?.fromMe) {
        return sock.sendMessage(chatId, {
            text: formatMentionBanner([
                '❌ 𝐀𝐜𝐜𝐞𝐬𝐬 𝐃𝐞𝐧𝐢𝐞𝐝',
                '𝐎𝐧𝐥𝐲 𝐎𝐰𝐧𝐞𝐫 𝐨𝐫 𝐒𝐮𝐝𝐨 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
            ])
        }, { quoted: message });
    }

    const ctx = message?.message?.extendedTextMessage?.contextInfo;
    const qMsg = ctx?.quotedMessage;
    if (!qMsg) {
        return sock.sendMessage(chatId, {
            text: formatMentionBanner([
                '⚠️ 𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐨𝐫 𝐦𝐞𝐝𝐢𝐚',
                '(𝐬𝐭𝐢𝐜𝐤𝐞𝐫 / 𝐢𝐦𝐚𝐠𝐞 / 𝐯𝐢𝐝𝐞𝐨 / 𝐚𝐮𝐝𝐢𝐨 / 𝐝𝐨𝐜𝐮𝐦𝐞𝐧𝐭)'
            ])
        }, { quoted: message });
    }

    let type = 'sticker';
    let buf;
    let dataType;

    if (qMsg.stickerMessage) { dataType = 'stickerMessage'; type = 'sticker'; }
    else if (qMsg.imageMessage) { dataType = 'imageMessage'; type = 'image'; }
    else if (qMsg.videoMessage) { dataType = 'videoMessage'; type = 'video'; }
    else if (qMsg.audioMessage) { dataType = 'audioMessage'; type = 'audio'; }
    else if (qMsg.documentMessage) { dataType = 'documentMessage'; type = 'file'; }
    else if (qMsg.conversation || qMsg.extendedTextMessage?.text) { type = 'text'; }
    else {
        return sock.sendMessage(chatId, {
            text: formatMentionBanner([
                '❌ 𝐔𝐧𝐬𝐮𝐩𝐩𝐨𝐫𝐭𝐞𝐝 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐭𝐲𝐩𝐞.',
                '𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐭𝐞𝐱𝐭, 𝐬𝐭𝐢𝐜𝐤𝐞𝐫, 𝐢𝐦𝐚𝐠𝐞, 𝐯𝐢𝐝𝐞𝐨, 𝐚𝐮𝐝𝐢𝐨, 𝐨𝐫 𝐝𝐨𝐜𝐮𝐦𝐞𝐧𝐭.'
            ])
        }, { quoted: message });
    }

    if (type === 'text') {
        const textVal = qMsg.conversation || qMsg.extendedTextMessage?.text || '';
        buf = Buffer.from(textVal, 'utf8');
        if (!buf.length) {
            return sock.sendMessage(chatId, {
                text: formatMentionBanner(['❌ 𝐄𝐦𝐩𝐭𝐲 𝐭𝐞𝐱𝐭.'])
            }, { quoted: message });
        }
    } else {
        try {
            const media = qMsg[dataType];
            if (!media) throw new Error('No media');
            const kind = type === 'sticker' ? 'sticker' : type === 'file' ? 'document' : type;
            const stream = await downloadContentFromMessage(media, kind);
            const chunks = [];
            for await (const chunk of stream) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            buf = Buffer.concat(chunks);
        } catch (e) {
            console.error('[MENTION] download error:', e?.message || e);
            return sock.sendMessage(chatId, {
                text: formatMentionBanner(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐦𝐞𝐝𝐢𝐚.'])
            }, { quoted: message });
        }
    }

    if (buf.length > 1024 * 1024) {
        return sock.sendMessage(chatId, {
            text: formatMentionBanner([
                '❌ 𝐅𝐢𝐥𝐞 𝐭𝐨𝐨 𝐥𝐚𝐫𝐠𝐞.',
                '𝐌𝐚𝐱 𝐬𝐢𝐳𝐞 : 𝟏 𝐌𝐁.'
            ])
        }, { quoted: message });
    }

    let mimetype = qMsg[dataType]?.mimetype || '';
    const ptt = Boolean(qMsg.audioMessage?.ptt);
    const gifPlayback = Boolean(qMsg.videoMessage?.gifPlayback);
    let ext = 'bin';

    if (type === 'sticker') ext = 'webp';
    else if (type === 'image') ext = mimetype.includes('png') ? 'png' : 'jpg';
    else if (type === 'video') ext = 'mp4';
    else if (type === 'audio') {
        if (mimetype.includes('ogg') || mimetype.includes('opus')) { ext = 'ogg'; mimetype = 'audio/ogg; codecs=opus'; }
        else if (mimetype.includes('mpeg') || mimetype.includes('mp3')) { ext = 'mp3'; mimetype = 'audio/mpeg'; }
        else if (mimetype.includes('aac')) { ext = 'aac'; mimetype = 'audio/aac'; }
        else if (mimetype.includes('wav')) { ext = 'wav'; mimetype = 'audio/wav'; }
        else if (mimetype.includes('m4a') || mimetype.includes('mp4')) { ext = 'm4a'; mimetype = 'audio/mp4'; }
        else { ext = 'mp3'; mimetype = 'audio/mpeg'; }
    } else if (type === 'text') {
        ext = 'txt';
    }

    const stateBefore = loadState();
    try {
        if (fs.existsSync(ASSETS_DIR)) {
            for (const f of fs.readdirSync(ASSETS_DIR)) {
                if (f.startsWith('mention_custom.')) {
                    try { fs.unlinkSync(path.join(ASSETS_DIR, f)); } catch {}
                }
            }
        }
        if (
            stateBefore.assetPath &&
            stateBefore.assetPath.startsWith('assets/') &&
            !stateBefore.assetPath.endsWith('mention_default.webp')
        ) {
            const prevPath = path.join(__dirname, '..', stateBefore.assetPath);
            if (fs.existsSync(prevPath)) {
                try { fs.unlinkSync(prevPath); } catch {}
            }
        }
    } catch (e) {
        console.warn('[MENTION] cleanup previous assets failed:', e?.message || e);
    }

    if (!fs.existsSync(ASSETS_DIR)) {
        fs.mkdirSync(ASSETS_DIR, { recursive: true });
    }

    const outName = `mention_custom.${ext}`;
    const outPath = path.join(ASSETS_DIR, outName);

    try {
        fs.writeFileSync(outPath, buf);
    } catch (e) {
        console.error('[MENTION] write error:', e?.message || e);
        return sock.sendMessage(chatId, {
            text: formatMentionBanner(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐬𝐚𝐯𝐞 𝐟𝐢𝐥𝐞.'])
        }, { quoted: message });
    }

    const state = loadState();
    state.assetPath = `assets/${outName}`;
    state.type = type;
    if (type === 'audio') {
        state.mimetype = mimetype;
        state.ptt = ptt;
    }
    if (type === 'video') {
        state.gifPlayback = gifPlayback;
    }
    saveState(state);

    return sock.sendMessage(chatId, {
        text: formatMentionBanner([
            '✅ 𝐌𝐞𝐧𝐭𝐢𝐨𝐧 𝐑𝐞𝐩𝐥𝐲 𝐔𝐩𝐝𝐚𝐭𝐞𝐝',
            `𝐓𝐲𝐩𝐞 : ${type}`
        ])
    }, { quoted: message });
}

module.exports = { handleMentionDetection, mentionToggleCommand, setMentionCommand };
