/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/pies.js
 * Description : Fetches country-based images via .pies <country> and country
 *               alias handlers with fallback sources, uncropped sending,
 *               silent mentions, and TRESFOR-XD banner style.
 * ============================================================================ */

const axios = require('axios');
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

const FALLBACK_IMAGES = [
    'https://i.imgur.com/2wzGhpF.jpeg',
    'https://img.magnific.com/free-photo/anime-moon-landscape_23-2151645871.jpg?semt=ais_hybrid&w=740&q=80'
];

const REQUEST_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'image/avif,image/webp,image/apng,image/*,application/json,*/*;q=0.8'
};

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function resolveSilentMentionJid(message) {
    const raw =
        message?.key?.participant ||
        message?.key?.participantPn ||
        message?.participant ||
        message?.key?.remoteJid ||
        '';
    const trimmed = String(raw).trim();
    if (!trimmed) return '';
    return trimmed.includes('@') ? trimmed : `${trimmed}@s.whatsapp.net`;
}

function buildSilentMentionOptions(message, extraMentions = []) {
    const mentionJid = resolveSilentMentionJid(message);
    const merged = [...extraMentions.filter(Boolean), ...(mentionJid ? [mentionJid] : [])];
    const uniqueMentions = Array.from(new Set(merged));
    return uniqueMentions.length > 0 ? { mentions: uniqueMentions } : {};
}

function formatPiesBanner(lines, headerTag = '🥧 𝐏𝐈𝐄𝐒 𝐆𝐀𝐋𝐋𝐄𝐑𝐘') {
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

function normalizeCountry(raw) {
    return String(raw || '').trim().toLowerCase();
}

function isValidImageBuffer(buf, contentType = '') {
    if (!Buffer.isBuffer(buf) || buf.length < 1024) return false;
    const ct = String(contentType || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) {
        return false;
    }
    const head = buf.slice(0, 64).toString('utf8').trim().toLowerCase();
    if (head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('{')) {
        return false;
    }
    return true;
}

async function downloadImageFromUrl(url) {
    if (!url || !/^https?:\/\//i.test(url)) return null;
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 20000,
        maxRedirects: 5,
        headers: REQUEST_HEADERS
    });
    const buf = Buffer.from(res.data || '');
    const ct = res.headers?.['content-type'] || '';
    return isValidImageBuffer(buf, ct) ? buf : null;
}

async function fetchFromShizo(country) {
    const apiKey = encodeURIComponent(settings?.shizoApiKey || settings?.apiKey || 'shizo');
    const url = `${BASE}/${encodeURIComponent(country)}?apikey=${apiKey}`;

    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 18000,
        maxRedirects: 5,
        validateStatus: () => true,
        headers: REQUEST_HEADERS
    });

    const ct = String(res.headers?.['content-type'] || '').toLowerCase();
    const rawBuf = Buffer.from(res.data || '');

    if (res.status >= 200 && res.status < 300 && isValidImageBuffer(rawBuf, ct)) {
        return rawBuf;
    }

    if (ct.includes('application/json')) {
        try {
            const json = JSON.parse(rawBuf.toString('utf8'));
            const candidateUrl = json?.url || json?.image || json?.data?.url || json?.result?.url;
            if (candidateUrl) {
                const linkedBuf = await downloadImageFromUrl(String(candidateUrl));
                if (linkedBuf) return linkedBuf;
            }
        } catch (_) {}
    }

    throw new Error(`Shizo API returned HTTP ${res.status}`);
}

async function fetchFromBackupApis() {
    try {
        const res = await axios.get('https://api.waifu.pics/sfw/waifu', {
            timeout: 15000,
            headers: REQUEST_HEADERS
        });
        const imgBuf = await downloadImageFromUrl(res?.data?.url);
        if (imgBuf) return imgBuf;
    } catch (_) {}

    for (const fallbackUrl of FALLBACK_IMAGES) {
        try {
            const imgBuf = await downloadImageFromUrl(fallbackUrl);
            if (imgBuf) return imgBuf;
        } catch (_) {}
    }

    return null;
}

async function fetchPiesImageBuffer(country) {
    const normalized = normalizeCountry(country);
    if (!VALID_COUNTRIES.includes(normalized)) {
        throw new Error(`Unsupported country: ${normalized}`);
    }

    try {
        return await fetchFromShizo(normalized);
    } catch (primaryErr) {
        console.warn(`[PIES] Primary API failed for "${normalized}" (${primaryErr?.message || primaryErr}), trying backup...`);
        const backupBuf = await fetchFromBackupApis();
        if (backupBuf) return backupBuf;
        throw primaryErr;
    }
}

async function piesCommand(sock, chatId, message, args = []) {
    const botName = getBrandTitle();
    const mentionOpts = buildSilentMentionOptions(message);

    try {
        if (!sock || !chatId || !message?.key) return;

        const sub = normalizeCountry(Array.isArray(args) && args.length > 0 ? args[0] : '');

        if (!sub) {
            await sock.sendMessage(chatId, {
                text: formatPiesBanner([
                    '⚠️ 𝐌𝐢𝐬𝐬𝐢𝐧𝐠 𝐂𝐨𝐮𝐧𝐭𝐫𝐲',
                    '𝐔𝐬𝐚𝐠𝐞      : *.𝐩𝐢𝐞𝐬 <𝐜𝐨𝐮𝐧𝐭𝐫𝐲>*',
                    `𝐂𝐨𝐮𝐧𝐭𝐫𝐢𝐞𝐬 : ${VALID_COUNTRIES.join(', ')}`
                ], '⚠️ 𝐏𝐈𝐄𝐒 𝐔𝐒𝐀𝐆𝐄'),
                ...mentionOpts
            });
            return;
        }

        if (!VALID_COUNTRIES.includes(sub)) {
            await sock.sendMessage(chatId, {
                text: formatPiesBanner([
                    `❌ 𝐔𝐧𝐬𝐮𝐩𝐩𝐨𝐫𝐭𝐞𝐝 : ${sub}`,
                    `𝐓𝐫𝐲 𝐨𝐧𝐞 𝐨𝐟 : ${VALID_COUNTRIES.join(', ')}`
                ], '⚠️ 𝐈𝐍𝐕𝐀𝐋𝐈𝐃 𝐂𝐎𝐔𝐍𝐓𝐑𝐘'),
                ...mentionOpts
            });
            return;
        }

        const imageBuffer = await fetchPiesImageBuffer(sub);
        await sock.sendMessage(chatId, {
            image: imageBuffer,
            caption: formatPiesBanner([
                `𝐂𝐨𝐮𝐧𝐭𝐫𝐲 : ${sub.toUpperCase()}`,
                `𝐁𝐲      : ${botName}`
            ], '🥧 𝐏𝐈𝐄𝐒 𝐆𝐀𝐋𝐋𝐄𝐑𝐘'),
            ...mentionOpts
        });
    } catch (err) {
        console.error('[PIES] Error in pies command:', err?.message || err);
        try {
            await sock.sendMessage(chatId, {
                text: formatPiesBanner([
                    '❌ 𝐅𝐞𝐭𝐜𝐡 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐟𝐞𝐭𝐜𝐡 𝐢𝐦𝐚𝐠𝐞 𝐟𝐫𝐨𝐦 𝐮𝐩𝐬𝐭𝐫𝐞𝐚𝐦 𝐨𝐫 𝐛𝐚𝐜𝐤𝐮𝐩 𝐬𝐨𝐮𝐫𝐜𝐞𝐬.'
                ], '⚠️ 𝐏𝐈𝐄𝐒 𝐄𝐑𝐑𝐎𝐑'),
                ...mentionOpts
            });
        } catch (sendErr) {
            console.error('[PIES] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

async function piesAlias(sock, chatId, message, country) {
    const botName = getBrandTitle();
    const normalized = normalizeCountry(country);
    const mentionOpts = buildSilentMentionOptions(message);

    try {
        if (!sock || !chatId || !message?.key) return;

        if (!VALID_COUNTRIES.includes(normalized)) {
            await sock.sendMessage(chatId, {
                text: formatPiesBanner([
                    `❌ 𝐔𝐧𝐬𝐮𝐩𝐩𝐨𝐫𝐭𝐞𝐝 : ${normalized || 'none'}`,
                    `𝐓𝐫𝐲 𝐨𝐧𝐞 𝐨𝐟 : ${VALID_COUNTRIES.join(', ')}`
                ], '⚠️ 𝐈𝐍𝐕𝐀𝐋𝐈𝐃 𝐂𝐎𝐔𝐍𝐓𝐑𝐘'),
                ...mentionOpts
            });
            return;
        }

        const imageBuffer = await fetchPiesImageBuffer(normalized);
        await sock.sendMessage(chatId, {
            image: imageBuffer,
            caption: formatPiesBanner([
                `𝐂𝐨𝐮𝐧𝐭𝐫𝐲 : ${normalized.toUpperCase()}`,
                `𝐁𝐲      : ${botName}`
            ], '🥧 𝐏𝐈𝐄𝐒 𝐆𝐀𝐋𝐋𝐄𝐑𝐘'),
            ...mentionOpts
        });
    } catch (err) {
        console.error(`[PIES] Error in pies alias (${normalized}) command:`, err?.message || err);
        try {
            await sock.sendMessage(chatId, {
                text: formatPiesBanner([
                    '❌ 𝐅𝐞𝐭𝐜𝐡 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐟𝐞𝐭𝐜𝐡 𝐢𝐦𝐚𝐠𝐞 𝐟𝐫𝐨𝐦 𝐮𝐩𝐬𝐭𝐫𝐞𝐚𝐦 𝐨𝐫 𝐛𝐚𝐜𝐤𝐮𝐩 𝐬𝐨𝐮𝐫𝐜𝐞𝐬.'
                ], '⚠️ 𝐏𝐈𝐄𝐒 𝐄𝐑𝐑𝐎𝐑'),
                ...mentionOpts
            });
        } catch (sendErr) {
            console.error('[PIES] Alias error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { piesCommand, piesAlias, VALID_COUNTRIES };
