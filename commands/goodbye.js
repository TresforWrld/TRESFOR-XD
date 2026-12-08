/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/goodbye.js
 * Description : Handles .goodbye setup and group member leave events with
 *               custom/default messages, goodbye banner cards, and TRESFOR-XD
 *               banner formatting.
 * ============================================================================ */

const { handleGoodbye } = require('../lib/welcome');
const { isGoodByeOn, getGoodbye } = require('../lib/index');
const fetch = require('node-fetch');
const settings = require('../settings');

const DEFAULT_AVATAR_URL = 'https://img.pyrocdn.com/dbKUgahg.png';
const IMAGE_TIMEOUT_MS = 12000;

function formatGoodbyeBanner(lines, headerTag = '👋 𝐆𝐎𝐎𝐃𝐁𝐘𝐄') {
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

function resolveParticipantJid(participant) {
    if (!participant) return '';
    if (typeof participant === 'string') return participant.trim();
    if (typeof participant === 'object') {
        return String(participant.id || participant.jid || participant.lid || participant.toString() || '').trim();
    }
    return String(participant).trim();
}

function extractUserNumber(jid) {
    const clean = resolveParticipantJid(jid);
    if (!clean) return '';
    const beforeAt = clean.includes('@') ? clean.split('@')[0] : clean;
    return beforeAt.includes(':') ? beforeAt.split(':')[0] : beforeAt;
}

function applyGoodbyeTemplate(template, { mentionTag, displayName, groupName, memberCount }) {
    return String(template)
        .replace(/\{user\}/g, mentionTag)
        .replace(/\{name\}/g, displayName)
        .replace(/\{group\}/g, groupName)
        .replace(/\{members\}/g, String(memberCount));
}

async function fetchGoodbyeImageBuffer(apiUrl) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS) : null;

    try {
        const response = await fetch(apiUrl, {
            signal: controller ? controller.signal : undefined,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });
        if (!response.ok) return null;
        const buf = await response.buffer();
        return Buffer.isBuffer(buf) && buf.length > 0 ? buf : null;
    } catch (_) {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

// --- .goodbye Command Handler ---
async function goodbyeCommand(sock, chatId, message, match) {
    try {
        if (!sock || !chatId || !message?.key) return;

        if (!String(chatId).endsWith('@g.us')) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatGoodbyeBanner([
                        '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩𝐬.'
                    ], '⚠️ 𝐆𝐎𝐎𝐃𝐁𝐘𝐄 𝐈𝐍𝐅𝐎')
                },
                { quoted: message }
            );
            return;
        }

        const text =
            message.message?.conversation ||
            message.message?.extendedTextMessage?.text ||
            '';
        const parsedMatch = typeof match === 'string' && match.trim()
            ? match.trim()
            : text.trim().split(/\s+/).slice(1).join(' ').trim();

        await handleGoodbye(sock, chatId, message, parsedMatch);
    } catch (err) {
        console.error('[GOODBYE] Error in goodbyeCommand:', err?.message || err);
    }
}

// --- Group Leave Event Handler ---
async function handleLeaveEvent(sock, id, participants) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !id || !Array.isArray(participants) || participants.length === 0) return;

        const isGoodbyeEnabled = await isGoodByeOn(id);
        if (!isGoodbyeEnabled) return;

        const customMessage = await getGoodbye(id);
        const groupMetadata = await sock.groupMetadata(id);
        const groupName = groupMetadata?.subject || 'Group';
        const groupParticipants = Array.isArray(groupMetadata?.participants) ? groupMetadata.participants : [];
        const memberCount = groupParticipants.length;

        for (const participant of participants) {
            const participantString = resolveParticipantJid(participant);
            if (!participantString) continue;

            const userNumber = extractUserNumber(participantString) || 'member';
            const mentionTag = `@${userNumber}`;

            let displayName = userNumber;
            try {
                const matchedPart = groupParticipants.find((p) => {
                    const pJid = resolveParticipantJid(p?.id || p?.jid || p?.lid);
                    return pJid === participantString || extractUserNumber(pJid) === userNumber;
                });

                if (matchedPart?.name || matchedPart?.notify) {
                    displayName = String(matchedPart.name || matchedPart.notify).trim();
                } else if (typeof sock.getBusinessProfile === 'function') {
                    const contact = await sock.getBusinessProfile(participantString).catch(() => null);
                    if (contact?.name) {
                        displayName = String(contact.name).trim();
                    }
                }
            } catch (_) {
                // Keep numeric fallback silently
            }

            const rawBody = customMessage
                ? applyGoodbyeTemplate(customMessage, { mentionTag, displayName, groupName, memberCount })
                : `${mentionTag} we will never miss you!`;

            const bannerText = formatGoodbyeBanner([
                `𝐌𝐞𝐦𝐛𝐞𝐫 : ${mentionTag} (${displayName})`,
                `𝐆𝐫𝐨𝐮𝐩  : ${groupName}`,
                rawBody,
                '',
                `𝐁𝐲     : ${botName}`
            ], '👋 𝐆𝐎𝐎𝐃𝐁𝐘𝐄');

            let sentWithImage = false;
            try {
                let profilePicUrl = DEFAULT_AVATAR_URL;
                try {
                    const profilePic = await sock.profilePictureUrl(participantString, 'image');
                    if (profilePic) profilePicUrl = profilePic;
                } catch (_) {
                    // Use default avatar silently
                }

                const apiUrl =
                    `https://api.some-random-api.com/welcome/img/2/gaming1` +
                    `?type=leave&textcolor=red` +
                    `&username=${encodeURIComponent(displayName)}` +
                    `&guildName=${encodeURIComponent(groupName)}` +
                    `&memberCount=${encodeURIComponent(memberCount)}` +
                    `&avatar=${encodeURIComponent(profilePicUrl)}`;

                const imageBuffer = await fetchGoodbyeImageBuffer(apiUrl);
                if (imageBuffer) {
                    await sock.sendMessage(id, {
                        image: imageBuffer,
                        caption: bannerText,
                        mentions: [participantString]
                    });
                    sentWithImage = true;
                }
            } catch (_) {
                sentWithImage = false;
            }

            if (!sentWithImage) {
                try {
                    await sock.sendMessage(id, {
                        text: bannerText,
                        mentions: [participantString]
                    });
                } catch (sendErr) {
                    console.error('[GOODBYE] Error sending goodbye message:', sendErr?.message || sendErr);
                    const fallbackMsg = customMessage
                        ? applyGoodbyeTemplate(customMessage, { mentionTag, displayName, groupName, memberCount })
                        : `Goodbye ${mentionTag}! 👋`;

                    await sock.sendMessage(id, {
                        text: formatGoodbyeBanner([fallbackMsg], '👋 𝐆𝐎𝐎𝐃𝐁𝐘𝐄'),
                        mentions: [participantString]
                    }).catch(() => {});
                }
            }
        }
    } catch (error) {
        console.error('[GOODBYE] Error in handleLeaveEvent:', error?.message || error);
    }
}

module.exports = { goodbyeCommand, handleLeaveEvent };
