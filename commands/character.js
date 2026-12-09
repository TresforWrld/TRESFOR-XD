/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/character.js
 * Description : Generates a playful character trait analysis for a mentioned
 *               or replied user with profile picture fallback and TRESFOR-XD
 *               banner formatting.
 * ============================================================================ */

const settings = require('../settings');

const DEFAULT_AVATAR_URL = 'https://i.imgur.com/2wzGhpF.jpeg';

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
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function resolveTargetUser(message) {
    const m = message?.message || {};
    const ctxInfo =
        m.extendedTextMessage?.contextInfo ||
        m.imageMessage?.contextInfo ||
        m.videoMessage?.contextInfo ||
        {};

    const mentionedList = Array.isArray(ctxInfo.mentionedJid) ? ctxInfo.mentionedJid : [];
    const rawTarget = mentionedList[0] || ctxInfo.participant || '';
    return typeof rawTarget === 'string' ? rawTarget.trim() : '';
}

function extractDisplayNumber(jid) {
    const beforeAt = String(jid || '').split('@')[0] || '';
    return beforeAt.includes(':') ? beforeAt.split(':')[0] : beforeAt;
}

function pickRandomTraits(count = 4) {
    const pool = [...TRAITS];
    const picked = [];
    const targetCount = Math.min(count, pool.length);

    while (picked.length < targetCount && pool.length > 0) {
        const idx = Math.floor(Math.random() * pool.length);
        const [trait] = pool.splice(idx, 1);
        picked.push(trait);
    }

    return picked;
}

// --- Main Command Handler ---
async function characterCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const userToAnalyze = resolveTargetUser(message);

        if (!userToAnalyze) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCharacterBanner([
                        '⚠️ 𝐍𝐨 𝐓𝐚𝐫𝐠𝐞𝐭 𝐒𝐞𝐥𝐞𝐜𝐭𝐞𝐝',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐞𝐧𝐭𝐢𝐨𝐧 𝐬𝐨𝐦𝐞𝐨𝐧𝐞 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐭𝐡𝐞𝐢𝐫 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐭𝐨 𝐚𝐧𝐚𝐥𝐲𝐳𝐞 𝐭𝐡𝐞𝐢𝐫 𝐜𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫!'
                    ], '⚠️ 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        let profilePic = DEFAULT_AVATAR_URL;
        try {
            if (typeof sock.profilePictureUrl === 'function') {
                profilePic = (await sock.profilePictureUrl(userToAnalyze, 'image')) || DEFAULT_AVATAR_URL;
            }
        } catch (_) {
            profilePic = DEFAULT_AVATAR_URL;
        }

        const numTraits = Math.floor(Math.random() * 3) + 3; // 3 to 5 traits
        const selectedTraits = pickRandomTraits(numTraits);
        const traitLines = selectedTraits.map((trait) => {
            const percentage = Math.floor(Math.random() * 41) + 60; // 60% to 100%
            return `• ${trait} : ${percentage}%`;
        });

        const overallRating = Math.floor(Math.random() * 21) + 80; // 80% to 100%
        const targetNumber = extractDisplayNumber(userToAnalyze);
        const brand = getBrandTitle();

        const captionText = formatCharacterBanner([
            `𝐔𝐬𝐞𝐫           : @${targetNumber}`,
            '',
            '✨ 𝐊𝐞𝐲 𝐓𝐫𝐚𝐢𝐭𝐬 :',
            ...traitLines,
            '',
            `🎯 𝐎𝐯𝐞𝐫𝐚𝐥𝐥 𝐑𝐚𝐭𝐢𝐧𝐠 : ${overallRating}%`,
            '𝐍𝐨𝐭𝐞 : 𝐅𝐮𝐧 𝐚𝐧𝐚𝐥𝐲𝐬𝐢𝐬 𝐨𝐧𝐥𝐲 — 𝐣𝐮𝐬𝐭 𝐟𝐨𝐫 𝐞𝐧𝐭𝐞𝐫𝐭𝐚𝐢𝐧𝐦𝐞𝐧𝐭!',
            `𝐁𝐲   : ${brand}`
        ], '🔮 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐀𝐍𝐀𝐋𝐘𝐒𝐈𝐒');

        try {
            await sock.sendMessage(
                chatId,
                {
                    image: { url: profilePic },
                    caption: captionText,
                    mentions: [userToAnalyze]
                },
                { quoted: message }
            );
        } catch (_) {
            await sock.sendMessage(
                chatId,
                {
                    text: captionText,
                    mentions: [userToAnalyze]
                },
                { quoted: message }
            );
        }
    } catch (error) {
        console.error('[CHARACTER] Error in character command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCharacterBanner([
                        '❌ 𝐀𝐧𝐚𝐥𝐲𝐬𝐢𝐬 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐚𝐧𝐚𝐥𝐲𝐳𝐞 𝐜𝐡𝐚𝐫𝐚𝐜𝐭𝐞𝐫! 𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                    ], '⚠️ 𝐂𝐇𝐀𝐑𝐀𝐂𝐓𝐄𝐑 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[CHARACTER] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = characterCommand;
