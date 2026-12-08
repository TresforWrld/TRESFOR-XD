/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/pies.js
 * Description : Fetches country-based images via .pies <country> and country
 *               alias handlers in TRESFOR-XD banner style.
 * ============================================================================ */

const fetch = require('node-fetch');
const settings = require('../settings');

const BASE = 'https://api.shizo.top/pies';
const VALID_COUNTRIES = [
    'india',
    'malaysia',
    'thailand',
    'china',
    'indonesia',
    'japan',
    'korea',
    'vietnam'
];

function formatPiesBanner(lines, headerTag = '🥧 𝐏𝐈𝐄𝐒 𝐆𝐀𝐋𝐋𝐄𝐑𝐘') {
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

function normalizeCountry(raw) {
    return String(raw || '').trim().toLowerCase();
}

// --- Fetch Image Buffer from Upstream API ---
async function fetchPiesImageBuffer(country) {
    const normalized = normalizeCountry(country);
    if (!VALID_COUNTRIES.includes(normalized)) {
        throw new Error(`Unsupported country: ${normalized}`);
    }

    const url = `${BASE}/${encodeURIComponent(normalized)}?apikey=shizo`;
    const res = await fetch(url, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
    });

    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('image')) {
        throw new Error('API did not return an image');
    }

    const imageBuffer = await res.buffer();
    if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
        throw new Error('Downloaded image buffer is empty');
    }

    return imageBuffer;
}

// --- Main .pies Command ---
async function piesCommand(sock, chatId, message, args = []) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        const sub = normalizeCountry(Array.isArray(args) && args.length > 0 ? args[0] : '');

        if (!sub) {
            await sock.sendMessage(chatId, {
                text: formatPiesBanner([
                    '⚠️ 𝐌𝐢𝐬𝐬𝐢𝐧𝐠 𝐂𝐨𝐮𝐧𝐭𝐫𝐲',
                    '𝐔𝐬𝐚𝐠𝐞      : *.𝐩𝐢𝐞𝐬 <𝐜𝐨𝐮𝐧𝐭𝐫𝐲>*',
                    `𝐂𝐨𝐮𝐧𝐭𝐫𝐢𝐞𝐬 : ${VALID_COUNTRIES.join(', ')}`
                ], '⚠️ 𝐏𝐈𝐄𝐒 𝐔𝐒𝐀𝐆𝐄')
            }, { quoted: message });
            return;
        }

        if (!VALID_COUNTRIES.includes(sub)) {
            await sock.sendMessage(chatId, {
                text: formatPiesBanner([
                    `❌ 𝐔𝐧𝐬𝐮𝐩𝐩𝐨𝐫𝐭𝐞𝐝 : ${sub}`,
                    `𝐓𝐫𝐲 𝐨𝐧𝐞 𝐨𝐟 : ${VALID_COUNTRIES.join(', ')}`
                ], '⚠️ 𝐈𝐍𝐕𝐀𝐋𝐈𝐃 𝐂𝐎𝐔𝐍𝐓𝐑𝐘')
            }, { quoted: message });
            return;
        }

        const imageBuffer = await fetchPiesImageBuffer(sub);
        await sock.sendMessage(chatId, {
            image: imageBuffer,
            caption: formatPiesBanner([
                `𝐂𝐨𝐮𝐧𝐭𝐫𝐲 : ${sub.toUpperCase()}`,
                `𝐁𝐲      : ${botName}`
            ], '🥧 𝐏𝐈𝐄𝐒 𝐆𝐀𝐋𝐋𝐄𝐑𝐘')
        }, { quoted: message });
    } catch (err) {
        console.error('[PIES] Error in pies command:', err?.message || err);
        try {
            await sock.sendMessage(chatId, {
                text: formatPiesBanner([
                    '❌ 𝐅𝐞𝐭𝐜𝐡 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐟𝐞𝐭𝐜𝐡 𝐢𝐦𝐚𝐠𝐞. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧.'
                ], '⚠️ 𝐏𝐈𝐄𝐒 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
        } catch (sendErr) {
            console.error('[PIES] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

// --- Direct Country Alias Handler ---
async function piesAlias(sock, chatId, message, country) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const normalized = normalizeCountry(country);

    try {
        if (!sock || !chatId || !message?.key) return;

        if (!VALID_COUNTRIES.includes(normalized)) {
            await sock.sendMessage(chatId, {
                text: formatPiesBanner([
                    `❌ 𝐔𝐧𝐬𝐮𝐩𝐩𝐨𝐫𝐭𝐞𝐝 : ${normalized || 'none'}`,
                    `𝐓𝐫𝐲 𝐨𝐧𝐞 𝐨𝐟 : ${VALID_COUNTRIES.join(', ')}`
                ], '⚠️ 𝐈𝐍𝐕𝐀𝐋𝐈𝐃 𝐂𝐎𝐔𝐍𝐓𝐑𝐘')
            }, { quoted: message });
            return;
        }

        const imageBuffer = await fetchPiesImageBuffer(normalized);
        await sock.sendMessage(chatId, {
            image: imageBuffer,
            caption: formatPiesBanner([
                `𝐂𝐨𝐮𝐧𝐭𝐫𝐲 : ${normalized.toUpperCase()}`,
                `𝐁𝐲      : ${botName}`
            ], '🥧 𝐏𝐈𝐄𝐒 𝐆𝐀𝐋𝐋𝐄𝐑𝐘')
        }, { quoted: message });
    } catch (err) {
        console.error(`[PIES] Error in pies alias (${normalized}) command:`, err?.message || err);
        try {
            await sock.sendMessage(chatId, {
                text: formatPiesBanner([
                    '❌ 𝐅𝐞𝐭𝐜𝐡 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐟𝐞𝐭𝐜𝐡 𝐢𝐦𝐚𝐠𝐞. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧.'
                ], '⚠️ 𝐏𝐈𝐄𝐒 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
        } catch (sendErr) {
            console.error('[PIES] Alias error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { piesCommand, piesAlias, VALID_COUNTRIES };
