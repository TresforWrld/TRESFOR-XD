/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/character.js
 * Description : Generates a playful character trait analysis for a mentioned,
 *               replied, or sender user with profile picture fallback and
 *               TRESFOR-XD banner formatting.
 * ============================================================================ */

const settings = require('../settings');

const DEFAULT_AVATAR_URL = 'https://i.imgur.com/2wzGhpF.jpeg';
const FETCH_TIMEOUT_MS = 6000;

const TRAITS = [
    'Intelligent', 'Creative', 'Determined', 'Ambitious', 'Caring',
    'Charismatic', 'Confident', 'Empathetic', 'Energetic', 'Friendly',
    'Generous', 'Honest', 'Humorous', 'Imaginative', 'Independent',
    'Intuitive', 'Kind', 'Logical', 'Loyal', 'Optimistic',
    'Passionate', 'Patient', 'Persistent', 'Reliable', 'Resourceful',
    'Sincere', 'Thoughtful', 'Understanding', 'Versatile', 'Wise'
];

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatCharacterBanner(lines, headerTag = '🔮 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐀𝐍𝐀𝐋𝐘𝐒𝐈𝐒') {
    const brand = getBrandTitle();
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ ❄️🌹${brand}🌹❄️`,
        `┃ ${headerTag}`,
        '┗━━━━━━━━━━━━━❥❥❥',
        '',
        body,
        '',
        '✩ Powered by ANIME ANICADE',
        `🚘 ❄️🌹${brand}🌹❄️`
    ].join('\n').trim();
}

function normalizeUserJid(jid) {
    if (typeof jid !== 'string') return '';
    const cleaned = jid.trim();
    if (!cleaned) return '';
    const [userPart, serverPart] = cleaned.split('@');
    const baseUser = (userPart || '').split(':')[0];
    if (!baseUser) return '';
    return serverPart ? `${baseUser}@${serverPart}` : `${baseUser}@s.whatsapp.net`;
}

function extractDisplayNumber(jid) {
    const beforeAt = String(jid || '').split('@')[0] || '';
    return beforeAt.includes(':') ? beforeAt.split(':')[0] : beforeAt;
}

function resolveSenderJid(message) {
    const rawSender =
        message?.key?.participant ||
        message?.key?.participantPn ||
        message?.participant ||
        message?.key?.remoteJid ||
        '';
    return normalizeUserJid(rawSender);
}

function buildSilentMentionOptions(message, extraMentions = []) {
    const senderJid = resolveSenderJid(message);
    const merged = [
        ...extraMentions.map(normalizeUserJid).filter(Boolean),
        ...(senderJid ? [senderJid] : [])
    ];
    const uniqueMentions = Array.from(new Set(merged));
    return uniqueMentions.length > 0 ? { mentions: uniqueMentions } : {};
}

function resolveTargetUser(message) {
    const m = message?.message || {};
    const ctxInfo =
        m.extendedTextMessage?.contextInfo ||
        m.imageMessage?.contextInfo ||
        m.videoMessage?.contextInfo ||
        m.documentMessage?.contextInfo ||
        m.audioMessage?.contextInfo ||
        m.stickerMessage?.contextInfo ||
        {};

    const mentionedList = Array.isArray(ctxInfo.mentionedJid) ? ctxInfo.mentionedJid : [];
    const rawTarget =
        mentionedList[0] ||
        ctxInfo.participant ||
        message?.key?.participant ||
        message?.key?.remoteJid ||
        '';

    return normalizeUserJid(rawTarget);
}

function pickRandomTraits(count = 4) {
    const pool = [...TRAITS];
    const picked = [];
    const targetCount = Math.min(Math.max(1, count), pool.length);

    while (picked.length < targetCount && pool.length > 0) {
        const idx = Math.floor(Math.random() * pool.length);
        const [trait] = pool.splice(idx, 1);
        picked.push(trait);
    }

    return picked;
}

async function fetchImageBufferWithTimeout(url, timeoutMs = FETCH_TIMEOUT_MS) {
    if (!url || typeof fetch !== 'function') return null;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
        const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
        if (!res || !res.ok) return null;
        const arrayBuf = await res.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        return buf.length > 0 ? buf : null;
    } catch (_) {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function resolveProfileImageBuffer(sock, userJid) {
    const candidates = [];

    if (userJid && typeof sock.profilePictureUrl === 'function') {
        try {
            const picUrl = await sock.profilePictureUrl(userJid, 'image');
            if (picUrl) candidates.push(picUrl);
        } catch (_) {}
    }

    candidates.push(DEFAULT_AVATAR_URL);

    for (const url of candidates) {
        const buf = await fetchImageBufferWithTimeout(url);
        if (buf) return buf;
    }

    return null;
}

// --- Main Command Handler ---
async function characterCommand(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return;

    const senderJid = resolveSenderJid(message);

    try {
        const userToAnalyze = resolveTargetUser(message);
        if (!userToAnalyze) {
            await sock.sendMessage(chatId, {
                text: formatCharacterBanner([
                    '⚠️ 𝐂𝐨𝐮𝐥𝐝 𝐍𝐨𝐭 𝐑𝐞𝐬𝐨𝐥𝐯𝐞 𝐔𝐬𝐞𝐫',
                    '𝐔𝐧𝐚𝐛𝐥𝐞 𝐭𝐨 𝐝𝐞𝐭𝐞𝐜𝐭 𝐚 𝐯𝐚𝐥𝐢𝐝 𝐮𝐬𝐞𝐫 𝐈𝐃 𝐟𝐨𝐫 𝐭𝐡𝐢𝐬 𝐦𝐞𝐬𝐬𝐚𝐠𝐞.'
                ], '⚠️ 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐔𝐒𝐀𝐆𝐄'),
                ...buildSilentMentionOptions(message)
            });
            return;
        }

        const imageBuffer = await resolveProfileImageBuffer(sock, userToAnalyze);

        const numTraits = Math.floor(Math.random() * 3) + 3; // 3 to 5 traits
        const selectedTraits = pickRandomTraits(numTraits);
        const traitLines = selectedTraits.map((trait) => {
            const percentage = Math.floor(Math.random() * 41) + 60; // 60% to 100%
            return `• ${trait} : ${percentage}%`;
        });

        const overallRating = Math.floor(Math.random() * 21) + 80; // 80% to 100%
        const targetNumber = extractDisplayNumber(userToAnalyze);
        const isSelfTarget = senderJid && extractDisplayNumber(senderJid) === targetNumber;
        const brand = getBrandTitle();
        const mentionOpts = buildSilentMentionOptions(message, [userToAnalyze]);

        const captionText = formatCharacterBanner([
            ...(isSelfTarget ? [] : [`𝐔𝐬𝐞𝐫           : @${targetNumber}`, '']),
            '✨ 𝐊𝐞𝐲 𝐓𝐫𝐚𝐢𝐭𝐬 :',
            ...traitLines,
            '',
            `🎯 𝐎𝐯𝐞𝐫𝐚𝐥𝐥 𝐑𝐚𝐭𝐢𝐧𝐠 : ${overallRating}%`,
            '𝐍𝐨𝐭𝐞 : 𝐅𝐮𝐧 𝐚𝐧𝐚𝐥𝐲𝐬𝐢𝐬 𝐨𝐧𝐥𝐲 — 𝐣𝐮𝐬𝐭 𝐟𝐨𝐫 𝐞𝐧𝐭𝐞𝐫𝐭𝐚𝐢𝐧𝐦𝐞𝐧𝐭!',
            `𝐁𝐲   : ${brand}`
        ], '🔮 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐀𝐍𝐀𝐋𝐘𝐒𝐈𝐒');

        if (imageBuffer) {
            try {
                await sock.sendMessage(chatId, {
                    image: imageBuffer,
                    caption: captionText,
                    ...mentionOpts
                });
                return;
            } catch (_) {
                // Fall back to text-only message if image send fails
            }
        }

        await sock.sendMessage(chatId, {
            text: captionText,
            ...mentionOpts
        });
    } catch (error) {
        console.error('[CHARACTER] Error in character command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatCharacterBanner([
                    '❌ 𝐀𝐧𝐚𝐥𝐲𝐬𝐢𝐬 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐚𝐧𝐚𝐥𝐲𝐳𝐞 𝐜𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫! 𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                ], '⚠️ 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐄𝐑𝐑𝐎𝐑'),
                ...buildSilentMentionOptions(message)
            });
        } catch (sendErr) {
            console.error('[CHARACTER] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = characterCommand;
