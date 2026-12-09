/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/delete.js
 * Description : Deletes exact counts or all messages from a target user or
 *               recent group messages, provides strict all-link detection for
 *               antilink, and formats notices in TRESFOR-XD banner style.
 * ============================================================================ */

const isAdmin = require('../lib/isAdmin');
const store = require('../lib/lightweight_store');
const settings = require('../settings');

const DELETE_DELAY_MS = 250;
const MAX_DELETE_COUNT = 200;

function formatDeleteBanner(lines, headerTag = '🗑️ 𝐃𝐄𝐋𝐄𝐓𝐄 𝐌𝐄𝐒𝐒𝐀𝐆𝐄𝐒') {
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

function resolveJid(raw) {
    if (!raw) return '';
    if (typeof raw === 'string') return raw.trim();
    if (typeof raw === 'object') {
        return String(raw.id || raw.jid || raw.lid || raw.phoneNumber || '').trim();
    }
    return String(raw).trim();
}

function extractUserNumber(jid) {
    const clean = resolveJid(jid);
    if (!clean) return '';
    const beforeAt = clean.includes('@') ? clean.split('@')[0] : clean;
    return beforeAt.includes(':') ? beforeAt.split(':')[0] : beforeAt;
}

function sameParticipant(jidA, jidB) {
    const cleanA = resolveJid(jidA);
    const cleanB = resolveJid(jidB);
    if (!cleanA || !cleanB) return false;
    if (cleanA === cleanB) return true;
    const numA = extractUserNumber(cleanA);
    const numB = extractUserNumber(cleanB);
    return Boolean(numA && numB && numA === numB);
}

function extractMessageText(msgObj) {
    if (!msgObj || typeof msgObj !== 'object') return '';
    const m = msgObj.message || msgObj;
    const parts = [
        m.conversation,
        m.extendedTextMessage?.text,
        m.extendedTextMessage?.matchedText,
        m.extendedTextMessage?.canonicalUrl,
        m.extendedTextMessage?.title,
        m.extendedTextMessage?.description,
        m.imageMessage?.caption,
        m.videoMessage?.caption,
        m.documentMessage?.caption,
        m.buttonsResponseMessage?.selectedDisplayText,
        m.templateButtonReplyMessage?.selectedDisplayText,
        m.listResponseMessage?.title,
        m.ephemeralMessage?.message ? extractMessageText(m.ephemeralMessage.message) : '',
        m.viewOnceMessage?.message ? extractMessageText(m.viewOnceMessage.message) : '',
        m.viewOnceMessageV2?.message ? extractMessageText(m.viewOnceMessageV2.message) : ''
    ];
    return parts.filter((p) => typeof p === 'string' && p.trim()).join(' ');
}

// --- Strict Link Detector For Antilink ---
function containsAnyLink(input) {
    const raw = typeof input === 'string' ? input : extractMessageText(input);
    if (!raw || typeof raw !== 'string') return false;

    const normalized = raw
        .replace(/\[\.\s*\]|\(\s*dot\s*\)|\{\s*dot\s*\}|\s+dot\s+/gi, '.')
        .replace(/https?\s*:\s*\/\s*\/\s*/gi, (match) => match.replace(/\s+/g, ''));

    // Explicit scheme, www., or known messaging/shortener/social URLs
    if (/(?:https?:\/\/|ftp:\/\/|www\.)\S+/i.test(normalized)) {
        return true;
    }

    if (/(?:chat\.whatsapp\.com|wa\.me|t\.me|telegram\.me|telegram\.dog|discord\.gg|discord\.com\/invite|vm\.tiktok\.com|vt\.tiktok\.com|youtu\.be|fb\.watch)\/[a-zA-Z0-9._-]+/i.test(normalized)) {
        return true;
    }

    // Bare domain names (e.g. example.com, sub.domain.co.uk/path, site.xyz)
    const domainPattern = /(?:^|[\s([<"'`])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|net|org|edu|gov|mil|int|io|co|ai|app|dev|me|gg|tv|cc|xyz|info|biz|online|site|store|top|live|link|click|club|pro|tech|uk|us|ca|au|de|fr|in|za|zm|ng|ke|gh|tz|rw|ug)(?:[/:?#][^\s)\]>]*)?/i;
    return domainPattern.test(normalized);
}

// --- Autodelete Helper For Antilink Module ---
async function antilinkAutoDelete(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return false;
    if (message.key.fromMe || message.message?.protocolMessage) return false;

    const fullText = extractMessageText(message);
    if (!containsAnyLink(fullText)) return false;

    const participant = resolveJid(
        message.key.participant || message.participant || (String(chatId).endsWith('@g.us') ? '' : chatId)
    );

    await sock.sendMessage(chatId, {
        delete: {
            remoteJid: chatId,
            fromMe: false,
            id: message.key.id,
            ...(participant ? { participant } : {})
        }
    });

    return true;
}

function parseDeleteDirective(parts) {
    let deleteAll = false;
    let countArg = null;

    for (let i = 1; i < parts.length; i++) {
        const token = parts[i];
        if (!token || token.startsWith('@')) continue;
        const lower = token.toLowerCase();

        if (lower === 'all' || lower === '*') {
            deleteAll = true;
            continue;
        }

        if (/^\d+$/.test(token)) {
            const parsed = parseInt(token, 10);
            if (!Number.isNaN(parsed) && parsed > 0) {
                countArg = Math.min(parsed, MAX_DELETE_COUNT);
            }
        }
    }

    return { deleteAll, countArg };
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- Main Delete Command Handler ---
async function deleteCommand(sock, chatId, message, senderId) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        if (!String(chatId).endsWith('@g.us')) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatDeleteBanner([
                        '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩𝐬.'
                    ], '⚠️ 𝐃𝐄𝐋𝐄𝐓𝐄 𝐈𝐍𝐅𝐎')
                },
                { quoted: message }
            );
            return;
        }

        const effectiveSender = resolveJid(
            senderId || message?.key?.participant || message?.participant || ''
        );
        const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, effectiveSender);

        if (!isBotAdmin) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatDeleteBanner([
                        '⚠️ 𝐁𝐨𝐭 𝐀𝐝𝐦𝐢𝐧 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                        '𝐈 𝐧𝐞𝐞𝐝 𝐭𝐨 𝐛𝐞 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐭𝐨 𝐝𝐞𝐥𝐞𝐭𝐞 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬.'
                    ], '⚠️ 𝐃𝐄𝐋𝐄𝐓𝐄 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                },
                { quoted: message }
            );
            return;
        }

        if (!isSenderAdmin) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatDeleteBanner([
                        '🚫 𝐀𝐝𝐦𝐢𝐧 𝐎𝐧𝐥𝐲',
                        '𝐎𝐧𝐥𝐲 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐞 *.𝐝𝐞𝐥𝐞𝐭𝐞* 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                    ], '⚠️ 𝐃𝐄𝐋𝐄𝐓𝐄 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                },
                { quoted: message }
            );
            return;
        }

        const rawText = extractMessageText(message);
        const parts = rawText.trim().split(/\s+/).filter(Boolean);
        let { deleteAll, countArg } = parseDeleteDirective(parts);

        const ctxInfo =
            message.message?.extendedTextMessage?.contextInfo ||
            message.message?.imageMessage?.contextInfo ||
            message.message?.videoMessage?.contextInfo ||
            {};
        const repliedParticipant = resolveJid(ctxInfo.participant || '');
        const mentioned = Array.isArray(ctxInfo.mentionedJid) && ctxInfo.mentionedJid.length > 0
            ? resolveJid(ctxInfo.mentionedJid[0])
            : '';

        if (!deleteAll && countArg === null && (repliedParticipant || mentioned)) {
            countArg = 1;
        } else if (!deleteAll && countArg === null && !repliedParticipant && !mentioned) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatDeleteBanner([
                        '❌ 𝐒𝐩𝐞𝐜𝐢𝐟𝐲 𝐚 𝐜𝐨𝐮𝐧𝐭 𝐨𝐫 *𝐚𝐥𝐥*.',
                        '',
                        '𝐔𝐬𝐚𝐠𝐞 :',
                        '• *.𝐝𝐞𝐥 𝟓* — 𝐃𝐞𝐥𝐞𝐭𝐞 𝐥𝐚𝐬𝐭 𝟓 𝐠𝐫𝐨𝐮𝐩 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬',
                        '• *.𝐝𝐞𝐥 𝟑 @𝐮𝐬𝐞𝐫* — 𝐃𝐞𝐥𝐞𝐭𝐞 𝐥𝐚𝐬𝐭 𝟑 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬 𝐟𝐫𝐨𝐦 @𝐮𝐬𝐞𝐫',
                        '• *.𝐝𝐞𝐥 𝐚𝐥𝐥 @𝐮𝐬𝐞𝐫* — 𝐃𝐞𝐥𝐞𝐭𝐞 𝐚𝐥𝐥 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬 𝐟𝐫𝐨𝐦 @𝐮𝐬𝐞𝐫',
                        '• *.𝐝𝐞𝐥 𝐚𝐥𝐥* (𝐫𝐞𝐩𝐥𝐲) — 𝐃𝐞𝐥𝐞𝐭𝐞 𝐚𝐥𝐥 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬 𝐟𝐫𝐨𝐦 𝐫𝐞𝐩𝐥𝐢𝐞𝐝 𝐮𝐬𝐞𝐫',
                        '',
                        `𝐁𝐲 : ${botName}`
                    ], '⚠️ 𝐃𝐄𝐋𝐄𝐓𝐄 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        let targetUser = '';
        let repliedMsgId = '';
        let deleteGroupMessages = false;

        if (repliedParticipant) {
            targetUser = repliedParticipant;
            repliedMsgId = ctxInfo.stanzaId ? String(ctxInfo.stanzaId).trim() : '';
        } else if (mentioned) {
            targetUser = mentioned;
        } else {
            deleteGroupMessages = true;
        }

        const chatMessages = Array.isArray(store?.messages?.[chatId]) ? store.messages[chatId] : [];
        const toDelete = [];
        const seenIds = new Set();

        if (deleteGroupMessages) {
            const limit = deleteAll ? MAX_DELETE_COUNT : countArg;
            for (let i = chatMessages.length - 1; i >= 0 && toDelete.length < limit; i--) {
                const m = chatMessages[i];
                const msgId = m?.key?.id;
                if (!msgId || seenIds.has(msgId)) continue;

                if (
                    !m.message?.protocolMessage &&
                    !m.key?.fromMe &&
                    msgId !== message.key.id
                ) {
                    toDelete.push(m);
                    seenIds.add(msgId);
                }
            }
        } else {
            // If replying to a specific message, delete that replied message first
            if (repliedMsgId) {
                const repliedInStore = chatMessages.find((m) => {
                    const mPart = resolveJid(m?.key?.participant || m?.key?.remoteJid);
                    return m?.key?.id === repliedMsgId && sameParticipant(mPart, targetUser);
                });

                if (repliedInStore?.key?.id) {
                    toDelete.push(repliedInStore);
                    seenIds.add(repliedInStore.key.id);
                    if (!deleteAll) {
                        countArg = Math.max(0, countArg - 1);
                    }
                } else {
                    try {
                        await sock.sendMessage(chatId, {
                            delete: {
                                remoteJid: chatId,
                                fromMe: false,
                                id: repliedMsgId,
                                participant: targetUser
                            }
                        });
                        seenIds.add(repliedMsgId);
                        if (!deleteAll) {
                            countArg = Math.max(0, countArg - 1);
                        }
                    } catch (_) {}
                }
            }

            // Collect exact countArg messages (or all matching messages when deleteAll is true)
            for (let i = chatMessages.length - 1; i >= 0; i--) {
                if (!deleteAll && toDelete.length >= countArg) break;

                const m = chatMessages[i];
                const msgId = m?.key?.id;
                if (!msgId || seenIds.has(msgId) || msgId === message.key.id) continue;

                const participant = resolveJid(m?.key?.participant || m?.key?.remoteJid);
                if (sameParticipant(participant, targetUser) && !m.message?.protocolMessage) {
                    toDelete.push(m);
                    seenIds.add(msgId);
                }
            }
        }

        if (toDelete.length === 0) {
            const emptyLine = deleteGroupMessages
                ? '𝐍𝐨 𝐫𝐞𝐜𝐞𝐧𝐭 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬 𝐟𝐨𝐮𝐧𝐝 𝐢𝐧 𝐭𝐡𝐞 𝐠𝐫𝐨𝐮𝐩 𝐭𝐨 𝐝𝐞𝐥𝐞𝐭𝐞.'
                : '𝐍𝐨 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬 𝐟𝐨𝐮𝐧𝐝 𝐟𝐨𝐫 𝐭𝐡𝐞 𝐭𝐚𝐫𝐠𝐞𝐭 𝐮𝐬𝐞𝐫 𝐢𝐧 𝐬𝐭𝐨𝐫𝐞.';

            await sock.sendMessage(
                chatId,
                {
                    text: formatDeleteBanner([
                        'ℹ️ 𝐍𝐨𝐭𝐡𝐢𝐧𝐠 𝐓𝐨 𝐃𝐞𝐥𝐞𝐭𝐞',
                        emptyLine
                    ], '⚠️ 𝐃𝐄𝐋𝐄𝐓𝐄 𝐑𝐄𝐒𝐔𝐋𝐓')
                },
                { quoted: message }
            );
            return;
        }

        let deletedCount = 0;
        for (const m of toDelete) {
            try {
                const msgParticipant = deleteGroupMessages
                    ? resolveJid(m?.key?.participant || m?.key?.remoteJid)
                    : resolveJid(m?.key?.participant || targetUser);

                await sock.sendMessage(chatId, {
                    delete: {
                        remoteJid: chatId,
                        fromMe: Boolean(m?.key?.fromMe),
                        id: m.key.id,
                        ...(msgParticipant ? { participant: msgParticipant } : {})
                    }
                });
                deletedCount += 1;
                await sleep(DELETE_DELAY_MS);
            } catch (_) {
                // Continue deleting remaining messages
            }
        }

        if (deletedCount === 0 && !repliedMsgId) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatDeleteBanner([
                        '❌ 𝐃𝐞𝐥𝐞𝐭𝐞 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐝𝐞𝐥𝐞𝐭𝐞 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬.'
                    ], '⚠️ 𝐃𝐄𝐋𝐄𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        }
    } catch (err) {
        console.error('[DELETE] Error in deleteCommand:', err?.message || err);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatDeleteBanner([
                        '❌ 𝐃𝐞𝐥𝐞𝐭𝐞 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐝𝐞𝐥𝐞𝐭𝐞 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬.'
                    ], '⚠️ 𝐃𝐄𝐋𝐄𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[DELETE] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = deleteCommand;
module.exports.deleteCommand = deleteCommand;
module.exports.containsAnyLink = containsAnyLink;
module.exports.antilinkAutoDelete = antilinkAutoDelete;
