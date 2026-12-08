const axios = require('axios');
const yts = require('yt-search');

const AXIOS_DEFAULTS = {
    timeout: 60000,
    maxRedirects: 5,
    headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'application/json, text/plain, */*'
    }
};

function formatBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

async function tryRequest(getter, attempts = 2) {
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            return await getter();
        } catch (err) {
            lastError = err;
            if (attempt < attempts) {
                await new Promise(r => setTimeout(r, 800 * attempt));
            }
        }
    }
    throw lastError;
}

function extractVideoPayload(payload, fallbackTitle = '') {
    if (!payload || typeof payload !== 'object') return null;

    const candidates = [
        payload.downloadURL,
        payload.download_url,
        payload.download,
        payload.mp4,
        payload.url,
        payload.data?.downloadURL,
        payload.data?.download_url,
        payload.data?.download,
        payload.data?.mp4,
        payload.data?.url,
        payload.result?.downloadURL,
        payload.result?.download_url,
        payload.result?.download,
        payload.result?.mp4,
        payload.result?.url
    ];

    const downloadUrl = candidates.find(
        (item) => typeof item === 'string' && /^https?:\/\//i.test(item.trim())
    );

    if (!downloadUrl) return null;

    const title =
        payload.title ||
        payload.data?.title ||
        payload.result?.title ||
        fallbackTitle ||
        'Video';

    return {
        download: downloadUrl.trim(),
        title
    };
}

async function queryProvider(name, urlBuilder, youtubeUrl, fallbackTitle) {
    const endpoint = urlBuilder(youtubeUrl);
    const res = await tryRequest(() => axios.get(endpoint, AXIOS_DEFAULTS), 2);
    const parsed = extractVideoPayload(res?.data, fallbackTitle);
    if (!parsed) {
        throw new Error(`${name} returned no valid MP4 URL`);
    }
    return parsed;
}

async function downloadVideoBuffer(downloadUrl) {
    const res = await tryRequest(
        () => axios.get(downloadUrl, {
            ...AXIOS_DEFAULTS,
            responseType: 'arraybuffer',
            timeout: 120000,
            headers: {
                ...AXIOS_DEFAULTS.headers,
                'Referer': 'https://www.youtube.com/'
            }
        }),
        2
    );

    const contentType = String(res.headers?.['content-type'] || '').toLowerCase();
    const buffer = Buffer.from(res.data);

    // Reject empty payloads or HTML/JSON error pages
    if (!buffer.length || buffer.length < 1024 || contentType.includes('text/html') || contentType.includes('application/json')) {
        throw new Error('Download source returned invalid or non-video content');
    }

    return buffer;
}

function getProviders() {
    const providers = [];

    // Optional custom/env endpoint first if configured (e.g. https://your-api.example.com/ytmp4?url=)
    if (process.env.YT_MP4_API_URL) {
        providers.push({
            name: 'CustomEnvAPI',
            fetch: (url, title) => queryProvider(
                'CustomEnvAPI',
                (ytUrl) => `${process.env.YT_MP4_API_URL}${encodeURIComponent(ytUrl)}`,
                url,
                title
            )
        });
    }

    providers.push(
        {
            name: 'EliteProTech',
            fetch: (url, title) => queryProvider(
                'EliteProTech',
                (ytUrl) => `https://eliteprotech-apis.zone.id/ytdown?url=${encodeURIComponent(ytUrl)}&format=mp4`,
                url,
                title
            )
        },
        {
            name: 'Yupra',
            fetch: (url, title) => queryProvider(
                'Yupra',
                (ytUrl) => `https://api.yupra.my.id/api/downloader/ytmp4?url=${encodeURIComponent(ytUrl)}`,
                url,
                title
            )
        },
        {
            name: 'Okatsu',
            fetch: (url, title) => queryProvider(
                'Okatsu',
                (ytUrl) => `https://okatsu-rolezapiiz.vercel.app/downloader/ytmp4?url=${encodeURIComponent(ytUrl)}`,
                url,
                title
            )
        },
        {
            name: 'Siputzx',
            fetch: (url, title) => queryProvider(
                'Siputzx',
                (ytUrl) => `https://api.siputzx.my.id/api/d/ytmp4?url=${encodeURIComponent(ytUrl)}`,
                url,
                title
            )
        }
    );

    return providers;
}

async function videoCommand(sock, chatId, message) {
    try {
        const text = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
        const searchQuery = text.split(' ').slice(1).join(' ').trim();

        if (!searchQuery) {
            await sock.sendMessage(chatId, {
                text: formatBanner(['𝐖𝐡𝐚𝐭 𝐯𝐢𝐝𝐞𝐨 𝐝𝐨 𝐲𝐨𝐮 𝐰𝐚𝐧𝐭 𝐭𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝?', '𝐄𝐱𝐚𝐦𝐩𝐥𝐞: .𝐯𝐢𝐝𝐞𝐨 𝐬𝐡𝐨𝐫𝐭 𝐟𝐢𝐥𝐦'])
            }, { quoted: message });
            return;
        }

        let videoUrl = '';
        let videoTitle = '';
        let videoThumbnail = '';

        if (searchQuery.startsWith('http://') || searchQuery.startsWith('https://')) {
            videoUrl = searchQuery;
        } else {
            const { videos } = await yts(searchQuery);
            if (!videos || videos.length === 0) {
                await sock.sendMessage(chatId, {
                    text: formatBanner(['❌ 𝐍𝐨 𝐯𝐢𝐝𝐞𝐨𝐬 𝐟𝐨𝐮𝐧𝐝!'])
                }, { quoted: message });
                return;
            }
            videoUrl = videos[0].url;
            videoTitle = videos[0].title;
            videoThumbnail = videos[0].thumbnail;
        }

        const ytMatch = videoUrl.match(/(?:https?:\/\/)?(?:youtu\.be\/|(?:www\.|m\.)?youtube\.com\/(?:watch\?v=|v\/|embed\/|shorts\/|playlist\?list=)?)([a-zA-Z0-9_-]{11})/i);
        if (!ytMatch) {
            await sock.sendMessage(chatId, {
                text: formatBanner(['❌ 𝐓𝐡𝐢𝐬 𝐢𝐬 𝐧𝐨𝐭 𝐚 𝐯𝐚𝐥𝐢𝐝 𝐘𝐨𝐮𝐓𝐮𝐛𝐞 𝐥𝐢𝐧𝐤!'])
            }, { quoted: message });
            return;
        }

        const ytId = ytMatch[1];
        const normalizedUrl = `https://www.youtube.com/watch?v=${ytId}`;

        // Send thumbnail preview first
        try {
            const thumb = videoThumbnail || `https://i.ytimg.com/vi/${ytId}/sddefault.jpg`;
            const captionTitle = videoTitle || searchQuery;
            await sock.sendMessage(chatId, {
                image: { url: thumb },
                caption: formatBanner([`𝐓𝐢𝐭𝐥𝐞   : ${captionTitle}`, '𝐒𝐭𝐚𝐭𝐮𝐬 : 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝𝐢𝐧𝐠...'])
            }, { quoted: message });
        } catch (e) {
            console.error('[VIDEO] thumb error:', e?.message || e);
        }

        const providers = getProviders();
        let videoBuffer = null;
        let finalTitle = videoTitle || 'Video';
        let usedSource = '';

        for (const provider of providers) {
            try {
                const info = await provider.fetch(normalizedUrl, finalTitle);
                videoBuffer = await downloadVideoBuffer(info.download);
                finalTitle = info.title || finalTitle;
                usedSource = provider.name;
                break;
            } catch (err) {
                console.log(`[VIDEO] ${provider.name} failed:`, err?.message || err);
            }
        }

        if (!videoBuffer) {
            throw new Error('All download sources failed or returned invalid video data.');
        }

        const safeFileName = `${finalTitle.replace(/[^\w\s-]/g, '').trim() || 'video'}.mp4`;

        await sock.sendMessage(chatId, {
            video: videoBuffer,
            mimetype: 'video/mp4',
            fileName: safeFileName,
            caption: formatBanner([
                `𝐓𝐢𝐭𝐥𝐞   : ${finalTitle}`,
                `𝐒𝐨𝐮𝐫𝐜𝐞 : ${usedSource}`,
                `𝐁𝐲     : 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃`
            ])
        }, { quoted: message });

    } catch (error) {
        console.error('[VIDEO] Command Error:', error?.message || error);

        let errorLine = '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐯𝐢𝐝𝐞𝐨.';
        if (error.response?.status === 451 || error.status === 451) {
            errorLine = '❌ 𝐂𝐨𝐧𝐭𝐞𝐧𝐭 𝐮𝐧𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞 (𝟒𝟓𝟏).';
        } else if (error.message) {
            errorLine = `❌ ${error.message}`;
        }

        await sock.sendMessage(chatId, {
            text: formatBanner([errorLine])
        }, { quoted: message });
    }
}

module.exports = videoCommand;
