const isAdmin = require('../lib/isAdmin');

// Active scheduled timers keyed by `${chatId}:${action}`
const scheduledTimers = new Map();

function formatMuteBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function extractCommandArgs(message, explicitArgs) {
    if (Array.isArray(explicitArgs) && explicitArgs.length > 0) {
        return explicitArgs.map((s) => String(s).trim()).filter(Boolean);
    }

    const raw = (
        message?.message?.conversation ||
        message?.message?.extendedTextMessage?.text ||
        message?.message?.imageMessage?.caption ||
        message?.message?.videoMessage?.caption ||
        ''
    ).trim();

    if (!raw) return [];
    const parts = raw.split(/\s+/).slice(1);
    return parts.filter(Boolean);
}

function parseTimeTarget(argTokens = []) {
    const joined = argTokens.join(' ').trim();
    if (!joined) return null;

    // 1. Relative duration: e.g., "10s", "30m", "2h", "1d", or "in 30m"
    const durMatch = joined.match(/^(?:in\s+)?(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/i);
    if (durMatch) {
        const value = parseInt(durMatch[1], 10);
        const unit = durMatch[2].toLowerCase();
        if (value <= 0) return null;

        let ms = 0;
        if (unit.startsWith('s')) ms = value * 1000;
        else if (unit.startsWith('m')) ms = value * 60 * 1000;
        else if (unit.startsWith('h')) ms = value * 60 * 60 * 1000;
        else if (unit.startsWith('d')) ms = value * 24 * 60 * 60 * 1000;

        // Cap timer at 30 days to avoid Node setTimeout 32-bit overflow
        const maxTimeoutMs = 2147483647;
        if (ms > maxTimeoutMs) return null;

        return {
            delayMs: ms,
            targetDate: new Date(Date.now() + ms),
            label: `${value}${unit[0]} (${new Date(Date.now() + ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`
        };
    }

    // 2. Clock time: e.g., "22:30" or "6:15 AM" / "11:00 pm"
    const clockMatch = joined.match(/^(\d{1,2}):(\d{2})(?:\s*(am|pm))?$/i);
    if (clockMatch) {
        let hours = parseInt(clockMatch[1], 10);
        const minutes = parseInt(clockMatch[2], 10);
        const meridiem = (clockMatch[3] || '').toLowerCase();

        if (minutes < 0 || minutes > 59) return null;

        if (meridiem) {
            if (hours < 1 || hours > 12) return null;
            if (meridiem === 'pm' && hours !== 12) hours += 12;
            if (meridiem === 'am' && hours === 12) hours = 0;
        } else if (hours < 0 || hours > 23) {
            return null;
        }

        const now = new Date();
        const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0, 0);
        if (target.getTime() <= now.getTime()) {
            target.setDate(target.getDate() + 1);
        }

        const delayMs = target.getTime() - now.getTime();
        const maxTimeoutMs = 2147483647;
        if (delayMs <= 0 || delayMs > maxTimeoutMs) return null;

        return {
            delayMs,
            targetDate: target,
            label: target.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };
    }

    return null;
}

function clearScheduledJob(chatId, action) {
    const key = `${chatId}:${action}`;
    const existing = scheduledTimers.get(key);
    if (existing) {
        clearTimeout(existing);
        scheduledTimers.delete(key);
    }
}

function scheduleGroupAction(sock, chatId, action, delayMs, onCompleteLines) {
    clearScheduledJob(chatId, action);
    const key = `${chatId}:${action}`;

    const timer = setTimeout(async () => {
        scheduledTimers.delete(key);
        try {
            await sock.groupSettingUpdate(chatId, action);
            await sock.sendMessage(chatId, {
                text: formatMuteBanner(onCompleteLines)
            });
        } catch (err) {
            console.error(`[MUTE/UNMUTE] Scheduled ${action} failed for ${chatId}:`, err?.message || err);
        }
    }, delayMs);

    if (typeof timer.unref === 'function') {
        timer.unref();
    }
    scheduledTimers.set(key, timer);
}

async function checkGroupPermissions(sock, chatId, senderId, message, commandLabel) {
    if (!String(chatId || '').endsWith('@g.us')) {
        await sock.sendMessage(chatId, {
            text: formatMuteBanner(['❌ 𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩 𝐜𝐡𝐚𝐭𝐬.'])
        }, { quoted: message });
        return false;
    }

    const resolvedSender = senderId || message?.key?.participant || message?.key?.remoteJid;
    const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, resolvedSender);

    if (!isBotAdmin) {
        await sock.sendMessage(chatId, {
            text: formatMuteBanner(['❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐚𝐤𝐞 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐟𝐢𝐫𝐬𝐭.'])
        }, { quoted: message });
        return false;
    }

    if (!isSenderAdmin && !message?.key?.fromMe) {
        await sock.sendMessage(chatId, {
            text: formatMuteBanner([`❌ 𝐎𝐧𝐥𝐲 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐮𝐬𝐞 *.${commandLabel}*.`])
        }, { quoted: message });
        return false;
    }

    return true;
}

// Closes the group so only admins can send messages; supports optional duration/clock time
async function muteGroupCommand(sock, chatId, senderId, message, args = []) {
    try {
        const allowed = await checkGroupPermissions(sock, chatId, senderId, message, 'mute');
        if (!allowed) return;

        const tokens = extractCommandArgs(message, args);

        if (tokens[0] && tokens[0].toLowerCase() === 'cancel') {
            clearScheduledJob(chatId, 'announcement');
            clearScheduledJob(chatId, 'not_announcement');
            await sock.sendMessage(chatId, {
                text: formatMuteBanner([
                    '🗓️ 𝐒𝐜𝐡𝐞𝐝𝐮𝐥𝐞 𝐂𝐚𝐧𝐜𝐞𝐥𝐥𝐞𝐝',
                    '𝐏𝐞𝐧𝐝𝐢𝐧𝐠 𝐦𝐮𝐭𝐞/𝐮𝐧𝐦𝐮𝐭𝐞 𝐭𝐢𝐦𝐞𝐫𝐬 𝐜𝐥𝐞𝐚𝐫𝐞𝐝.'
                ])
            }, { quoted: message });
            return;
        }

        const schedule = tokens.length > 0 ? parseTimeTarget(tokens) : null;
        if (tokens.length > 0 && !schedule) {
            await sock.sendMessage(chatId, {
                text: formatMuteBanner([
                    '⚠️ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐭𝐢𝐦𝐞 𝐟𝐨𝐫𝐦𝐚𝐭.',
                    '𝐄𝐱𝐚𝐦𝐩𝐥𝐞𝐬: *.𝐦𝐮𝐭𝐞*, *.𝐦𝐮𝐭𝐞 𝟑𝟎𝐦*, *.𝐦𝐮𝐭𝐞 𝟐𝐡*, *.𝐦𝐮𝐭𝐞 𝟐𝟐:𝟎𝟎*'
                ])
            }, { quoted: message });
            return;
        }

        if (schedule && tokens[0] && /^(10|15|20|30|45|60)m$/i.test(tokens[0]) === false && tokens.length === 1 && !/^\d+(s|m|h|d)$/i.test(tokens[0])) {
            // Single clock token like "22:00" schedules mute at that time
            scheduleGroupAction(sock, chatId, 'announcement', schedule.delayMs, [
                '🔇 𝐆𝐫𝐨𝐮𝐩 𝐌𝐮𝐭𝐞𝐝 (𝐒𝐜𝐡𝐞𝐝𝐮𝐥𝐞𝐝)',
                '𝐎𝐧𝐥𝐲 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐬𝐞𝐧𝐝 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬 𝐧𝐨𝐰.'
            ]);

            await sock.sendMessage(chatId, {
                text: formatMuteBanner([
                    '⏰ 𝐌𝐮𝐭𝐞 𝐒𝐜𝐡𝐞𝐝𝐮𝐥𝐞𝐝',
                    `𝐒𝐭𝐚𝐭𝐮𝐬 : 𝐀𝐝𝐦𝐢𝐧𝐬-𝐨𝐧𝐥𝐲 𝐚𝐭 ${schedule.label}`
                ])
            }, { quoted: message });
            return;
        }

        // Mute immediately (admins only)
        await sock.groupSettingUpdate(chatId, 'announcement');
        clearScheduledJob(chatId, 'announcement');

        if (schedule) {
            // Duration like ".mute 2h" mutes now and auto-unmutes after the duration
            scheduleGroupAction(sock, chatId, 'not_announcement', schedule.delayMs, [
                '🔊 𝐆𝐫𝐨𝐮𝐩 𝐀𝐮𝐭𝐨-𝐔𝐧𝐦𝐮𝐭𝐞𝐝',
                '𝐀𝐥𝐥 𝐦𝐞𝐦𝐛𝐞𝐫𝐬 𝐜𝐚𝐧 𝐬𝐞𝐧𝐝 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬 𝐚𝐠𝐚𝐢𝐧.'
            ]);

            await sock.sendMessage(chatId, {
                text: formatMuteBanner([
                    '🔇 𝐆𝐫𝐨𝐮𝐩 𝐌𝐮𝐭𝐞𝐝 (𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐧𝐥𝐲)',
                    `⏳ 𝐀𝐮𝐭𝐨-𝐔𝐧𝐦𝐮𝐭𝐞 : ${schedule.label}`
                ])
            }, { quoted: message });
        } else {
            await sock.sendMessage(chatId, {
                text: formatMuteBanner([
                    '🔇 𝐆𝐫𝐨𝐮𝐩 𝐌𝐮𝐭𝐞𝐝',
                    '𝐎𝐧𝐥𝐲 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐬𝐞𝐧𝐝 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬.'
                ])
            }, { quoted: message });
        }
    } catch (error) {
        console.error('[MUTE] Error muting group:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatMuteBanner(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐦𝐮𝐭𝐞 𝐭𝐡𝐞 𝐠𝐫𝐨𝐮𝐩.'])
        }, { quoted: message });
    }
}

// Reopens the group to all members; supports optional scheduled unmute time
async function unmuteCommand(sock, chatId, senderId, message, args = []) {
    try {
        const allowed = await checkGroupPermissions(sock, chatId, senderId, message, 'unmute');
        if (!allowed) return;

        const tokens = extractCommandArgs(message, args);

        if (tokens[0] && tokens[0].toLowerCase() === 'cancel') {
            clearScheduledJob(chatId, 'not_announcement');
            await sock.sendMessage(chatId, {
                text: formatMuteBanner([
                    '🗓️ 𝐔𝐧𝐦𝐮𝐭𝐞 𝐓𝐢𝐦𝐞𝐫 𝐂𝐚𝐧𝐜𝐞𝐥𝐥𝐞𝐝'
                ])
            }, { quoted: message });
            return;
        }

        if (tokens.length > 0) {
            const schedule = parseTimeTarget(tokens);
            if (!schedule) {
                await sock.sendMessage(chatId, {
                    text: formatMuteBanner([
                        '⚠️ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐭𝐢𝐦𝐞 𝐟𝐨𝐫𝐦𝐚𝐭.',
                        '𝐄𝐱𝐚𝐦𝐩𝐥𝐞𝐬: *.𝐮𝐧𝐦𝐮𝐭𝐞*, *.𝐮𝐧𝐦𝐮𝐭𝐞 𝟑𝟎𝐦*, *.𝐮𝐧𝐦𝐮𝐭𝐞 𝟎𝟕:𝟎𝟎*'
                    ])
                }, { quoted: message });
                return;
            }

            scheduleGroupAction(sock, chatId, 'not_announcement', schedule.delayMs, [
                '🔊 𝐆𝐫𝐨𝐮𝐩 𝐔𝐧𝐦𝐮𝐭𝐞𝐝 (𝐒𝐜𝐡𝐞𝐝𝐮𝐥𝐞𝐝)',
                '𝐀𝐥𝐥 𝐦𝐞𝐦𝐛𝐞𝐫𝐬 𝐜𝐚𝐧 𝐬𝐞𝐧𝐝 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬 𝐧𝐨𝐰.'
            ]);

            await sock.sendMessage(chatId, {
                text: formatMuteBanner([
                    '⏰ 𝐔𝐧𝐦𝐮𝐭𝐞 𝐒𝐜𝐡𝐞𝐝𝐮𝐥𝐞𝐝',
                    `🔊 𝐔𝐧𝐦𝐮𝐭𝐞 𝐀𝐭 : ${schedule.label}`
                ])
            }, { quoted: message });
            return;
        }

        clearScheduledJob(chatId, 'not_announcement');
        await sock.groupSettingUpdate(chatId, 'not_announcement');

        await sock.sendMessage(chatId, {
            text: formatMuteBanner([
                '🔊 𝐆𝐫𝐨𝐮𝐩 𝐔𝐧𝐦𝐮𝐭𝐞𝐝',
                '𝐓𝐡𝐞 𝐠𝐫𝐨𝐮𝐩 𝐡𝐚𝐬 𝐛𝐞𝐞𝐧 𝐮𝐧𝐦𝐮𝐭𝐞𝐝.'
            ])
        }, { quoted: message });
    } catch (error) {
        console.error('[UNMUTE] Error unmuting group:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatMuteBanner(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐮𝐧𝐦𝐮𝐭𝐞 𝐭𝐡𝐞 𝐠𝐫𝐨𝐮𝐩.'])
        }, { quoted: message });
    }
}

module.exports = unmuteCommand;
module.exports.unmuteCommand = unmuteCommand;
module.exports.muteGroupCommand = muteGroupCommand;
