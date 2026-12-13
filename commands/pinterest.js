/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/pinterest.js
 * Description : Fetches Pinterest images/videos/search media using Emmy API
 *               (apis.emmyhenztech.name.ng) with multi-route probing and
 *               fallback handling.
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

function getEmmyApiKey() {
    return String(
        process.env.EMMY_API_KEY ||
        settings.emmyApiKey ||
        global.APIKeys?.[EMMY_API_BASE] ||
        ''
    ).trim();
}

function extractMediaItems(payload) {
    if (!payload) return [];

    const items = [];
    const seen = new Set();

    const addCandidate = (url, type = 'image', title = '') => {
        if (typeof url !== 'string') return;
        const cleanUrl = url.trim();
        if (!/^https?:\/\//i.test(cleanUrl)) return;
        if (seen.has(cleanUrl)) return;
        seen.add(cleanUrl);

        const isVideo =
            type === 'video' ||
            /\.(?:mp4|mov|webm|m3u8)(?:\?|$)/i.test(cleanUrl) ||
            /video/i.test(String(type));

        items.push({
            url: cleanUrl,
            type: isVideo ? 'video' : 'image',
            title: String(title || '').trim()
        });
    };

    const walk = (node, hintTitle = '') => {
        if (!node) return;

        if (typeof node === 'string') {
            if (/^https?:\/\//i.test(node) && /\.(?:jpg|jpeg|png|webp|gif|mp4|mov|webm)/i.test(node)) {
                addCandidate(node, '', hintTitle);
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

            // Direct video fields
            for (const key of ['video', 'video_url', 'videoUrl', 'mp4', 'download_url', 'downloadUrl', 'hd', 'sd']) {
                if (typeof node[key] === 'string' && /^https?:\/\//i.test(node[key])) {
                    addCandidate(node[key], 'video', title);
                }
            }

            // Direct image fields
            for (const key of ['image', 'image_url', 'imageUrl', 'img', 'thumbnail', 'thumb', 'cover', 'url']) {
                if (typeof node[key] === 'string' && /^https?:\/\//i.test(node[key])) {
                    addCandidate(node[key], 'image', title);
                }
            }

            // Nested collections
            for (const key of ['data', 'result', 'results', 'media', 'items', 'pins', 'images', 'videos']) {
                if (node[key] !== undefined) {
                    walk(node[key], title);
                }
            }
        }
    };

    walk(payload);

    // Prefer videos first when downloading a specific pin URL, otherwise keep order
    items.sort((a, b) => (a.type === b.type ? 0 : a.type === 'video' ? -1 : 1));
    return items;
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
                const parsed = extractMediaItems(data);
                if (parsed.length > 0) {
                    return {
                        items: parsed,
                        source: `Emmy API (${route})`
                    };
                }
            } catch (err) {
                lastError = err;
            }
        }
    }

    throw lastError || new Error('Emmy API returned no Pinterest media');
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
            const parsed = extractMediaItems(data);
            if (parsed.length > 0) {
                return {
                    items: parsed,
                    source: `Fallback (${new URL(entry.url).hostname})`
                };
            }
        } catch (_) {
            // Try next fallback endpoint
        }
    }

    // Direct HTML meta-tag fallback for public Pinterest pin URLs
    if (isUrl) {
        try {
            const htmlRes = await axios.get(queryOrUrl, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                },
                timeout: 12000
            });
            const html = String(htmlRes.data || '');
            const videoMatch =
                html.match(/https?:\/\/v1\.pinimg\.com\/videos\/[^\s"'<>]+\.mp4/i) ||
                html.match(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i);
            const imageMatch =
                html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);

            const scraped = [];
            if (videoMatch) {
                scraped.push({ url: videoMatch[1] || videoMatch[0], type: 'video', title: 'Pinterest Video' });
            }
            if (imageMatch?.[1]) {
                scraped.push({ url: imageMatch[1], type: 'image', title: 'Pinterest Pin' });
            }

            if (scraped.length > 0) {
                return {
                    items: scraped,
                    source: 'Fallback (Pinterest Meta)'
                };
            }
        } catch (_) {}
    }

    throw new Error('All Pinterest providers failed');
}

async function downloadBuffer(mediaUrl) {
    const res = await axios.get(mediaUrl, {
        responseType: 'arraybuffer',
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Referer: 'https://www.pinterest.com/'
        },
        timeout: 25000
    });
    return Buffer.from(res.data);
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
                    'PINTEREST MEDIA',
                    `┣ ❏ Usage: ${prefix}pin <pinterest url or search>`,
                    `┣ ❏ Example: ${prefix}pin anime aesthetic wallpaper`,
                    `┣ ❏ Example: ${prefix}pin https://pin.it/xxxxxx`
                ].join('\n'),
                ...channelInfo
            },
            { quoted: message }
        );
    }

    try {
        let result;
        try {
            result = await fetchFromEmmyApi(query);
        } catch (emmyErr) {
            console.warn('[PINTEREST] Emmy API fallback triggered:', emmyErr?.message || emmyErr);
            result = await fetchFromFallbackApis(query);
        }

        const chosen = result.items[0];
        if (!chosen?.url) {
            throw new Error('No downloadable media URL found');
        }

        const buffer = await downloadBuffer(chosen.url);
        const captionLines = [
            'PINTEREST RESULT',
            `┣ ❏ Query  : ${query}`,
            `┣ ❏ Type   : ${chosen.type.toUpperCase()}`,
            `┣ ❏ Source : ${result.source}`
        ];
        if (chosen.title) {
            captionLines.push(`┣ ❏ Title  : ${chosen.title.slice(0, 80)}`);
        }

        if (chosen.type === 'video') {
            await sock.sendMessage(
                chatId,
                {
                    video: buffer,
                    mimetype: 'video/mp4',
                    caption: captionLines.join('\n'),
                    ...channelInfo
                },
                { quoted: message }
            );
        } else {
            await sock.sendMessage(
                chatId,
                {
                    image: buffer,
                    caption: captionLines.join('\n'),
                    ...channelInfo
                },
                { quoted: message }
            );
        }
    } catch (error) {
        console.error('[PINTEREST] Error:', error?.message || error);
        await sock.sendMessage(
            chatId,
            {
                text: [
                    'PINTEREST ERROR',
                    `┣ ❏ Query  : ${query}`,
                    `┣ ❏ Reason : Could not fetch Pinterest media right now.`
                ].join('\n'),
                ...channelInfo
            },
            { quoted: message }
        );
    }
}

module.exports = pinterestCommand;
