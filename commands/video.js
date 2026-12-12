/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/video.js  (patched)
 * Description : Searches YouTube and downloads MP4 video using a multi-provider
 *               fallback. Every provider failure is now logged, the file is
 *               downloaded to a buffer and validated before sending.
 *
 * Optional env vars (set in the Katabump panel):
 *   COBALT_API_URL  - your own / a keyed Cobalt instance (default: api.cobalt.tools)
 *   COBALT_API_KEY  - API key for that instance, if it needs one
 *   YTDLP_PATH      - path to a yt-dlp binary (default: "yt-dlp" from PATH)
 * ============================================================================ */

const axios = require('axios');
const yts = require('yt-search');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { formatCard, formatError } = require('../lib/uiFormat');

const MAX_DOWNLOAD_BYTES = 80 * 1024 * 1024; // refuse anything bigger
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;    // bigger than this is sent as a document
const MIN_VALID_BYTES = 10 * 1024;           // smaller than this is an error page, not a video
const MAX_MINUTES = 20;

const COBALT_API_URL = process.env.COBALT_API_URL || 'https://api.cobalt.tools/';
const COBALT_API_KEY = process.env.COBALT_API_KEY || '';
const YTDLP_PATH = process.env.YTDLP_PATH || 'yt-dlp';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

let ytdlpMissing = false;

function describeError(err) {
    if (err?.response) {
        let body = '';
        try {
            body = typeof err.response.data === 'string'
                ? err.response.data
                : JSON.stringify(err.response.data);
        } catch (_) {}
        return `HTTP ${err.response.status} ${String(body).slice(0, 120)}`.trim();
    }
    return err?.message || String(err);
}

function extractVideoId(url) {
    const m = String(url).match(/(?:youtu\.be\/|v=|\/shorts\/|\/embed\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
}

// ---------------------------------------------------------------------------
// Download helper: fetch a URL into a validated Buffer
// ---------------------------------------------------------------------------
async function downloadBuffer(url) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 120000,
        maxContentLength: MAX_DOWNLOAD_BYTES,
        maxBodyLength: MAX_DOWNLOAD_BYTES,
        headers: { 'User-Agent': UA },
        validateStatus: (s) => s >= 200 && s < 300
    });

    const contentType = String(res.headers?.['content-type'] || '');
    const buffer = Buffer.from(res.data);

    if (/text\/html|application\/json/i.test(contentType)) {
        throw new Error(`link returned ${contentType} instead of a video`);
    }
    if (buffer.length < MIN_VALID_BYTES) {
        throw new Error(`file too small (${buffer.length} bytes)`);
    }
    return buffer;
}

// ---------------------------------------------------------------------------
// Providers. Each returns { buffer } or { url }.
// ---------------------------------------------------------------------------
async function providerYtDlp(youtubeUrl) {
    if (ytdlpMissing) throw new Error('yt-dlp not installed (skipped)');

    const tmpDir = path.join(process.cwd(), 'temp');
    try { fs.mkdirSync(tmpDir, { recursive: true }); } catch (_) {}
    const outPath = path.join(tmpDir, `video_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.mp4`);

    const args = [
        '-f', 'best[ext=mp4][height<=720]/best[height<=720]/best',
        '--no-playlist',
        '--max-filesize', '80M',
        '--no-warnings',
        '-o', outPath,
        youtubeUrl
    ];

    await new Promise((resolve, reject) => {
        execFile(YTDLP_PATH, args, { timeout: 150000 }, (err, _stdout, stderr) => {
            if (err) {
                if (err.code === 'ENOENT') {
                    ytdlpMissing = true;
                    return reject(new Error('yt-dlp not installed (skipped)'));
                }
                const last = String(stderr || err.message).split('\n').filter(Boolean).pop();
                return reject(new Error(last || 'yt-dlp failed'));
            }
            resolve();
        });
    });

    try {
        const buffer = fs.readFileSync(outPath);
        if (buffer.length < MIN_VALID_BYTES) throw new Error('yt-dlp produced an empty file');
        return { buffer };
    } finally {
        try { fs.unlinkSync(outPath); } catch (_) {}
    }
}

async function providerCobalt(youtubeUrl) {
    const headers = {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': UA
    };
    if (COBALT_API_KEY) headers['Authorization'] = `Api-Key ${COBALT_API_KEY}`;

    const res = await axios.post(
        COBALT_API_URL,
        { url: youtubeUrl, videoQuality: '720' },
        { timeout: 20000, headers }
    );

    const data = res?.data || {};
    if (data.status === 'error') {
        throw new Error(`cobalt error: ${data.error?.code || 'unknown'}`);
    }
    if (data.status === 'picker') {
        const pick = (data.picker || []).find((p) => p.type === 'video');
        if (pick?.url) return { url: pick.url };
    }
    if (data.url) return { url: data.url };
    throw new Error('cobalt returned no url');
}

function makePublicProvider(endpointBuilder) {
    return async (youtubeUrl) => {
        const res = await axios.get(endpointBuilder(encodeURIComponent(youtubeUrl)), {
            timeout: 20000,
            headers: { 'User-Agent': UA }
        });
        const d = res?.data;
        const dlUrl =
            d?.data?.dl ||
            d?.data?.download ||
            d?.data?.url ||
            d?.result?.download?.url ||
            d?.result?.download ||
            d?.result?.url ||
            d?.url;
        if (dlUrl && typeof dlUrl === 'string') return { url: dlUrl };
        throw new Error('no download url in response');
    };
}

// Add / remove providers here. They are tried in order.
const PROVIDERS = [
    { name: 'yt-dlp', run: providerYtDlp },
    { name: 'cobalt', run: providerCobalt },
    { name: 'siputzx', run: makePublicProvider((u) => `https://api.siputzx.my.id/api/d/ytmp4?url=${u}`) },
    { name: 'vreden', run: makePublicProvider((u) => `https://api.vreden.my.id/api/ytmp4?url=${u}`) }
];

async function fetchVideoBuffer(youtubeUrl) {
    const failures = [];

    for (const provider of PROVIDERS) {
        try {
            const result = await provider.run(youtubeUrl);
            const buffer = result.buffer || await downloadBuffer(result.url);
            console.log(`[VIDEO] provider "${provider.name}" OK (${buffer.length} bytes)`);
            return { buffer, provider: provider.name, failures };
        } catch (err) {
            const reason = describeError(err);
            failures.push(`${provider.name}: ${reason}`);
            if (!/skipped/.test(reason)) {
                console.error(`[VIDEO] provider "${provider.name}" failed: ${reason}`);
            }
        }
    }

    return { buffer: null, provider: null, failures };
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------
async function videoCommand(sock, chatId, message) {
    let statusMsg = null;

    try {
        if (!sock || !chatId || !message?.key) return;

        const rawText = (
            message.message?.conversation ||
            message.message?.extendedTextMessage?.text ||
            ''
        ).trim();

        const query = rawText.replace(/^\.(?:video|ytmp4)\b/i, '').trim();
        if (!query) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('🎥 𝐕𝐈𝐃𝐄𝐎 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑', [
                        'Usage   : *.video <title or YouTube link>*',
                        'Example : *.video Suzume trailer*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        let targetUrl = query;
        let videoMeta = null;

        if (!/^https?:\/\//i.test(query)) {
            const search = await yts(query);
            const first = search?.videos?.[0];
            if (!first) {
                await sock.sendMessage(
                    chatId,
                    { text: formatError('🔍 𝐍𝐎 𝐕𝐈𝐃𝐄𝐎 𝐅𝐎𝐔𝐍𝐃', `No YouTube results for "${query}".`) },
                    { quoted: message }
                );
                return;
            }
            targetUrl = first.url;
            videoMeta = first;
        } else {
            // Direct link: look up the title/duration if we can
            const id = extractVideoId(query);
            if (id) {
                try { videoMeta = await yts({ videoId: id }); } catch (_) {}
            }
        }

        if (videoMeta?.seconds && videoMeta.seconds > MAX_MINUTES * 60) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatError('⏱️ 𝐕𝐈𝐃𝐄𝐎 𝐓𝐎𝐎 𝐋𝐎𝐍𝐆', `Videos longer than ${MAX_MINUTES} minutes are not supported.`)
                },
                { quoted: message }
            );
            return;
        }

        statusMsg = await sock.sendMessage(
            chatId,
            {
                text: formatCard('⏳ 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐈𝐍𝐆 𝐕𝐈𝐃𝐄𝐎', [
                    `Title : ${videoMeta?.title || targetUrl}`,
                    'State : Fetching video stream...'
                ], { includeFooterEmoji: false })
            },
            { quoted: message }
        );

        const { buffer, failures } = await fetchVideoBuffer(targetUrl);

        if (!buffer) {
            console.error('[VIDEO] all providers failed:', failures.join(' | '));
            const failText = formatError(
                '❌ 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃 𝐅𝐀𝐈𝐋𝐄𝐃',
                'Video download servers are currently busy or blocking this link. Try another query or try again later.'
            );
            if (statusMsg?.key) {
                await sock.sendMessage(chatId, { text: failText, edit: statusMsg.key });
            } else {
                await sock.sendMessage(chatId, { text: failText }, { quoted: message });
            }
            return;
        }

        const title = videoMeta?.title || 'video';
        const safeTitle = title.replace(/[\\/:*?"<>|]/g, '').slice(0, 60) || 'video';
        const caption = `🎬 *${title}*`;

        if (buffer.length > MAX_VIDEO_BYTES) {
            // Too large to play inline reliably: send as a document
            await sock.sendMessage(
                chatId,
                { document: buffer, mimetype: 'video/mp4', fileName: `${safeTitle}.mp4`, caption },
                { quoted: message }
            );
        } else {
            await sock.sendMessage(
                chatId,
                { video: buffer, mimetype: 'video/mp4', fileName: `${safeTitle}.mp4`, caption },
                { quoted: message }
            );
        }

        if (statusMsg?.key) {
            try {
                await sock.sendMessage(chatId, {
                    text: formatCard('✅ 𝐕𝐈𝐃𝐄𝐎 𝐒𝐄𝐍𝐓', [`Title : ${title}`], { includeFooterEmoji: false }),
                    edit: statusMsg.key
                });
            } catch (_) {}
        }
    } catch (err) {
        console.error('[VIDEO] Error:', err?.stack || err?.message || err);
        try {
            await sock.sendMessage(
                chatId,
                { text: formatError('❌ 𝐕𝐈𝐃𝐄𝐎 𝐄𝐑𝐑𝐎𝐑', 'Failed to download video. Please try again later.') },
                { quoted: message }
            );
        } catch (_) {}
    }
}

module.exports = videoCommand;
