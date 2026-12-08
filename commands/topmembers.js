const fs = require('fs');
const path = require('path');

const dataDirPath = path.join(__dirname, '..', 'data');
const dataFilePath = path.join(dataDirPath, 'messageCount.json');

function formatTopMembersBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function loadMessageCounts() {
    try {
        if (!fs.existsSync(dataFilePath)) {
            return {};
        }
        const raw = fs.readFileSync(dataFilePath, 'utf8').trim();
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (error) {
        console.error('[TOPMEMBERS] Failed to read messageCount.json:', error?.message || error);
        return {};
    }
}

function saveMessageCounts(messageCounts) {
    try {
        if (!fs.existsSync(dataDirPath)) {
            fs.mkdirSync(dataDirPath, { recursive: true });
        }
        fs.writeFileSync(dataFilePath, JSON.stringify(messageCounts, null, 2), 'utf8');
    } catch (error) {
        console.error('[TOPMEMBERS] Failed to save messageCount.json:', error?.message || error);
    }
}

function incrementMessageCount(groupId, userId) {
    if (!groupId || !userId) return;

    const messageCounts = loadMessageCounts();

    if (!messageCounts[groupId] || typeof messageCounts[groupId] !== 'object') {
        messageCounts[groupId] = {};
    }

    const current = Number(messageCounts[groupId][userId] || 0);
    messageCounts[groupId][userId] = current + 1;

    saveMessageCounts(messageCounts);
}

async function resolveMemberJid(sock, chatId, userId) {
    if (!userId) return userId;
    if (userId.endsWith('@s.whatsapp.net')) return userId;

    try {
        if (chatId && chatId.endsWith('@g.us') && typeof sock?.groupMetadata === 'function') {
            const metadata = await sock.groupMetadata(chatId);
            const participants = metadata?.participants || [];
            const match = participants.find(
                (p) => p.id === userId || p.lid === userId || p.phoneNumber === userId
            );
            if (match?.phoneNumber) return match.phoneNumber;
            if (match?.id) return match.id;
        }
    } catch (_) {
        // Fallback to stored userId
    }

    return userId;
}

async function topMembers(sock, chatId, isGroup) {
    const groupChat = typeof isGroup === 'boolean' ? isGroup : Boolean(chatId && chatId.endsWith('@g.us'));

    if (!groupChat) {
        await sock.sendMessage(chatId, {
            text: formatTopMembersBanner(['❌ 𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐢𝐬 𝐨𝐧𝐥𝐲 𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩 𝐜𝐡𝐚𝐭𝐬.'])
        });
        return;
    }

    const messageCounts = loadMessageCounts();
    const groupCounts = messageCounts[chatId] || {};

    const sortedMembers = Object.entries(groupCounts)
        .filter(([, count]) => Number(count) > 0)
        .sort(([, a], [, b]) => Number(b) - Number(a))
        .slice(0, 5);

    if (sortedMembers.length === 0) {
        await sock.sendMessage(chatId, {
            text: formatTopMembersBanner([
                '🏆 𝐓𝐨𝐩 𝐌𝐞𝐦𝐛𝐞𝐫𝐬',
                '𝐍𝐨 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐚𝐜𝐭𝐢𝐯𝐢𝐭𝐲 𝐫𝐞𝐜𝐨𝐫𝐝𝐞𝐝 𝐲𝐞𝐭.'
            ])
        });
        return;
    }

    const lines = ['🏆 𝐓𝐨𝐩 𝐌𝐞𝐦𝐛𝐞𝐫𝐬'];
    const mentions = [];

    for (let i = 0; i < sortedMembers.length; i++) {
        const [rawUserId, count] = sortedMembers[i];
        const mentionJid = await resolveMemberJid(sock, chatId, rawUserId);
        const tagText = `@${mentionJid.split('@')[0]}`;
        mentions.push(mentionJid);
        lines.push(`${i + 1}. ${tagText} — ${count} 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬`);
    }

    await sock.sendMessage(chatId, {
        text: formatTopMembersBanner(lines),
        mentions
    });
}

module.exports = { incrementMessageCount, topMembers };
