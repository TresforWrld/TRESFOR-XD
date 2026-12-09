/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/antitag.js
 * Description : Manages group antitag configuration, detects mass/tagall
 *               mentions across text and media captions, enforces delete or
 *               kick actions, and formats banners in TRESFOR-XD style.
 * ============================================================================ */

const { setAntitag, getAntitag, removeAntitag } = require('../lib/index');
const isAdmin = require('../lib/isAdmin');
const settings = require('../settings');

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatAntitagBanner(lines, headerTag = '🛡️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆') {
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

function normalizeJid(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed.includes('@')) return trimmed;
    const [userPart, domainPart] = trimmed.split('@');
    const cleanUser = userPart.includes(':') ? userPart.split(':')[0] : userPart;
    return `${cleanUser}@${domainPart}`;
}

function extractMessageText(message, fallbackText = '') {
    if (typeof fallbackText === 'string' && fallbackText.trim()) {
        return fallbackText.trim();
    }
    const m = message?.message || {};
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
}

function extractContextMentionedJids(message) {
    const m = message?.message || {};
    const ctx =
        m.extendedTextMessage?.contextInfo ||
        m.imageMessage?.contextInfo ||
        m.videoMessage?.contextInfo ||
        {};
    return Array.isArray(ctx.mentionedJid) ? ctx.mentionedJid.filter(Boolean) : [];
}

// --- Antitag Setup Command Handler ---
async function handleAntitagCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const effectiveSender = normalizeJid(
            senderId || message?.key?.participant || message?.participant || ''
        );
        let senderAdmin = Boolean(isSenderAdmin);
        if (!senderAdmin && String(chatId).endsWith('@g.us') && effectiveSender) {
            try {
                const adminCheck = await isAdmin(sock, chatId, effectiveSender);
                senderAdmin = Boolean(adminCheck?.isSenderAdmin);
            } catch (_) {}
        }

        if (!senderAdmin && !message.key.fromMe) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAntitagBanner([
                        '🚫 𝐀𝐝𝐦𝐢𝐧 𝐎𝐧𝐥𝐲',
                        '𝐅𝐨𝐫 𝐆𝐫𝐨𝐮𝐩 𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐧𝐥𝐲!'
                    ], '⚠️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                },
                { quoted: message }
            );
            return;
        }

        const prefix = settings?.prefix || '.';
        const rawText = extractMessageText(message, userMessage);
        const args = rawText
            .replace(/^[.!#/\\]?antitag\b/i, '')
            .trim()
            .toLowerCase()
            .split(/\s+/)
            .filter(Boolean);
        const action = args[0];

        if (!action) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAntitagBanner([
                        '𝐀𝐍𝐓𝐈𝐓𝐀𝐆 𝐒𝐄𝐓𝐔𝐏',
                        '',
                        `• *${prefix}antitag on*`,
                        `• *${prefix}antitag set delete | kick*`,
                        `• *${prefix}antitag get*`,
                        `• *${prefix}antitag off*`,
                        '',
                        `𝐁𝐲 : ${getBrandTitle()}`
                    ], '🛡️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆 𝐒𝐄𝐓𝐔𝐏')
                },
                { quoted: message }
            );
            return;
        }

        switch (action) {
            case 'on': {
                const existingConfig = await getAntitag(chatId, 'on');
                if (existingConfig?.enabled) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAntitagBanner([
                                '🛡️ 𝐀𝐧𝐭𝐢𝐭𝐚𝐠 𝐢𝐬 𝐚𝐥𝐫𝐞𝐚𝐝𝐲 𝐨𝐧.'
                            ], '🛡️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆')
                        },
                        { quoted: message }
                    );
                    return;
                }
                const result = await setAntitag(chatId, 'on', 'delete');
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAntitagBanner([
                            result ? '✅ 𝐀𝐧𝐭𝐢𝐭𝐚𝐠 𝐡𝐚𝐬 𝐛𝐞𝐞𝐧 𝐭𝐮𝐫𝐧𝐞𝐝 𝐎𝐍.' : '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐭𝐮𝐫𝐧 𝐨𝐧 𝐀𝐧𝐭𝐢𝐭𝐚𝐠.'
                        ], '🛡️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆')
                    },
                    { quoted: message }
                );
                break;
            }

            case 'off': {
                await removeAntitag(chatId, 'on');
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAntitagBanner([
                            '⭕ 𝐀𝐧𝐭𝐢𝐭𝐚𝐠 𝐡𝐚𝐬 𝐛𝐞𝐞𝐧 𝐭𝐮𝐫𝐧𝐞𝐝 𝐎𝐅𝐅.'
                        ], '🛡️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆')
                    },
                    { quoted: message }
                );
                break;
            }

            case 'set': {
                if (args.length < 2) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAntitagBanner([
                                '⚠️ 𝐌𝐢𝐬𝐬𝐢𝐧𝐠 𝐀𝐜𝐭𝐢𝐨𝐧',
                                `𝐏𝐥𝐞𝐚𝐬𝐞 𝐬𝐩𝐞𝐜𝐢𝐟𝐲 𝐚𝐧 𝐚𝐜𝐭𝐢𝐨𝐧 : *${prefix}antitag set delete | kick*`
                            ], '⚠️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆 𝐔𝐒𝐀𝐆𝐄')
                        },
                        { quoted: message }
                    );
                    return;
                }
                const setAction = args[1];
                if (!['delete', 'kick'].includes(setAction)) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAntitagBanner([
                                '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐀𝐜𝐭𝐢𝐨𝐧',
                                '𝐂𝐡𝐨𝐨𝐬𝐞 *delete* 𝐨𝐫 *kick*.'
                            ], '⚠️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆 𝐔𝐒𝐀𝐆𝐄')
                        },
                        { quoted: message }
                    );
                    return;
                }
                const setResult = await setAntitag(chatId, 'on', setAction);
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAntitagBanner([
                            setResult
                                ? `✅ 𝐀𝐧𝐭𝐢𝐭𝐚𝐠 𝐚𝐜𝐭𝐢𝐨𝐧 𝐬𝐞𝐭 𝐭𝐨 *${setAction}*.`
                                : '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐬𝐞𝐭 𝐀𝐧𝐭𝐢𝐭𝐚𝐠 𝐚𝐜𝐭𝐢𝐨𝐧.'
                        ], '🛡️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆')
                    },
                    { quoted: message }
                );
                break;
            }

            case 'get': {
                const config = await getAntitag(chatId, 'on');
                const enabled = Boolean(config?.enabled);
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAntitagBanner([
                            '𝐀𝐧𝐭𝐢𝐭𝐚𝐠 𝐂𝐨𝐧𝐟𝐢𝐠𝐮𝐫𝐚𝐭𝐢𝐨𝐧',
                            `𝐒𝐭𝐚𝐭𝐮𝐬 : ${enabled ? '𝐎𝐍' : '𝐎𝐅𝐅'}`,
                            `𝐀𝐜𝐭𝐢𝐨𝐧 : ${config?.action ? String(config.action).toUpperCase() : '𝐍𝐎𝐓 𝐒𝐄𝐓'}`
                        ], '🛡️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆 𝐂𝐎𝐍𝐅𝐈𝐆')
                    },
                    { quoted: message }
                );
                break;
            }

            default: {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAntitagBanner([
                            `⚠️ 𝐔𝐬𝐞 *${prefix}antitag* 𝐟𝐨𝐫 𝐮𝐬𝐚𝐠𝐞.`
                        ], '⚠️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆 𝐔𝐒𝐀𝐆𝐄')
                    },
                    { quoted: message }
                );
            }
        }
    } catch (error) {
        console.error('[ANTITAG] Error in antitag command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAntitagBanner([
                        '❌ 𝐀𝐧𝐭𝐢𝐭𝐚𝐠 𝐄𝐫𝐫𝐨𝐫',
                        '𝐄𝐫𝐫𝐨𝐫 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐚𝐧𝐭𝐢𝐭𝐚𝐠 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                    ], '⚠️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (_) {}
    }
}

// --- Tagall / Mass Mention Detection & Enforcement ---
async function handleTagDetection(sock, chatId, message, senderId) {
    try {
        if (!sock || !chatId || !message?.key) return;
        if (message.key.fromMe || message.message?.protocolMessage) return;
        if (!String(chatId).endsWith('@g.us')) return;

        const antitagSetting = await getAntitag(chatId, 'on');
        if (!antitagSetting || !antitagSetting.enabled) return;

        const participantJid = normalizeJid(
            senderId || message?.key?.participant || message?.participant || ''
        );

        if (participantJid) {
            try {
                const adminStatus = await isAdmin(sock, chatId, participantJid);
                if (adminStatus?.isSenderAdmin) return;
            } catch (_) {}
        }

        const mentionedJids = extractContextMentionedJids(message);
        const messageText = extractMessageText(message);

        const numericMentions = messageText.match(/@\d{10,}/g) || [];
        const uniqueNumericMentions = new Set();
        for (const mention of numericMentions) {
            const numMatch = mention.match(/@(\d+)/);
            if (numMatch) uniqueNumericMentions.add(numMatch[1]);
        }

        const mentionedJidCount = mentionedJids.length;
        const numericMentionCount = uniqueNumericMentions.size;
        const totalMentions = Math.max(mentionedJidCount, numericMentionCount);

        if (totalMentions >= 3) {
            const groupMetadata = await sock.groupMetadata(chatId);
            const participants = Array.isArray(groupMetadata?.participants) ? groupMetadata.participants : [];
            const mentionThreshold = Math.ceil(participants.length * 0.5);

            const hasManyNumericMentions =
                numericMentionCount >= 10 ||
                (numericMentionCount >= 5 && numericMentionCount >= mentionThreshold);

            if (totalMentions >= mentionThreshold || hasManyNumericMentions) {
                const action = antitagSetting.action || 'delete';
                const deletePayload = {
                    delete: {
                        remoteJid: chatId,
                        fromMe: false,
                        id: message.key.id,
                        ...(participantJid ? { participant: participantJid } : {})
                    }
                };

                if (action === 'delete') {
                    await sock.sendMessage(chatId, deletePayload);

                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAntitagBanner([
                                '⚠️ *𝐓𝐚𝐠𝐚𝐥𝐥 𝐃𝐞𝐭𝐞𝐜𝐭𝐞𝐝!*',
                                participantJid ? `𝐔𝐬𝐞𝐫 : @${participantJid.split('@')[0]}` : '𝐌𝐚𝐬𝐬 𝐦𝐞𝐧𝐭𝐢𝐨𝐧𝐬 𝐚𝐫𝐞 𝐧𝐨𝐭 𝐚𝐥𝐥𝐨𝐰𝐞𝐝.'
                            ], '🛡️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆 𝐖𝐀𝐑𝐍𝐈𝐍𝐆'),
                            ...(participantJid ? { mentions: [participantJid] } : {})
                        },
                        { quoted: message }
                    );
                } else if (action === 'kick') {
                    await sock.sendMessage(chatId, deletePayload);

                    if (participantJid) {
                        await sock.groupParticipantsUpdate(chatId, [participantJid], 'remove');
                    }

                    const userTag = participantJid ? `@${participantJid.split('@')[0]}` : 'User';
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAntitagBanner([
                                '🚫 *𝐀𝐧𝐭𝐢𝐭𝐚𝐠 𝐃𝐞𝐭𝐞𝐜𝐭𝐞𝐝!*',
                                `${userTag} 𝐡𝐚𝐬 𝐛𝐞𝐞𝐧 𝐤𝐢𝐜𝐤𝐞𝐝 𝐟𝐨𝐫 𝐭𝐚𝐠𝐠𝐢𝐧𝐠 𝐚𝐥𝐥 𝐦𝐞𝐦𝐛𝐞𝐫𝐬.`
                            ], '🛡️ 𝐀𝐍𝐓𝐈𝐓𝐀𝐆 𝐊𝐈𝐂𝐊'),
                            ...(participantJid ? { mentions: [participantJid] } : {})
                        },
                        { quoted: message }
                    );
                }
            }
        }
    } catch (error) {
        console.error('[ANTITAG] Error in tag detection:', error?.message || error);
    }
}

module.exports = {
    handleAntitagCommand,
    handleTagDetection
};
