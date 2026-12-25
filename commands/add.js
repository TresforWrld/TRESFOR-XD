/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/add.js
 * Description : Adds members to a WhatsApp group or community sub-group by
 *               verifying WhatsApp existence via onWhatsApp() to avoid 404s,
 *               with invite-link fallback for 403/404 cases.
 * ============================================================================ */

const settings = require('../settings');
const { formatCatTime } = require('../lib/time');
const { sendSilentJoinHistory } = require('./history');

function extractPhoneDigits(rawInput) {
    const digits = String(rawInput || '').replace(/\D+/g, '');
    if (digits.length < 7 || digits.length > 15) return null;
    return digits;
}

async function addCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const prefix = settings?.prefix || '.';

        if (!chatId.endsWith('@g.us')) {
            await sock.sendMessage(
                chatId,
                {
                    text: `❌ This command can only be used inside a group or community chat.\n\nBrought to you by ANICADE Tech`
                },
                { quoted: message }
            );
            return;
        }

        const ctx = message.message?.extendedTextMessage?.contextInfo || {};
        const mentioned = Array.isArray(ctx.mentionedJid) ? ctx.mentionedJid : [];
        const quotedParticipant = ctx.participant ? [ctx.participant] : [];

        const rawNumbers = (Array.isArray(args) ? args : [])
            .map((item) => extractPhoneDigits(item))
            .filter(Boolean);

        const resolvedTargets = [];
        const invalidNumbers = [];

        for (const digits of rawNumbers) {
            try {
                const checks = await sock.onWhatsApp(digits);
                const found = Array.isArray(checks) ? checks.find((c) => c?.exists && c?.jid) : null;
                if (found?.jid) {
                    resolvedTargets.push({ jid: found.jid, digits });
                } else {
                    invalidNumbers.push(digits);
                }
            } catch (_) {
                resolvedTargets.push({ jid: `${digits}@s.whatsapp.net`, digits });
            }
        }

        for (const jid of [...mentioned, ...quotedParticipant]) {
            if (jid && !resolvedTargets.some((t) => t.jid === jid)) {
                resolvedTargets.push({ jid, digits: String(jid).split('@')[0] });
            }
        }

        if (!resolvedTargets.length && !invalidNumbers.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: `⚠️ Usage: *${prefix}add <phone_number>* (e.g. *${prefix}add 260970000000*) or reply/mention a user.\n\nBrought to you by ANICADE Tech`
                },
                { quoted: message }
            );
            return;
        }

        const lines = [];
        const addedJids = [];
        const mentionJids = [];
        let needsInviteLink = false;

        for (const num of invalidNumbers) {
            lines.push(`✩ ❌ +${num} is not registered on WhatsApp (404)`);
            needsInviteLink = true;
        }

        if (resolvedTargets.length) {
            const jidList = resolvedTargets.map((t) => t.jid);
            const response = await sock.groupParticipantsUpdate(chatId, jidList, 'add');
            const results = Array.isArray(response) ? response : [];

            for (const target of resolvedTargets) {
                const match = results.find(
                    (r) =>
                        r?.jid === target.jid ||
                        String(r?.jid || '').split('@')[0] === String(target.jid).split('@')[0]
                );
                const statusCode = Number(match?.status ?? 200);
                const label = target.jid.endsWith('@s.whatsapp.net') || target.jid.endsWith('@lid')
                    ? `@${String(target.jid).split('@')[0]}`
                    : `+${target.digits}`;

                if (statusCode === 200) {
                    lines.push(`✩ ✅ Added ${label}`);
                    if (target.jid.includes('@')) mentionJids.push(target.jid);
                    addedJids.push(target.jid);
                } else if (statusCode === 404) {
                    lines.push(`✩ ⚠️ Could not directly add ${label} (404 — number/LID not directly addable or not on WA)`);
                    needsInviteLink = true;
                } else if (statusCode === 403) {
                    lines.push(`✩ 🔒 ${label} blocks direct group adds (403 privacy setting)`);
                    needsInviteLink = true;
                } else {
                    lines.push(`✩ ⚠️ Failed adding ${label} (status ${statusCode})`);
                    needsInviteLink = true;
                }
            }
        }

        if (needsInviteLink) {
            try {
                const code = await sock.groupInviteCode(chatId);
                if (code) {
                    lines.push(`✩ 🔗 Invite Link : https://chat.whatsapp.com/${code}`);
                }
            } catch (_) {
                // Ignore if invite code cannot be fetched
            }
        }

        const text = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 👥 𝐌𝐄𝐌𝐁𝐄𝐑 𝐀𝐃𝐃
┗━━━━━━━━━━━━━❥❥❥

${lines.join('\n')}
✩ 𝐓𝐢𝐦𝐞 : ${formatCatTime()}

✩ Brought to you by ANICADE Tech

🚘 ❄️🌹${brand}🌹❄️
`.trim();

        await sock.sendMessage(
            chatId,
            { text, mentions: [...new Set(mentionJids)] },
            { quoted: message }
        );

        // Send recent history straight away; the participants-update
        // event path dedupes against this within 60 seconds.
        if (addedJids.length) {
            try { await sendSilentJoinHistory(sock, chatId, addedJids); } catch (_) {}
        }
    } catch (err) {
        console.error('[ADD] Error adding group participant:', err?.message || err);
        await sock.sendMessage(
            chatId,
            {
                text: '❌ Failed to add member. Make sure the bot is a group admin and try again.'
            },
            { quoted: message }
        );
    }
}

module.exports = addCommand;
