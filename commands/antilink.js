/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/antilink.js
 * Description : Manages group antilink settings, detects and autodeletes
 *               links (delete / warn / kick / mute), allows group admins as
 *               exemptions, and formats output in TRESFOR-XD banner style.
 * ============================================================================ */

const { setAntilink, getAntilink, removeAntilink } = require('../lib/index');
const isAdmin = require('../lib/isAdmin');
const settings = require('../settings');
const { containsAnyLink } = require('./delete');

let timeoutCommandFn = null;
try {
    const timeoutMod = require('./timeout');
    if (typeof timeoutMod?.timeoutCommand === 'function') {
        timeoutCommandFn = timeoutMod.timeoutCommand;
    }
} catch (_) {}

const LINK_PATTERNS = {
    whatsappGroup: /chat\.whatsapp\.com\/[A-Za-z0-9]{15,}/i,
    whatsappChannel: /wa\.me\/channel\/[A-Za-z0-9]{15,}/i,
    telegram: /(?:t\.me|telegram\.me|telegram\.dog)\/[A-Za-z0-9_]+/i,
    // Matches full URLs, www., bare domains, and links attached to surrounding text
    allLinks: /(?:https?:\/\/\S+|www\.\S+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s)\]>]*)?)/i
};

function formatAntilinkBanner(lines, headerTag = '🛡️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊') {
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function extractTextFromMessage(message, fallbackText = '') {
    if (typeof fallbackText === 'string' && fallbackText.trim()) {
        return fallbackText.trim();
    }
    const m = message?.message || {};
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.extendedTextMessage?.matchedText ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        m.documentMessage?.caption ||
        ''
    ).trim();
}

function normalizeJid(jid) {
    if (!jid || typeof jid !== 'string') return '';
    const trimmed = jid.trim();
    if (!trimmed.includes('@')) return trimmed;
    const [userPart, domainPart] = trimmed.split('@');
    const cleanUser = userPart.includes(':') ? userPart.split(':')[0] : userPart;
    return `${cleanUser}@${domainPart}`;
}

function extractBareId(jid) {
    if (!jid || typeof jid !== 'string') return '';
    return jid.trim().split('@')[0].split(':')[0];
}

// Every JID form WhatsApp may give us for the sender (phone JID and/or LID)
function getSenderJids(message, senderId = '') {
    const k = message?.key || {};
    return [...new Set([
        senderId,
        k.participant,
        k.participantAlt,
        k.participantPn,
        k.senderPn,
        message?.participant
    ].map(normalizeJid).filter(Boolean))];
}

// Group status mentions / @group mentions are handled by antigroupmention, not antilink
function isGroupStatusMention(message) {
    const m = message?.message || {};
    return Boolean(
        m.groupStatusMentionMessage ||
        m.extendedTextMessage?.contextInfo?.groupMentions?.length
    );
}

async function isGroupAdminSender(sock, chatId, candidateJid, explicitAdmin = false, extraJids = []) {
    if (explicitAdmin) return true;
    if (!String(chatId).endsWith('@g.us')) return false;

    const candidates = [...new Set([candidateJid, ...extraJids].map(normalizeJid).filter(Boolean))];
    const bareIds = [...new Set(candidates.map(extractBareId).filter(Boolean))];
    if (!bareIds.length) return false;

    for (const target of candidates) {
        try {
            const adminCheck = await isAdmin(sock, chatId, target);
            if (adminCheck?.isSenderAdmin) return true;
        } catch (_) {}
    }

    if (typeof sock?.groupMetadata === 'function') {
        try {
            const meta = await sock.groupMetadata(chatId);
            const participants = Array.isArray(meta?.participants) ? meta.participants : [];
            for (const p of participants) {
                if (!p?.admin) continue; // 'admin' or 'superadmin'

                // check phone JID AND LID forms of this participant
                const ids = [p?.id, p?.jid, p?.lid, p?.phoneNumber, p?.phone_number]
                    .map(extractBareId)
                    .filter(Boolean);
                if (ids.some((id) => bareIds.includes(id))) return true;
            }
        } catch (_) {}
    }

    return false;
}

async function resolveAntilinkConfig(chatId) {
    try {
        const cfg = await getAntilink(chatId, 'on');
        if (cfg && typeof cfg === 'object') {
            return {
                enabled: Boolean(cfg.enabled),
                action: cfg.action || 'delete',
                mode: cfg.mode || 'allLinks',
                muteMinutes: Number(cfg.muteMinutes) > 0 ? Number(cfg.muteMinutes) : 10
            };
        }
        if (typeof cfg === 'string') {
            return {
                enabled: cfg !== 'off',
                action: 'delete',
                mode: cfg,
                muteMinutes: 10
            };
        }
    } catch (_) {}

    return { enabled: false, action: 'delete', mode: 'off', muteMinutes: 10 };
}

function isLinkMatched(text, mode = 'allLinks') {
    if (!text || typeof text !== 'string') return false;

    if (mode === 'whatsappGroup') {
        return LINK_PATTERNS.whatsappGroup.test(text);
    }
    if (mode === 'whatsappChannel') {
        return LINK_PATTERNS.whatsappChannel.test(text);
    }
    if (mode === 'telegram') {
        return LINK_PATTERNS.telegram.test(text);
    }

    return LINK_PATTERNS.allLinks.test(text) || containsAnyLink(text);
}

// --- Autodelete Function For Any Detected Link ---
async function autoDeleteLink(sock, chatId, message, userMessage = '', senderId = '', isSenderAdmin = false) {
    try {
        if (!sock || !chatId || !message?.key) return false;
        if (message.key.fromMe || message.message?.protocolMessage) return false;

        // Status/group mentions belong to antigroupmention
        if (isGroupStatusMention(message)) return false;

        // Group admins are always allowed to send links
        if (String(chatId).endsWith('@g.us')) {
            const allSenderJids = getSenderJids(message, senderId);
            const [first, ...others] = allSenderJids;
            if (await isGroupAdminSender(sock, chatId, first, Boolean(isSenderAdmin), others)) return false;
        }

        const textToCheck = extractTextFromMessage(message, userMessage);
        if (!textToCheck) return false;

        const hasLink = LINK_PATTERNS.allLinks.test(textToCheck) || containsAnyLink(textToCheck);
        if (!hasLink) return false;

        const targetId = message.key.id;
        const participant = normalizeJid(
            senderId || message.key.participant || message.participant || (String(chatId).endsWith('@g.us') ? '' : chatId)
        );

        await sock.sendMessage(chatId, {
            delete: {
                remoteJid: chatId,
                fromMe: false,
                id: targetId,
                ...(participant ? { participant } : {})
            }
        });

        return true;
    } catch (error) {
        console.error('[ANTILINK] Autodelete failed:', error?.message || error);
        return false;
    }
}

async function applyUserMute(sock, chatId, targetJid, originalMessage, muteMinutes = 10) {
    const mins = Math.min(Math.max(1, Number(muteMinutes) || 10), 1440);
    if (timeoutCommandFn && targetJid) {
        const syntheticMsg = {
            ...originalMessage,
            message: {
                extendedTextMessage: {
                    text: `.timeout @${targetJid.split('@')[0]} ${mins}`,
                    contextInfo: {
                        mentionedJid: [targetJid],
                        participant: targetJid
                    }
                }
            }
        };
        await timeoutCommandFn(sock, chatId, syntheticMsg, [String(mins)]);
        return mins;
    }
    return mins;
}

// --- Antilink Command Handler ---
async function handleAntilinkCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const prefix = settings.prefix || '.';

    try {
        if (!sock || !chatId || !message?.key) return;

        const effectiveSender = normalizeJid(
            senderId || message?.key?.participant || message?.participant || ''
        );
        const senderAdmin = await isGroupAdminSender(
            sock,
            chatId,
            effectiveSender,
            Boolean(isSenderAdmin),
            getSenderJids(message, senderId)
        );

        if (!senderAdmin) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAntilinkBanner([
                        '🚫 𝐀𝐝𝐦𝐢𝐧 𝐎𝐧𝐥𝐲',
                        '𝐅𝐨𝐫 𝐆𝐫𝐨𝐮𝐩 𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐧𝐥𝐲!'
                    ], '⚠️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                },
                { quoted: message }
            );
            return;
        }

        const rawText = extractTextFromMessage(message, userMessage);
        const cleanedArgs = rawText
            .replace(/^[.!#/\\]?antilink\b/i, '')
            .trim()
            .toLowerCase()
            .split(/\s+/)
            .filter(Boolean);

        const action = cleanedArgs[0];

        if (!action) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAntilinkBanner([
                        '𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊 𝐒𝐄𝐓𝐔𝐏',
                        '',
                        `• *${prefix}antilink on*`,
                        `• *${prefix}antilink set delete | kick | warn | mute [mins]*`,
                        `• *${prefix}antilink get*`,
                        `• *${prefix}antilink off*`,
                        '',
                        `𝐁𝐲 : ${botName}`
                    ], '🛡️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊 𝐒𝐄𝐓𝐔𝐏')
                },
                { quoted: message }
            );
            return;
        }

        switch (action) {
            case 'on': {
                const existingConfig = await resolveAntilinkConfig(chatId);
                if (existingConfig.enabled) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAntilinkBanner([
                                '🛡️ 𝐀𝐧𝐭𝐢𝐥𝐢𝐧𝐤 𝐢𝐬 𝐚𝐥𝐫𝐞𝐚𝐝𝐲 𝐎𝐍.'
                            ], '🛡️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊')
                        },
                        { quoted: message }
                    );
                    return;
                }

                const result = await setAntilink(chatId, 'on', 'delete');
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAntilinkBanner([
                            result ? '✅ 𝐀𝐧𝐭𝐢𝐥𝐢𝐧𝐤 𝐡𝐚𝐬 𝐛𝐞𝐞𝐧 𝐭𝐮𝐫𝐧𝐞𝐝 𝐎𝐍.' : '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐭𝐮𝐫𝐧 𝐨𝐧 𝐀𝐧𝐭𝐢𝐥𝐢𝐧𝐤.'
                        ], '🛡️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊')
                    },
                    { quoted: message }
                );
                break;
            }

            case 'off': {
                await removeAntilink(chatId, 'on');
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAntilinkBanner([
                            '⭕ 𝐀𝐧𝐭𝐢𝐥𝐢𝐧𝐤 𝐡𝐚𝐬 𝐛𝐞𝐞𝐧 𝐭𝐮𝐫𝐧𝐞𝐝 𝐎𝐅𝐅.'
                        ], '🛡️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊')
                    },
                    { quoted: message }
                );
                break;
            }

            case 'set': {
                if (cleanedArgs.length < 2) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAntilinkBanner([
                                '⚠️ 𝐌𝐢𝐬𝐬𝐢𝐧𝐠 𝐀𝐜𝐭𝐢𝐨𝐧',
                                `𝐏𝐥𝐞𝐚𝐬𝐞 𝐬𝐩𝐞𝐜𝐢𝐟𝐲 : *${prefix}antilink set delete | kick | warn | mute [mins]*`
                            ], '⚠️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊 𝐔𝐒𝐀𝐆𝐄')
                        },
                        { quoted: message }
                    );
                    return;
                }

                const setAction = cleanedArgs[1];
                if (!['delete', 'kick', 'warn', 'mute'].includes(setAction)) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAntilinkBanner([
                                '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐀𝐜𝐭𝐢𝐨𝐧',
                                '𝐂𝐡𝐨𝐨𝐬𝐞 : *delete*, *kick*, *warn*, 𝐨𝐫 *mute*.'
                            ], '⚠️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊 𝐔𝐒𝐀𝐆𝐄')
                        },
                        { quoted: message }
                    );
                    return;
                }

                const parsedMins = Number(cleanedArgs[2]);
                const muteMinutes = setAction === 'mute' && Number.isFinite(parsedMins) && parsedMins > 0
                    ? Math.min(Math.max(1, Math.floor(parsedMins)), 1440)
                    : 10;

                const setResult = await setAntilink(chatId, 'on', setAction);
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAntilinkBanner([
                            setResult
                                ? (setAction === 'mute'
                                    ? `✅ 𝐀𝐧𝐭𝐢𝐥𝐢𝐧𝐤 𝐚𝐜𝐭𝐢𝐨𝐧 𝐬𝐞𝐭 𝐭𝐨 *mute* (${muteMinutes}m).`
                                    : `✅ 𝐀𝐧𝐭𝐢𝐥𝐢𝐧𝐤 𝐚𝐜𝐭𝐢𝐨𝐧 𝐬𝐞𝐭 𝐭𝐨 *${setAction}*.`)
                                : '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐬𝐞𝐭 𝐀𝐧𝐭𝐢𝐥𝐢𝐧𝐤 𝐚𝐜𝐭𝐢𝐨𝐧.'
                        ], '🛡️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊')
                    },
                    { quoted: message }
                );
                break;
            }

            case 'get': {
                const config = await resolveAntilinkConfig(chatId);
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAntilinkBanner([
                            `𝐒𝐭𝐚𝐭𝐮𝐬 : ${config.enabled ? '𝐎𝐍' : '𝐎𝐅𝐅'}`,
                            `𝐀𝐜𝐭𝐢𝐨𝐧 : ${config.enabled ? config.action.toUpperCase() : '𝐍𝐎𝐓 𝐒𝐄𝐓'}`
                        ], '🛡️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊 𝐂𝐎𝐍𝐅𝐈𝐆')
                    },
                    { quoted: message }
                );
                break;
            }

            default: {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAntilinkBanner([
                            `⚠️ 𝐔𝐬𝐞 *${prefix}antilink* 𝐟𝐨𝐫 𝐮𝐬𝐚𝐠𝐞.`
                        ], '⚠️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊 𝐔𝐒𝐀𝐆𝐄')
                    },
                    { quoted: message }
                );
            }
        }
    } catch (error) {
        console.error('[ANTILINK] Command error:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAntilinkBanner([
                        '❌ 𝐀𝐧𝐭𝐢𝐥𝐢𝐧𝐤 𝐄𝐫𝐫𝐨𝐫',
                        '𝐄𝐫𝐫𝐨𝐫 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐚𝐧𝐭𝐢𝐥𝐢𝐧𝐤 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                    ], '⚠️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (_) {}
    }
}

// --- Group Link Detection & Enforcement ---
async function handleLinkDetection(sock, chatId, message, userMessage, senderId, isSenderAdmin = false) {
    try {
        if (!sock || !chatId || !message?.key) return;
        if (message.key.fromMe || message.message?.protocolMessage) return;

        // Group status mentions are handled by antigroupmention (no antilink warning)
        if (isGroupStatusMention(message)) return;

        const senderJids = getSenderJids(message, senderId);
        const effectiveSender = normalizeJid(
            senderId || senderJids[0] || message?.key?.participant || message?.participant || ''
        );

        // Group admins are always allowed to post links without deletion
        const adminExempt = await isGroupAdminSender(
            sock,
            chatId,
            effectiveSender,
            Boolean(isSenderAdmin),
            senderJids
        );
        if (adminExempt) return;

        const config = await resolveAntilinkConfig(chatId);
        if (!config.enabled || config.mode === 'off') return;

        const textToCheck = extractTextFromMessage(message, userMessage);
        if (!textToCheck) return;

        const matched = isLinkMatched(textToCheck, config.mode);
        if (!matched) return;

        // Always autodelete the offending link message first (passing adminExempt & senderId)
        const deleted = await autoDeleteLink(sock, chatId, message, textToCheck, effectiveSender, adminExempt);
        if (!deleted) return;

        const userTag = effectiveSender ? effectiveSender.split('@')[0] : 'user';
        const mentions = effectiveSender ? [effectiveSender] : [];

        if (config.action === 'kick' && String(chatId).endsWith('@g.us') && effectiveSender) {
            try {
                await sock.groupParticipantsUpdate(chatId, [effectiveSender], 'remove');
            } catch (_) {}

            await sock.sendMessage(
                chatId,
                {
                    text: formatAntilinkBanner([
                        `🚫 @${userTag} 𝐰𝐚𝐬 𝐫𝐞𝐦𝐨𝐯𝐞𝐝 𝐟𝐨𝐫 𝐩𝐨𝐬𝐭𝐢𝐧𝐠 𝐚 𝐥𝐢𝐧𝐤.`
                    ], '🛡️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊 𝐊𝐈𝐂𝐊'),
                    mentions
                }
            );
            return;
        }

        if (config.action === 'mute' && String(chatId).endsWith('@g.us') && effectiveSender) {
            const mins = await applyUserMute(sock, chatId, effectiveSender, message, config.muteMinutes);
            await sock.sendMessage(
                chatId,
                {
                    text: formatAntilinkBanner([
                        `🔇 @${userTag} 𝐰𝐚𝐬 𝐦𝐮𝐭𝐞𝐝 𝐟𝐨𝐫 ${mins}m 𝐟𝐨𝐫 𝐩𝐨𝐬𝐭𝐢𝐧𝐠 𝐚 𝐥𝐢𝐧𝐤.`
                    ], '🛡️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊 𝐌𝐔𝐓𝐄'),
                    mentions
                }
            );
            return;
        }

        await sock.sendMessage(
            chatId,
            {
                text: formatAntilinkBanner([
                    `⚠️ 𝐖𝐚𝐫𝐧𝐢𝐧𝐠! @${userTag}, 𝐩𝐨𝐬𝐭𝐢𝐧𝐠 𝐥𝐢𝐧𝐤𝐬 𝐢𝐬 𝐧𝐨𝐭 𝐚𝐥𝐥𝐨𝐰𝐞𝐝.`
                ], '🛡️ 𝐀𝐍𝐓𝐈𝐋𝐈𝐍𝐊 𝐖𝐀𝐑𝐍𝐈𝐍𝐆'),
                mentions
            }
        );
    } catch (error) {
        console.error('[ANTILINK] Detection error:', error?.message || error);
    }
}

module.exports = {
    handleAntilinkCommand,
    handleLinkDetection,
    autoDeleteLink,
    isGroupAdminSender
};
