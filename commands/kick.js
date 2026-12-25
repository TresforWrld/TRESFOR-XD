/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/kick.js
 * Description : Removes mentioned or quoted group members with admin/owner
 *               checks, bot self-kick protection, JID/LID canonicalization,
 *               and TRESFOR-XD banner style.
 * ============================================================================ */

const isAdmin = require('../lib/isAdmin');
const settings = require('../settings');

function formatKickBanner(lines, headerTag = '👢 𝐆𝐑𝐎𝐔𝐏 𝐊𝐈𝐂𝐊') {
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

function resolveJidString(raw) {
    if (!raw) return '';
    if (typeof raw === 'string') return raw.trim();
    if (typeof raw === 'object') {
        return String(raw.id || raw.jid || raw.lid || raw.phoneNumber || '').trim();
    }
    return String(raw).trim();
}

function extractNumericId(raw) {
    const str = resolveJidString(raw);
    if (!str) return '';
    const beforeAt = str.includes('@') ? str.split('@')[0] : str;
    return beforeAt.includes(':') ? beforeAt.split(':')[0] : beforeAt;
}

function formatMentionTag(jid) {
    const num = extractNumericId(jid);
    return num ? `@${num}` : '@user';
}

function isParticipantBot(participant, botInfo) {
    const pId = resolveJidString(participant?.id);
    const pLid = resolveJidString(participant?.lid);
    const pPhone = resolveJidString(participant?.phoneNumber);

    const pIdNum = extractNumericId(pId);
    const pLidNum = extractNumericId(pLid);
    const pPhoneNum = extractNumericId(pPhone);

    const candidates = new Set(
        [
            botInfo.id,
            botInfo.lid,
            botInfo.idNum,
            botInfo.lidNum,
            botInfo.phoneNum,
            botInfo.idFormatted
        ].filter(Boolean)
    );

    return (
        candidates.has(pId) ||
        candidates.has(pLid) ||
        candidates.has(pPhone) ||
        (pIdNum && candidates.has(pIdNum)) ||
        (pLidNum && candidates.has(pLidNum)) ||
        (pPhoneNum && candidates.has(pPhoneNum))
    );
}

function canonicalizeTargetJid(target, participants) {
    const targetStr = resolveJidString(target);
    if (!targetStr) return '';

    const targetNum = extractNumericId(targetStr);
    const targetIsLid = targetStr.endsWith('@lid');

    const match = participants.find((p) => {
        const pId = resolveJidString(p?.id);
        const pLid = resolveJidString(p?.lid);
        const pPhone = resolveJidString(p?.phoneNumber);

        if (targetStr === pId || (pLid && targetStr === pLid) || (pPhone && targetStr === pPhone)) {
            return true;
        }

        const pIdNum = extractNumericId(pId);
        const pLidNum = extractNumericId(pLid);
        const pPhoneNum = extractNumericId(pPhone);

        if (!targetNum) return false;
        if (targetIsLid) {
            return pLidNum === targetNum || pIdNum === targetNum;
        }
        return pIdNum === targetNum || pPhoneNum === targetNum || pLidNum === targetNum;
    });

    if (!match) {
        return targetNum ? `${targetNum}@s.whatsapp.net` : targetStr;
    }

    // Prefer standard participant id; fallback to lid or phoneNumber
    return resolveJidString(match.id) || resolveJidString(match.lid) || resolveJidString(match.phoneNumber) || targetStr;
}

async function kickCommand(sock, chatId, senderId, mentionedJids, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Group Check ---
        if (!String(chatId).endsWith('@g.us')) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatKickBanner([
                        '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩𝐬.'
                    ], '⚠️ 𝐊𝐈𝐂𝐊 𝐈𝐍𝐅𝐎')
                },
                { quoted: message }
            );
            return;
        }

        const isOwner = Boolean(message.key.fromMe);
        const actorJid = resolveJidString(senderId || message.key.participant || message.key.remoteJid);

        // --- Fetch Group Metadata Once ---
        const metadata = await sock.groupMetadata(chatId);
        const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];

        // --- Bot & Sender Admin Check (runs even for owner so failures aren't misreported) ---
        const adminCheck = typeof isAdmin === 'function'
            ? await isAdmin(sock, chatId, actorJid)
            : (typeof isAdmin?.isAdmin === 'function' ? await isAdmin.isAdmin(sock, chatId, actorJid) : {});

        const botIdRaw = resolveJidString(sock.user?.id || '');
        const botLidRaw = resolveJidString(sock.user?.lid || '');
        const botPhoneNum = extractNumericId(botIdRaw);
        const botInfo = {
            id: botIdRaw,
            lid: botLidRaw,
            idNum: extractNumericId(botIdRaw),
            lidNum: extractNumericId(botLidRaw),
            phoneNum: botPhoneNum,
            idFormatted: botPhoneNum ? `${botPhoneNum}@s.whatsapp.net` : ''
        };

        const metaBotAdmin = participants.some(
            (p) => isParticipantBot(p, botInfo) && (p.admin === 'admin' || p.admin === 'superadmin')
        );
        const isBotAdmin = Boolean(adminCheck?.isBotAdmin) || metaBotAdmin;

        if (!isBotAdmin) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatKickBanner([
                        '⚠️ 𝐁𝐨𝐭 𝐍𝐨𝐭 𝐀𝐝𝐦𝐢𝐧',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐚𝐤𝐞 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐟𝐢𝐫𝐬𝐭.'
                    ], '⚠️ 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
            return;
        }

        if (!isOwner) {
            const isSenderAdmin = Boolean(adminCheck?.isSenderAdmin);
            if (!isSenderAdmin) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatKickBanner([
                            '🔒 𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐧𝐥𝐲',
                            '𝐎𝐧𝐥𝐲 𝐠𝐫𝐨𝐮𝐩 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐞 𝐤𝐢𝐜𝐤 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                        ], '⚠️ 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃')
                    },
                    { quoted: message }
                );
                return;
            }
        }

        // --- Target Selection ---
        const contextInfo =
            message.message?.extendedTextMessage?.contextInfo ||
            message.message?.imageMessage?.contextInfo ||
            message.message?.videoMessage?.contextInfo ||
            message.message?.documentMessage?.contextInfo ||
            null;

        let rawTargets = [];
        if (Array.isArray(mentionedJids) && mentionedJids.length > 0) {
            rawTargets = mentionedJids.map(resolveJidString).filter(Boolean);
        } else if (Array.isArray(contextInfo?.mentionedJid) && contextInfo.mentionedJid.length > 0) {
            rawTargets = contextInfo.mentionedJid.map(resolveJidString).filter(Boolean);
        } else if (contextInfo?.participant) {
            const quotedParticipant = resolveJidString(contextInfo.participant);
            if (quotedParticipant) rawTargets = [quotedParticipant];
        }

        if (!rawTargets.length) {
            // .kick <phone number>
            const text = message.message?.conversation ||
                message.message?.extendedTextMessage?.text || '';
            const digits = String(text).replace(/^\.\s*kick/i, '').replace(/\D/g, '');
            if (digits.length >= 7 && digits.length <= 15) {
                rawTargets = [`${digits}@s.whatsapp.net`];
            }
        }

        const canonicalTargets = [...new Set(rawTargets.map((t) => canonicalizeTargetJid(t, participants)).filter(Boolean))];

        if (canonicalTargets.length === 0) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatKickBanner([
                        '⚠️ 𝐓𝐚𝐫𝐠𝐞𝐭 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐞𝐧𝐭𝐢𝐨𝐧 𝐭𝐡𝐞 𝐮𝐬𝐞𝐫 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐭𝐡𝐞𝐢𝐫 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐭𝐨 𝐤𝐢𝐜𝐤!'
                    ], '⚠️ 𝐊𝐈𝐂𝐊 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        // --- Bot Self-Kick Guard ---
        const botParticipants = participants.filter((p) => isParticipantBot(p, botInfo));
        const botParticipantJids = new Set(
            botParticipants.flatMap((p) =>
                [resolveJidString(p.id), resolveJidString(p.lid), resolveJidString(p.phoneNumber)].filter(Boolean)
            )
        );

        const filteredTargets = canonicalTargets.filter((jid) => {
            const num = extractNumericId(jid);
            return (
                !botParticipantJids.has(jid) &&
                jid !== botInfo.id &&
                jid !== botInfo.lid &&
                jid !== botInfo.idFormatted &&
                (!num || (num !== botInfo.idNum && num !== botInfo.lidNum && num !== botInfo.phoneNum))
            );
        });

        if (filteredTargets.length === 0) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatKickBanner([
                        '🤖 𝐂𝐚𝐧𝐧𝐨𝐭 𝐊𝐢𝐜𝐤 𝐁𝐨𝐭',
                        '𝐈 𝐜𝐚𝐧\'𝐭 𝐤𝐢𝐜𝐤 𝐦𝐲𝐬𝐞𝐥𝐟!'
                    ], '⚠️ 𝐊𝐈𝐂𝐊 𝐆𝐔𝐀𝐑𝐃')
                },
                { quoted: message }
            );
            return;
        }

        // --- Execute Kick (batch first, fallback one-by-one for mixed LID/JID groups) ---
        let kickedJids = [];
        const failedTargets = [];
        const collectResults = (response, targets) => {
            const results = Array.isArray(response) ? response : [];
            for (const targetJid of targets) {
                const match = results.find(
                    (r) => resolveJidString(r?.jid) === targetJid ||
                        extractNumericId(r?.jid) === extractNumericId(targetJid)
                );
                const statusCode = Number(match?.status ?? 200);
                if (statusCode === 200) kickedJids.push(targetJid);
                else failedTargets.push({ targetJid, reason: `status ${statusCode}` });
            }
        };
        try {
            const response = await sock.groupParticipantsUpdate(chatId, filteredTargets, 'remove');
            collectResults(response, filteredTargets);
        } catch (batchErr) {
            for (const targetJid of filteredTargets) {
                try {
                    const response = await sock.groupParticipantsUpdate(chatId, [targetJid], 'remove');
                    collectResults(response, [targetJid]);
                } catch (singleErr) {
                    failedTargets.push({ targetJid, reason: singleErr?.message || String(singleErr) });
                }
            }
            if (kickedJids.length === 0 && failedTargets.length === 0) {
                throw new Error(batchErr?.message || 'Unknown error');
            }
        }
        if (kickedJids.length === 0) {
            throw new Error(
                `WhatsApp refused the removal (${failedTargets[0]?.reason || 'unknown'}). ` +
                'The user may be an admin, already out, or not removable by the bot.'
            );
        }

        const kickedLines = kickedJids.map((jid) => `• ${formatMentionTag(jid)}`);
        await sock.sendMessage(
            chatId,
            {
                text: formatKickBanner([
                    `𝐊𝐢𝐜𝐤𝐞𝐝 (${kickedJids.length}) :`,
                    ...kickedLines,
                    '',
                    ...(failedTargets.length
                        ? [`𝐅𝐚𝐢𝐥𝐞𝐝 : ${failedTargets.map((f) => formatMentionTag(f.targetJid)).join(', ')}`]
                        : []),
                    `𝐊𝐢𝐜𝐤𝐞𝐝 𝐁𝐲 : ${actorJid ? formatMentionTag(actorJid) : botName}`,
                    `𝐃𝐚𝐭𝐞      : ${new Date().toLocaleString()}`,
                    `𝐁𝐲        : ${botName}`
                ], '👢 𝐆𝐑𝐎𝐔𝐏 𝐊𝐈𝐂𝐊'),
                mentions: kickedJids
            },
            { quoted: message }
        );
    } catch (error) {
        const errMsg = error?.message || String(error);
        console.error('[KICK] Error in kick command:', errMsg);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatKickBanner([
                        '❌ 𝐊𝐢𝐜𝐤 𝐅𝐚𝐢𝐥𝐞𝐝',
                        `𝐑𝐞𝐚𝐬𝐨𝐧: ${errMsg.slice(0, 120)}`
                    ], '⚠️ 𝐊𝐈𝐂𝐊 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[KICK] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = kickCommand;
