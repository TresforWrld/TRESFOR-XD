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

        const inviteTargets = [];
        if (resolvedTargets.length) {
            const jidList = resolvedTargets.map((t) => t.jid);
            let response;
            try {
                response = await sock.groupParticipantsUpdate(chatId, jidList, 'add');
            } catch (e) {
                // Whole-call failure (e.g. bot not admin) — never claim success.
                response = jidList.map((jid) => ({ jid, status: e?.data || e?.statusCode || 500 }));
            }
            const results = Array.isArray(response) ? response : [];
            // Verify real membership afterwards: WhatsApp sometimes returns
            // 200/empty yet does not add (recently-left / privacy blocks).
            let memberIds = null;
            try {
                const meta = await sock.groupMetadata(chatId);
                memberIds = new Set((meta?.participants || []).flatMap((x) => [x?.id, x?.lid, x?.phoneNumber].filter(Boolean).map((v) => String(v).split('@')[0].split(':')[0])));
            } catch (_) {}

            for (const target of resolvedTargets) {
                const num = String(target.jid).split('@')[0].split(':')[0];
                const match = results.find((r) => String(r?.jid || '').split('@')[0].split(':')[0] === num);
                // No match / no status = NOT confirmed added. Never default 200.
                const statusCode = match?.status != null ? Number(match.status) : 0;
                const label = `@${num}`;
                const inGroup = memberIds ? memberIds.has(num) || memberIds.has(String(target.digits || '')) : null;
                if (target.jid.includes('@')) mentionJids.push(target.jid);

                if (statusCode === 409 || (inGroup && statusCode !== 200)) {
                    lines.push(`✩ ℹ️ ${label} is already in the group`);
                } else if (statusCode === 200 && inGroup !== false) {
                    lines.push(`✩ ✅ Added ${label}`);
                    addedJids.push(target.jid);
                } else if (statusCode === 403) {
                    lines.push(`✩ 🔒 Couldn't add ${label} — their privacy settings block direct adds. Invite link sent below.`);
                    needsInviteLink = true; inviteTargets.push(target);
                } else if (statusCode === 408 || (statusCode === 200 && inGroup === false)) {
                    lines.push(`✩ ⏳ Couldn't add ${label} — WhatsApp blocks re-adding someone who left recently. Invite link sent below so they can rejoin.`);
                    needsInviteLink = true; inviteTargets.push(target);
                } else if (statusCode === 404) {
                    lines.push(`✩ ⚠️ Couldn't add ${label} — number not addable/not on WhatsApp. Invite link sent below.`);
                    needsInviteLink = true; inviteTargets.push(target);
                } else {
                    lines.push(`✩ ❌ Couldn't add ${label}${statusCode ? ` (status ${statusCode})` : ' — WhatsApp did not confirm'}. Invite link sent below.`);
                    needsInviteLink = true; inviteTargets.push(target);
                }
            }
        }

        if (needsInviteLink) {
            try {
                const code = await sock.groupInviteCode(chatId);
                if (code) {
                    lines.push(`✩ 🔗 Invite Link : https://chat.whatsapp.com/${code}`);
                    for (const t of inviteTargets) {
                        try {
                            await sock.sendMessage(t.jid, { text: `👋 You were invited to rejoin the group. Tap to join: https://chat.whatsapp.com/${code}` });
                        } catch (_) {}
                    }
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
