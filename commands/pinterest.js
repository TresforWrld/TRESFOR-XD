/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/pinterest.js
 * Description : Downloads Pinterest images and videos from pin links or
 *               pin.it short URLs via Emmy API.
 * ============================================================================ */

const axios = require('axios');
const { formatCard, formatError } = require('../lib/uiFormat');

const ENDPOINT = 'https://apis.emmyhenztech.name.ng/api/pinterest-dl';
const PIN_URL_REGEX = /(https?:\/\/(?:www\.|[a-z]{2}\.)?pinterest\.[a-z.]+\/[^\s]+|https?:\/\/pin\.it\/[^\s]+)/i;

async function fetchPinterestMedia(pinUrl) {
    const { data } = await axios.get(ENDPOINT, {
        params: { pinUrl },
        timeout: 15000
    });
    return data;
}

function extractMediaItems(payload) {
    const root = payload?.result ?? payload?.data ?? payload;
    const candidates = [];

    const pushCandidate = (url, typeHint = '') => {
        if (typeof url !== 'string') return;
        const clean = url.trim();
        if (!/^https?:\/\//i.test(clean)) return;

        const lower = clean.toLowerCase();
        const isVideo =
            typeHint === 'video' ||
            lower.includes('.mp4') ||
            lower.includes('/videos/') ||
            lower.includes('v.pinimg.com');

        candidates.push({
            url: clean,
            type: isVideo ? 'video' : 'image'
        });
    };

    if (Array.isArray(root)) {
        for (const item of root) {
            if (typeof item === 'string') {
                pushCandidate(item);
            } else if (item && typeof item === 'object') {
                pushCandidate(item.video || item.videoUrl || item.url || item.download || item.src, 'video');
                pushCandidate(item.image || item.imageUrl || item.thumb || item.thumbnail || item.url || item.src, 'image');
            }
        }
    } else if (root && typeof root === 'object') {
        if (Array.isArray(root.medias)) {
            for (const m of root.medias) {
                pushCandidate(m?.url || m?.src, /video/i.test(m?.type || '') ? 'video' : 'image');
            }
        }
        if (Array.isArray(root.videos)) {
            for (const v of root.videos) {
                pushCandidate(typeof v === 'string' ? v : (v?.url || v?.src), 'video');
            }
        }
        if (Array.isArray(root.images)) {
            for (const img of root.images) {
                pushCandidate(typeof img === 'string' ? img : (img?.url || img?.src), 'image');
            }
        }

        pushCandidate(root.video || root.video_url || root.videoUrl || root.mp4, 'video');
        pushCandidate(root.image || root.image_url || root.imageUrl || root.url || root.download || root.src, 'image');
    }

    // Deduplicate while preferring videos first when both exist
    const seen = new Set();
    const unique = [];
    for (const item of candidates) {
        if (seen.has(item.url)) continue;
        seen.add(item.url);
        unique.push(item);
    }

    unique.sort((a, b) => (a.type === b.type ? 0 : a.type === 'video' ? -1 : 1));
    return unique;
}

function extractPinUrl(message, args = []) {
    const joinedArgs = Array.isArray(args) ? args.join(' ') : String(args || '');
    const quotedText =
        message?.message?.extendedTextMessage?.contextInfo?.quotedMessage?.conversation ||
        message?.message?.extendedTextMessage?.contextInfo?.quotedMessage?.extendedTextMessage?.text ||
        '';

    for (const source of [joinedArgs, quotedText]) {
        const match = String(source || '').match(PIN_URL_REGEX);
        if (match?.[1]) {
            return match[1].replace(/[)>.,!?]+$/, '');
        }
    }
    return '';
}

async function pinterestCommand(sock, chatId, message, args = []) {
    const pinUrl = extractPinUrl(message, args);

    if (!pinUrl) {
        await sock.sendMessage(chatId, {
            text: formatCard('PINTEREST DL', [
                'Usage   : *.pin <pinterest_url>*',
                'Example : *.pin https://pin.it/xxxxxxx*',
                'Tip     : You can also reply to a pin link with *.pin*.'
            ])
        }, { quoted: message });
        return;
    }

    try {
        const data = await fetchPinterestMedia(pinUrl);
        const items = extractMediaItems(data);

        if (!items.length) {
            await sock.sendMessage(chatId, {
                text: formatError('NO MEDIA FOUND', 'Could not find downloadable media for that Pinterest link.')
            }, { quoted: message });
            return;
        }

        const chosen = items[0];
        const root = data?.result ?? data?.data ?? data ?? {};
        const title = String(root?.title || root?.caption || root?.description || 'Pinterest Pin').trim().slice(0, 120);

        const mediaRes = await axios.get(chosen.url, {
            responseType: 'arraybuffer',
            timeout: 25000,
            maxContentLength: 50 * 1024 * 1024
        });

        const buffer = Buffer.from(mediaRes.data);
        const caption = formatCard('PINTEREST', [
            `Title : ${title}`,
            `Type  : ${chosen.type.toUpperCase()}`
        ]);

        if (chosen.type === 'video') {
            await sock.sendMessage(chatId, {
                video: buffer,
                mimetype: 'video/mp4',
                caption
            }, { quoted: message });
        } else {
            await sock.sendMessage(chatId, {
                image: buffer,
                caption
            }, { quoted: message });
        }
    } catch (err) {
        console.warn('[PINTEREST] Download failed:', err?.message || err);
        await sock.sendMessage(chatId, {
            text: formatError('PINTEREST ERROR', 'Failed to download Pinterest media. Check the link or try again later.')
        }, { quoted: message });
    }
}

module.exports = pinterestCommand;
