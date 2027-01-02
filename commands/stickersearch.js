/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/stickersearch.js
 * Description : Searches Sticker.ly sticker packs via Emmy API
 *               (/api/stickerly-search) and allows selecting a pack by number
 *               or packId to view details or download stickers.
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');
const stickerPackCommand = require('./stickerpack');
const { sendOptionMenu, getMessageText } = require('../lib/downloadOptions');

const EMMY_STICKERLY_SEARCH_URL = 'https://apis.emmyhenztech.name.ng/api/stickerly-search';
const API_TIMEOUT_MS = 20000;
const SESSION_TTL_MS = 10 * 60 * 1000;
const DEFAULT_LIMIT = 10;

const searchSessions = new Map();

function formatSearchBanner(lines, headerTag = '🔎 𝐒𝐓𝐈𝐂𝐊𝐄𝐑.𝐋𝐘 𝐒𝐄𝐀𝐑𝐂𝐇') {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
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

function parseQueryAndLimit(message, args) {
    let raw = '';
    if (Array.isArray(args) && args.length > 0) {
        raw = args.join(' ').trim();
    } else if (typeof args === 'string' && args.trim()) {
        raw = args.trim();
    } else {
        const m = message?.message || {};
        const text =
            m.conversation ||
            m.extendedTextMessage?.text ||
            m.imageMessage?.caption ||
            m.videoMessage?.caption ||
            '';
        const parts = String(text).trim().split(/\s+/).filter(Boolean);
        raw = parts.slice(1).join(' ').trim();
    }

    if (!raw) return { query: '', limit: DEFAULT_LIMIT };

    let limit = DEFAULT_LIMIT;
    let query = raw;

    const trailingLimitMatch = raw.match(/^(.*?)\s+--limit=(\d{1,2})$/i) || raw.match(/^(.*?)\s+\|(\d{1,2})$/);
    if (trailingLimitMatch) {
        query = trailingLimitMatch[1].trim();
        const parsed = parseInt(trailingLimitMatch[2], 10);
        if (parsed >= 1 && parsed <= 25) limit = parsed;
    }

    return { query, limit };
}

function getSessionKey(chatId, senderId) {
    const cleanChat = String(chatId || '').trim();
    const cleanSender = String(senderId || '').split('@')[0].split(':')[0];
    return `${cleanChat}::${cleanSender}`;
}

function saveSearchSession(chatId, senderId, packs) {
    searchSessions.set(getSessionKey(chatId, senderId), {
        packs,
        updatedAt: Date.now()
    });
}

function getActiveSearchSession(chatId) {
    const cleanChat = String(chatId || '').trim();
    const now = Date.now();
    let latest = null;

    for (const [key, session] of searchSessions.entries()) {
        if (now - session.updatedAt > SESSION_TTL_MS) {
            searchSessions.delete(key);
            continue;
        }
        if (key.startsWith(`${cleanChat}::`)) {
            if (!latest || session.updatedAt > latest.updatedAt) {
                latest = session;
            }
        }
    }
    return latest;
}

async function stickerSearchCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const { query, limit } = parseQueryAndLimit(message, args);
        if (!query) {
            const prefix = settings?.prefix || '.';
            await sock.sendMessage(
                chatId,
                {
                    text: formatSearchBanner([
                        '⚠️ 𝐒𝐞𝐚𝐫𝐜𝐡 𝐐𝐮𝐞𝐫𝐲 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                        `𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *${prefix}stickersearch zendaya*`,
                        `𝐖𝐢𝐭𝐡 𝐋𝐢𝐦𝐢𝐭 : *${prefix}stickersearch zendaya |5*`
                    ], '⚠️ 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        const res = await axios.get(EMMY_STICKERLY_SEARCH_URL, {
            params: { query, limit },
            timeout: API_TIMEOUT_MS,
            headers: {
                'User-Agent': 'TRESFOR-XD/1.0',
                'Accept': 'application/json, */*'
            }
        });

        const data = res?.data;
        if (!data || data.status === false || data.success === false) {
            throw new Error(data?.message || 'Sticker.ly search returned an unsuccessful status.');
        }

        const results = Array.isArray(data?.result?.results)
            ? data.result.results
            : (Array.isArray(data?.result) ? data.result : []);

        if (!results.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatSearchBanner([
                        '🔍 𝐍𝐨 𝐏𝐚𝐜𝐤𝐬 𝐅𝐨𝐮𝐧𝐝',
                        `𝐍𝐨 𝐒𝐭𝐢𝐜𝐤𝐞𝐫.𝐥𝐲 𝐩𝐚𝐜𝐤𝐬 𝐦𝐚𝐭𝐜𝐡𝐞𝐝 "${query}".`
                    ], '🔎 𝐒𝐓𝐈𝐂𝐊𝐄𝐑.𝐋𝐘 𝐒𝐄𝐀𝐑𝐂𝐇')
                },
                { quoted: message }
            );
            return;
        }

        const packs = results.slice(0, limit).map((item, idx) => ({
            index: idx + 1,
            packId: String(item.packId || item.id || '').trim(),
            name: String(item.name || 'Untitled Pack').trim(),
            author: item.author?.name || (typeof item.author === 'string' ? item.author : 'Unknown'),
            animated: Boolean(item.animated),
            views: item.views ?? 0,
            totalStickers: item.totalStickers ?? (Array.isArray(item.preview) ? item.preview.length : 'N/A'),
            shareUrl: item.shareUrl || (item.packId ? `https://sticker.ly/s/${item.packId}` : ''),
            tray: item.tray || item.preview?.[0] || ''
        }));

        const senderId = message.key.participant || message.key.remoteJid;
        saveSearchSession(chatId, senderId, packs);

        const prefix = settings?.prefix || '.';
        const lines = [`🔎 𝐐𝐮𝐞𝐫𝐲 : ${query} (${packs.length} 𝐩𝐚𝐜𝐤𝐬)`, ''];

        for (const p of packs) {
            lines.push(`${p.index}. *${p.name}*`);
            lines.push(`   ID: \`${p.packId || 'N/A'}\` • ${p.totalStickers} stickers • ${p.animated ? 'Animated' : 'Static'} • 👁️ ${p.views}`);
            if (p.shareUrl) {
                lines.push(`   Link: ${p.shareUrl}`);
            }
        }

        lines.push('');
        lines.push(`💡 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 : *${prefix}stickerpack <packId>*`);
        lines.push('💬 𝐓𝐚𝐩 𝐭𝐡𝐞 𝐬𝐞𝐥𝐞𝐜𝐭𝐨𝐫 𝐛𝐞𝐥𝐨𝐰, 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐰𝐢𝐭𝐡 𝐚 𝐧𝐮𝐦𝐛𝐞𝐫 (1-' + packs.length + '), 𝐭𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐭𝐡𝐚𝐭 𝐩𝐚𝐜𝐤.');

        const textOutput = formatSearchBanner(lines, '🔎 𝐒𝐓𝐈𝐂𝐊𝐄𝐑.𝐋𝐘 𝐒𝐄𝐀𝐑𝐂𝐇');
        const firstTray = packs[0]?.tray;

        await sendOptionMenu(sock, chatId, {
            text: textOutput,
            rawBody: true,
            hideOptionsList: true,
            buttonText: 'Choose a pack',
            image: (firstTray && /^https?:\/\//i.test(firstTray)) ? firstTray : null,
            quoted: message,
            options: packs.map((pack) => ({
                id: `stickerpack:${pack.index}`,
                title: `${pack.index}. ${pack.name}`,
                description: `${pack.totalStickers} stickers • ${pack.animated ? 'Animated' : 'Static'}`
            }))
        });
    } catch (err) {
        console.error('[STICKERSEARCH] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            {
                text: formatSearchBanner([
                    '❌ 𝐒𝐞𝐚𝐫𝐜𝐡 𝐅𝐚𝐢𝐥𝐞𝐝',
                    err?.message || '𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐬𝐞𝐚𝐫𝐜𝐡 𝐒𝐭𝐢𝐜𝐤𝐞𝐫.𝐥𝐲 𝐩𝐚𝐜𝐤𝐬.'
                ], '⚠️ 𝐒𝐓𝐈𝐂𝐊𝐄𝐑.𝐋𝐘 𝐄𝐑𝐑𝐎𝐑')
            },
            { quoted: message }
        );
    }
}

async function handleStickerSearchReply(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return false;

    const replyText = getMessageText(message);

    if (!replyText || replyText.startsWith('.')) return false;

    const session = getActiveSearchSession(chatId);
    if (!session || !Array.isArray(session.packs) || session.packs.length === 0) {
        return false;
    }

    let chosen = null;
    const tapMatch = replyText.match(/^stickerpack:(\d{1,2})$/i);
    const numberText = tapMatch ? tapMatch[1] : replyText;
    if (/^\d{1,2}$/.test(numberText)) {
        const idx = parseInt(numberText, 10) - 1;
        if (idx >= 0 && idx < session.packs.length) {
            chosen = session.packs[idx];
        }
    } else {
        const upper = replyText.toUpperCase();
        chosen = session.packs.find((p) => p.packId.toUpperCase() === upper);
    }

    if (!chosen || !chosen.packId) return false;

    await stickerPackCommand(sock, chatId, message, [chosen.packId]);
    return true;
}

module.exports = stickerSearchCommand;
module.exports.stickerSearchCommand = stickerSearchCommand;
module.exports.handleStickerSearchReply = handleStickerSearchReply;
