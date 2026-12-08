const { handleWelcome } = require('../lib/welcome');
const { isWelcomeOn, getWelcome } = require('../lib/index');
const { channelInfo } = require('../lib/messageConfig');
const fetch = require('node-fetch');
const fs = require('fs');
const path = require('path');

const SPICY_LINES = [
    "𝐍𝐞𝐰 𝐞𝐧𝐞𝐫𝐠𝐲 𝐣𝐮𝐬𝐭 𝐞𝐧𝐭𝐞𝐫𝐞𝐝 — 𝐭𝐫𝐲 𝐭𝐨 𝐤𝐞𝐞𝐩 𝐮𝐩. 🔥",
    "𝐖𝐞𝐥𝐜𝐨𝐦𝐞 𝐢𝐧, 𝐧𝐞𝐰 𝐜𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫. 𝐃𝐨𝐧'𝐭 𝐦𝐚𝐤𝐞 𝐢𝐭 𝐛𝐨𝐫𝐢𝐧𝐠. 🌶️",
    "𝐀𝐧𝐨𝐭𝐡𝐞𝐫 𝐨𝐧𝐞 𝐚𝐫𝐫𝐢𝐯𝐞𝐝. 𝐁𝐫𝐢𝐧𝐠 𝐯𝐢𝐛𝐞𝐬 𝐨𝐫 𝐠𝐞𝐭 𝐫𝐨𝐚𝐬𝐭𝐞𝐝. 😈",
    "𝐅𝐫𝐞𝐬𝐡 𝐟𝐚𝐜𝐞 𝐨𝐧 𝐭𝐡𝐞 𝐛𝐨𝐚𝐫𝐝 — 𝐦𝐚𝐤𝐞 𝐲𝐨𝐮𝐫 𝐞𝐧𝐭𝐫𝐚𝐧𝐜𝐞 𝐜𝐨𝐮𝐧𝐭. ⚡"
];

function formatWelcomeBanner({ mentionTag, displayName, groupName, memberCount, timeString, groupDesc, spicyLine }) {
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐖𝐞𝐥𝐜𝐨𝐦𝐞  : ${mentionTag} (${displayName}) 👋
✩ 𝐆𝐫𝐨𝐮𝐩    : ${groupName}
✩ 𝐌𝐞𝐦𝐛𝐞𝐫𝐬  : #${memberCount}
✩ 𝐓𝐢𝐦𝐞     : ${timeString} ⏰
✩ 𝐕𝐢𝐛𝐞     : ${spicyLine}

✩ 𝐃𝐞𝐬𝐜𝐫𝐢𝐩𝐭𝐢𝐨𝐧 :
${groupDesc}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function formatSimpleBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function isGenericDefaultWelcome(customMessage) {
    if (!customMessage) return true;
    const normalized = customMessage.trim().toLowerCase();
    return normalized === 'welcome {user} to {group}! 🎉' || normalized === 'welcome {user} to {group}!';
}

function buildWelcomeImageUrls({ displayName, groupName, memberCount, profilePicUrl }) {
    const encUser = encodeURIComponent(displayName);
    const encGroup = encodeURIComponent(groupName);
    const encAvatar = encodeURIComponent(profilePicUrl);
    const encCount = encodeURIComponent(memberCount);

    return [
        `https://api.some-random-api.com/welcome/img/2/gaming3?type=join&textcolor=cyan&username=${encUser}&guildName=${encGroup}&memberCount=${encCount}&avatar=${encAvatar}`,
        `https://popcat.xyz/api/welcomecard?background=https://i.ibb.co/4g5wJ2F/neon-grid.jpg&text1=${encUser}&text2=${encGroup}&text3=Member%20%23${encCount}&avatar=${encAvatar}`,
        profilePicUrl
    ];
}

async function fetchValidImageBuffer(urls) {
    for (const url of urls) {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 8000);

            const response = await fetch(url, { signal: controller.signal });
            clearTimeout(timeout);

            if (!response.ok) continue;

            const contentType = (response.headers.get('content-type') || '').toLowerCase();
            if (!contentType.startsWith('image/')) continue;

            const arrayBuffer = await response.arrayBuffer();
            const buffer = Buffer.from(arrayBuffer);

            // Ensure it is a non-trivial image buffer (not empty or a tiny error GIF/HTML)
            if (buffer.length > 512) {
                return buffer;
            }
        } catch (_) {
            // Try next URL
        }
    }

    // Local fallback image if present in ../assets
    const localFallback = path.join(__dirname, '../assets/bot_image.jpg');
    if (fs.existsSync(localFallback)) {
        const buf = fs.readFileSync(localFallback);
        if (buf.length > 0) return buf;
    }

    return null;
}

async function welcomeCommand(sock, chatId, message, match) {
    if (!chatId.endsWith('@g.us')) {
        await sock.sendMessage(chatId, {
            text: formatSimpleBanner(['𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩𝐬.'])
        });
        return;
    }

    const text = message.message?.conversation ||
        message.message?.extendedTextMessage?.text || '';
    const matchText = text.split(' ').slice(1).join(' ');

    await handleWelcome(sock, chatId, message, matchText);
}

async function handleJoinEvent(sock, id, participants) {
    const isWelcomeEnabled = await isWelcomeOn(id);
    if (!isWelcomeEnabled) return;

    const customMessage = await getWelcome(id);
    const groupMetadata = await sock.groupMetadata(id);
    const groupName = groupMetadata.subject;
    const groupDesc = groupMetadata.desc || 'No description available';
    const memberCount = groupMetadata.participants.length;

    for (const participant of participants) {
        const participantString = typeof participant === 'string'
            ? participant
            : (participant.id || participant.toString());
        const userNumber = participantString.split('@')[0];
        const mentionTag = `@${userNumber}`;

        try {
            let displayName = userNumber;
            try {
                const groupParticipants = groupMetadata.participants || [];
                const userParticipant = groupParticipants.find(p => p.id === participantString);
                if (userParticipant && (userParticipant.name || userParticipant.notify)) {
                    displayName = userParticipant.name || userParticipant.notify;
                } else {
                    const contact = await sock.getBusinessProfile(participantString);
                    if (contact && contact.name) {
                        displayName = contact.name;
                    }
                }
            } catch (_) {
                // Keep phone number fallback
            }

            let finalMessage;
            if (!isGenericDefaultWelcome(customMessage)) {
                finalMessage = customMessage
                    .replace(/{user}/g, mentionTag)
                    .replace(/{name}/g, displayName)
                    .replace(/{group}/g, groupName)
                    .replace(/{members}/g, `#${memberCount}`)
                    .replace(/{description}/g, groupDesc);
            } else {
                const now = new Date();
                const timeString = now.toLocaleString('en-US', {
                    month: '2-digit',
                    day: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: true
                });
                const spicyLine = SPICY_LINES[Math.floor(Math.random() * SPICY_LINES.length)];

                finalMessage = formatWelcomeBanner({
                    mentionTag,
                    displayName,
                    groupName,
                    memberCount,
                    timeString,
                    groupDesc,
                    spicyLine
                });
            }

            let profilePicUrl = 'https://img.pyrocdn.com/dbKUgahg.png';
            try {
                const profilePic = await sock.profilePictureUrl(participantString, 'image');
                if (profilePic) {
                    profilePicUrl = profilePic;
                }
            } catch (_) {
                // Use default avatar
            }

            const imageUrls = buildWelcomeImageUrls({
                displayName,
                groupName,
                memberCount,
                profilePicUrl
            });

            const imageBuffer = await fetchValidImageBuffer(imageUrls);

            if (imageBuffer) {
                await sock.sendMessage(id, {
                    image: imageBuffer,
                    caption: finalMessage,
                    mentions: [participantString],
                    ...channelInfo
                });
            } else {
                await sock.sendMessage(id, {
                    text: finalMessage,
                    mentions: [participantString],
                    ...channelInfo
                });
            }
        } catch (error) {
            console.error('Error sending welcome message:', error);

            const fallbackMessage = formatSimpleBanner([
                `𝐖𝐞𝐥𝐜𝐨𝐦𝐞  : ${mentionTag}`,
                `𝐆𝐫𝐨𝐮𝐩    : ${groupName}`,
                `𝐌𝐞𝐦𝐛𝐞𝐫𝐬  : #${memberCount}`
            ]);

            await sock.sendMessage(id, {
                text: fallbackMessage,
                mentions: [participantString],
                ...channelInfo
            });
        }
    }
}

module.exports = { welcomeCommand, handleJoinEvent };
