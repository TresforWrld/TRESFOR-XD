function formatStaffBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function toMentionJid(rawJid) {
    if (!rawJid) return '';
    const str = String(rawJid).trim();
    if (!str) return '';

    if (str.endsWith('@s.whatsapp.net') || str.endsWith('@lid')) {
        return str;
    }

    const digits = str.split('@')[0].replace(/[^\d]/g, '');
    return digits ? `${digits}@s.whatsapp.net` : str;
}

function getParticipantJid(participant) {
    return toMentionJid(
        participant?.phoneNumber ||
        participant?.jid ||
        participant?.id ||
        participant?.lid ||
        ''
    );
}

async function resolveGroupOwnerJid(sock, chatId, groupMetadata, participants, groupAdmins) {
    const superAdmin =
        groupAdmins.find((p) => p?.admin === 'superadmin') ||
        participants.find((p) => p?.admin === 'superadmin');

    const rawCandidate =
        groupMetadata?.owner ||
        groupMetadata?.ownerPn ||
        (superAdmin ? getParticipantJid(superAdmin) : '') ||
        `${String(chatId).split('-')[0]}@s.whatsapp.net`;

    let ownerJid = toMentionJid(rawCandidate);

    // If owner resolved to a @lid and a matching participant has a phoneNumber or @s.whatsapp.net JID, prefer that
    if (ownerJid.endsWith('@lid')) {
        const lidUser = ownerJid.split('@')[0];
        const matched = participants.find((p) => {
            const pLid = String(p?.lid || '').split('@')[0];
            const pId = String(p?.id || '').split('@')[0];
            return pLid === lidUser || pId === lidUser;
        });

        if (matched) {
            const preferred = toMentionJid(matched.phoneNumber || matched.jid || matched.id || ownerJid);
            if (preferred) ownerJid = preferred;
        }
    }

    // Optional Baileys LID mapping lookup if available on sock
    if (ownerJid.endsWith('@lid') && typeof sock?.signalRepository?.lidMapping?.getPNForLID === 'function') {
        try {
            const pn = await sock.signalRepository.lidMapping.getPNForLID(ownerJid);
            if (pn) {
                ownerJid = toMentionJid(pn);
            }
        } catch (_) {}
    }

    return ownerJid;
}

async function staffCommand(sock, chatId, msg) {
    try {
        if (!String(chatId || '').endsWith('@g.us')) {
            await sock.sendMessage(chatId, {
                text: formatStaffBanner(['❌ 𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩 𝐜𝐡𝐚𝐭𝐬.'])
            }, { quoted: msg });
            return;
        }

        const groupMetadata = await sock.groupMetadata(chatId);
        const participants = groupMetadata?.participants || [];

        let pp;
        try {
            pp = await sock.profilePictureUrl(chatId, 'image');
        } catch {
            pp = 'https://i.imgur.com/2wzGhpF.jpeg';
        }

        const rawAdmins = participants.filter((p) => Boolean(p?.admin));
        const adminJids = [...new Set(rawAdmins.map(getParticipantJid).filter(Boolean))];

        const ownerJid = await resolveGroupOwnerJid(
            sock,
            chatId,
            groupMetadata,
            participants,
            rawAdmins
        );

        const adminLines = adminJids.length > 0
            ? adminJids.map((jid, idx) => `${idx + 1}. @${jid.split('@')[0]}`)
            : ['𝐍𝐨 𝐚𝐝𝐦𝐢𝐧𝐬 𝐟𝐨𝐮𝐧𝐝.'];

        const groupSubject = groupMetadata?.subject || '𝐆𝐫𝐨𝐮𝐩 𝐂𝐡𝐚𝐭';
        const ownerMentionText = ownerJid ? `@${ownerJid.split('@')[0]}` : '𝐔𝐧𝐤𝐧𝐨𝐰𝐧';

        const caption = formatStaffBanner([
            '👮 𝐆𝐑𝐎𝐔𝐏 𝐒𝐓𝐀𝐅𝐅 & 𝐀𝐃𝐌𝐈𝐍𝐒',
            `🏷️ 𝐆𝐫𝐨𝐮𝐩  : ${groupSubject}`,
            `👑 𝐎𝐰𝐧𝐞𝐫  : ${ownerMentionText}`,
            `📊 𝐀𝐝𝐦𝐢𝐧𝐬 : ${adminJids.length}`,
            '📋 𝐀𝐃𝐌𝐈𝐍 𝐋𝐈𝐒𝐓 :',
            ...adminLines
        ]);

        const mentions = [...new Set([...adminJids, ownerJid].filter(Boolean))];

        await sock.sendMessage(chatId, {
            image: { url: pp },
            caption,
            mentions
        }, { quoted: msg });
    } catch (error) {
        console.error('[STAFF] Error in staff command:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatStaffBanner(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐭 𝐚𝐝𝐦𝐢𝐧 𝐥𝐢𝐬𝐭!'])
        }, { quoted: msg });
    }
}

module.exports = staffCommand;
