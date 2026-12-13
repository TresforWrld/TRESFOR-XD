/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/pinterest.js
 * Description : Fetches and sends a real Pinterest image attachment using
 *               Emmy API (apis.emmyhenztech.name.ng) with fallback handling
 *               so WhatsApp renders an image instead of a link preview.
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');

const EMMY_API_BASE = 'https://apis.emmyhenztech.name.ng';
const DEFAULT_NEWSLETTER_JID = '120363426535495815@newsletter';
const DEFAULT_NEWSLETTER_NAME = 'TRESFOR-XD • ANICADE™ TECH';
const DEFAULT_NEWSLETTER_MSG_ID = 101;

const channelInfo = {
    contextInfo: {
        forwardingScore: 999,
        isForwarded: true,
        forwardedNewsletterMessageInfo: {
            newsletterJid: DEFAULT_NEWSLETTER_JID,
            newsletterName: DEFAULT_NEWSLETTER_NAME,
            serverMessageId: DEFAULT_NEWSLETTER_MSG_ID
        }
    }
};

function isPinterestUrl(input = '') {
    return /^https?:\/\/(?:[\w-]+\.)?pin(?:terest)?\.(?:com|it|ca|co\.uk|de|fr|jp|ph|es|au)\//i.test(
        String(input || '').trim()
    );
}

function isLikelyImageUrl(url = '') {
    if (typeof url !== 'string') return false;
    const clean = url.trim();
    if (!/^https?:\/\//i.test(clean)) return false;
    if (/\.(?:mp4|mov|webm|m3u8|mp3|wav|html|php)(?:\?|$)/i.test(clean)) return false;
    return (
        /pinimg\.com/i.test(clean) ||
        /\.(?:jpg|jpeg|png|webp|gif)(?:\?|$)/i.test(clean) ||
        /image|img|photo|thumb|avatar|pin/i.test(clean)
    );
}

function getEmmyApiKey() {
    return String(
        process.env.EMMY_API_KEY ||
        settings.emmyApiKey ||
        global.APIKeys?.[EMMY_API_BASE] ||
        ''
    ).trim();
}

function extractImageCandidates(payload) {
    if (!payload) return [];

    const images = [];
    const seen = new Set();

    const addImage = (url, title = '') => {
        if (typeof url !== 'string') return;
        const cleanUrl = url.trim();
        if (!isLikelyImageUrl(cleanUrl)) return;
        if (seen.has(cleanUrl)) return;
        seen.add(cleanUrl);
        images.push({
            url: cleanUrl,
            type: 'image',
            title: String(title || '').trim()
        });
    };

    const walk = (node, hintTitle = '') => {
        if (!node) return;

        if (typeof node === 'string') {
            if (isLikelyImageUrl(node)) {
                addImage(node, hintTitle);
            }
            return;
        }

        if (Array.isArray(node)) {
            for (const entry of node) {
                walk(entry, hintTitle);
            }
            return;
        }

        if (typeof node === 'object') {
            const title = node.title || node.caption || node.name || node.description || hintTitle;

            // Prioritize explicit image keys first
            for (const key of [
                'image',
                'image_url',
                'imageUrl',
                'img',
                'photo',
                'original',
                'url_orig',
                'thumbnail',
                'thumb',
                'cover',
                'preview',
                'url'
            ]) {
                if (typeof node[key] === 'string' && isLikelyImageUrl(node[key])) {
                    addImage(node[key], title);
                }
            }

            for (const key of ['data', 'result', 'results', 'media', 'items', 'pins', 'images']) {
                if (node[key] !== undefined) {
                    walk(node[key], title);
                }
            }
        }
    };

    walk(payload);
    return images;
}

async function requestJson(url, params = {}, headers = {}, timeout = 15000) {
    const response = await axios.get(url, {
        params,
        headers: {
            'User-Agent': 'TRESFOR-XD/2.0 (ANICADE Tech)',
            Accept: 'application/json, text/plain, */*',
            ...headers
        },
        timeout,
        validateStatus: (status) => status >= 200 && status < 500
    });

    if (response.status >= 400) {
        throw new Error(`HTTP ${response.status} from ${url}`);
    }

    return response.data;
}

async function fetchFromEmmyApi(queryOrUrl) {
    const isUrl = isPinterestUrl(queryOrUrl);
    const apiKey = getEmmyApiKey();

    const candidatePaths = isUrl
        ? [
              '/api/downloaders/pinterest',
              '/api/downloader/pinterest',
              '/api/pinterest/download',
              '/api/pinterestdl',
              '/api/pinterest'
          ]
        : [
              '/api/search/pinterest',
              '/api/pinterest/search',
              '/api/pinterest'
          ];

    const paramKeys = isUrl ? ['url', 'link', 'q'] : ['q', 'query', 'search', 'text'];
    const authHeaders = apiKey
        ? { Authorization: `Bearer ${apiKey}`, 'x-api-key': apiKey, apikey: apiKey }
        : {};

    let lastError = null;

    for (const route of candidatePaths) {
        const endpoint = `${EMMY_API_BASE}${route}`;
        for (const keyName of paramKeys) {
            const params = {
                [keyName]: queryOrUrl,
                ...(apiKey ? { apikey: apiKey, key: apiKey } : {})
            };

            try {
                const data = await requestJson(endpoint, params, authHeaders, 15000);
                const candidates = extractImageCandidates(data);
                if (candidates.length > 0) {
                    return {
                        candidates,
                        source: `Emmy API (${route})`
                    };
                }
            } catch (err) {
                lastError = err;
            }
        }
    }

    throw lastError || new Error('Emmy API returned no Pinterest images');
}

async function fetchFromFallbackApis(queryOrUrl) {
    const isUrl = isPinterestUrl(queryOrUrl);
    const fallbackEndpoints = isUrl
        ? [
              { url: 'https://api.siputzx.my.id/api/d/pinterest', params: { url: queryOrUrl } },
              { url: 'https://api.ryzendesu.vip/api/downloader/pinterest', params: { url: queryOrUrl } },
              { url: 'https://delirius-apiofc.vercel.app/download/pinterestdl', params: { url: queryOrUrl } }
          ]
        : [
              { url: 'https://api.siputzx.my.id/api/s/pinterest', params: { query: queryOrUrl } },
              { url: 'https://delirius-apiofc.vercel.app/search/pinterest', params: { query: queryOrUrl } }
          ];

    for (const entry of fallbackEndpoints) {
        try {
            const data = await requestJson(entry.url, entry.params, {}, 12000);
            const candidates = extractImageCandidates(data);
            if (candidates.length > 0) {
                return {
                    candidates,
                    source: `Fallback (${new URL(entry.url).hostname})`
                };
            }
        } catch (_) {}
    }

    if (isUrl) {
        try {
            const htmlRes = await axios.get(queryOrUrl, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                },
                timeout: 12000
            });
            const html = String(htmlRes.data || '');
            const ogImage = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1];
            const pinImg = html.match(/https?:\/\/i\.pinimg\.com\/[^\s"'<>]+/i)?.[0];

            const scraped = [];
            if (ogImage && isLikelyImageUrl(ogImage)) {
                scraped.push({ url: ogImage, type: 'image', title: 'Pinterest Pin' });
            }
            if (pinImg && isLikelyImageUrl(pinImg) && pinImg !== ogImage) {
                scraped.push({ url: pinImg, type: 'image', title: 'Pinterest Pin' });
            }

            if (scraped.length > 0) {
                return {
                    candidates: scraped,
                    source: 'Fallback (Pinterest Meta)'
                };
            }
        } catch (_) {}
    }

    throw new Error('No Pinterest image found');
}

function isValidImageBuffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 256) return false;
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
    // PNG: 89 50 4E 47
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
    // GIF: GIF87a / GIF89a
    if (buf.subarray(0, 6).toString('ascii').startsWith('GIF8')) return true;
    // WEBP: RIFF....WEBP
    if (
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
        return true;
    }
    return false;
}

async function downloadValidImage(candidates = []) {
    for (const item of candidates.slice(0, 6)) {
        try {
            const res = await axios.get(item.url, {
                responseType: 'arraybuffer',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    Referer: 'https://www.pinterest.com/',
                    Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
                },
                timeout: 20000
            });
            const contentType = String(res.headers?.['content-type'] || '').toLowerCase();
            const buffer = Buffer.from(res.data);

            if (contentType.startsWith('image/') || isValidImageBuffer(buffer)) {
                return { buffer, item };
            }
        } catch (_) {
            // Try next image candidate
        }
    }
    throw new Error('Could not download a valid image buffer');
}

async function pinterestCommand(sock, chatId, message, args = []) {
    const prefix = settings.prefix || '.';
    const rawArg = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
    const quotedText =
        message?.message?.extendedTextMessage?.contextInfo?.quotedMessage?.conversation ||
        message?.message?.extendedTextMessage?.contextInfo?.quotedMessage?.extendedTextMessage?.text ||
        '';
    const query = (rawArg || quotedText || '').trim();

    if (!query) {
        return await sock.sendMessage(
            chatId,
            {
                text: [
                    'PINTEREST IMAGE',
                    `┣ ❏ Usage   : ${prefix}pin <query or pin link>`,
                    `┣ ❏ Example : ${prefix}pin cyberpunk anime`,
                    `┣ ❏ Example : ${prefix}pin https://pin.it/xxxxxx`
                ].join('\n'),
                ...channelInfo
            },
            { quoted: message }
        );
    }

    try {
        let fetched;
        try {
            fetched = await fetchFromEmmyApi(query);
        } catch (emmyErr) {
            console.warn('[PINTEREST] Emmy API fallback:', emmyErr?.message || emmyErr);
            fetched = await fetchFromFallbackApis(query);
        }

        const { buffer, item } = await downloadValidImage(fetched.candidates);

        const captionLines = [
            'PINTEREST IMAGE',
            `┣ ❏ Query  : ${query.slice(0, 50)}`,
            `┣ ❏ Source : ${fetched.source}`
        ];
        if (item.title) {
            captionLines.push(`┣ ❏ Title  : ${item.title.slice(0, 60)}`);
        }

        await sock.sendMessage(
            chatId,
            {
                image: buffer,
                caption: captionLines.join('\n'),
                ...channelInfo
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[PINTEREST] Image fetch failed:', error?.message || error);
        await sock.sendMessage(
            chatId,
            {
                text: [
                    'PINTEREST IMAGE',
                    `┣ ❏ Query  : ${query.slice(0, 50)}`,
                    `┣ ❏ Status : No image could be loaded right now.`
                ].join('\n'),
                ...channelInfo
            },
            { quoted: message }
        );
    }
}

module.exports = pinterestCommand;
