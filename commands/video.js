/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/video.js  (patched)
 * Description : Searches YouTube (including full song & lyrics videos) and
 *               downloads MP4 video using a fast multi-provider fallback.
 *               Only remuxes/transcodes when needed so MP4s send quickly,
 *               with thumbnail support on found videos and auto-editing
 *               download progress updates.
 *
 * Optional env vars (set in the Katabump panel):
 *   COBALT_API_URL      - your own / a keyed Cobalt instance (default: api.cobalt.tools)
 *   COBALT_API_KEY      - API key for that instance, if it needs one
 *   YTDLP_PATH          - path to a yt-dlp binary (default: "yt-dlp" from PATH)
 *   FFMPEG_PATH         - path to ffmpeg binary (default: "ffmpeg" from PATH)
 *   KNIGHTBOT_API_URL   - KnightBot API base URL (default: https://knightbotapi.stream)
 *   KNIGHTBOT_API_KEY   - KnightBot API key (or settings.knightApiKey / settings.knightbotApiKey)
 *   HUNTAPI_BASE_URL    - HuntAPI base URL (default: https://api.huntapi.com/v1)
 *   HUNTAPI_KEY         - HuntAPI key (or settings.huntApiKey)
 *   ZYLA_AUDIO_API_URL  - Zyla API endpoint URL
 *   ZYLA_AUDIO_API_KEY  - Zyla API key (or settings.zylaAudioApiKey)
 *   EMMY_AIO_API_URL    - Emmy AIO downloader endpoint (default: https://apis.emmyhenztech.name.ng/api/aio-rapidapi)
 * ============================================================================ */

const axios = require('axios');
const { getCommandArg } = require('../lib/downloadOptions');
const yts = require('yt-search');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const settings = require('../settings');
const { formatCard, formatError } = require('../lib/uiFormat');

const MAX_DOWNLOAD_BYTES = 80 * 1024 * 1024; // refuse anything bigger
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;    // bigger than this is sent as a document
const MIN_VALID_BYTES = 10 * 1024;           // smaller than this is an error page, not a video
const MAX_MINUTES = 20;

const COBALT_API_URL = process.env.COBALT_API_URL || 'https://api.cobalt.tools/';
const COBALT_API_KEY = process.env.COBALT_API_KEY || '';
const YTDLP_PATH = process.env.YTDLP_PATH || 'yt-dlp';
const FFMPEG_PATH = process.env.FFMPEG_PATH || 'ffmpeg';

const KNIGHTBOT_API_BASE =
    process.env.KNIGHTBOT_API_URL ||
    settings?.knightbotApiUrl ||
    'https://knightbotapi.stream';
const KNIGHTBOT_API_KEY =
    process.env.KNIGHTBOT_API_KEY ||
    settings?.knightbotApiKey ||
    settings?.knightApiKey ||
    'knight';

const HUNTAPI_BASE_URL =
    process.env.HUNTAPI_BASE_URL ||
    settings?.huntApiBaseUrl ||
    'https://api.huntapi.com/v1';
const HUNTAPI_KEY =
    process.env.HUNTAPI_KEY ||
    settings?.huntApiKey ||
    '';

const ZYLA_AUDIO_API_URL =
    process.env.ZYLA_AUDIO_API_URL ||
    settings?.zylaAudioApiUrl ||
    'https://zylalabs.com/api/381/youtube-to-audio-api/22174/download-audio';
const ZYLA_AUDIO_API_KEY =
    process.env.ZYLA_AUDIO_API_KEY ||
    settings?.zylaAudioApiKey ||
    '';

const EMMY_AIO_API_URL =
    process.env.EMMY_AIO_API_URL ||
    settings?.emmyAioApiUrl ||
    'https://apis.emmyhenztech.name.ng/api/aio-rapidapi';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

let ytdlpMissing = false;
let ffmpegMissing = false;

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

function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildProgressBar(pct) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const totalBlocks = 10;
    const filled = Math.round((clamped / 100) * totalBlocks);
    return `[${'█'.repeat(filled)}${'░'.repeat(totalBlocks - filled)}] ${clamped}%`;
}

function createProgressTracker(sock, chatId, quotedMessage) {
    // Media only: no progress/status messages around the download.
    // A single reaction shows work is happening; errors are reported
    // once by the command handler.
    let reacted = false;
    return {
        update: async () => {
            if (reacted || !quotedMessage?.key) return;
            reacted = true;
            try {
                await sock.sendMessage(chatId, { react: { text: '⏳', key: quotedMessage.key } });
            } catch (_) {}
        },
        attachThumbnail: async () => {},
        complete: async () => {
            if (!quotedMessage?.key) return;
            try {
                await sock.sendMessage(chatId, { react: { text: '✅', key: quotedMessage.key } });
            } catch (_) {}
        },
        fail: async () => {},
        getStatusMsg: () => null
    };
}

function extractVideoId(url) {
    const m = String(url).match(/(?:youtu\.be\/|v=|\/shorts\/|\/embed\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
}

function resolveThumbnailUrl(videoMeta, targetUrl) {
    if (videoMeta?.thumbnail && /^https?:\/\//i.test(String(videoMeta.thumbnail))) {
        return String(videoMeta.thumbnail).trim();
    }
    const id = videoMeta?.videoId || extractVideoId(targetUrl);
    if (id) {
        return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    }
    return '';
}

async function fetchThumbnailBuffer(thumbUrl) {
    if (!thumbUrl) return null;
    try {
        const res = await axios.get(thumbUrl, {
            responseType: 'arraybuffer',
            timeout: 8000,
            maxContentLength: 5 * 1024 * 1024,
            maxBodyLength: 5 * 1024 * 1024,
            headers: { 'User-Agent': UA },
            validateStatus: (s) => s >= 200 && s < 300
        });
        const ct = String(res.headers?.['content-type'] || '').toLowerCase();
        const buf = Buffer.from(res.data);
        if (!buf.length || buf.length < 512 || ct.includes('text/html') || ct.includes('application/json')) {
            return null;
        }
        return buf;
    } catch (_) {
        return null;
    }
}

function isIsoMp4Buffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
    const brand = buf.slice(4, 8).toString('ascii');
    return brand === 'ftyp';
}

function extractDownloadUrlFromPayload(payload) {
    if (!payload || typeof payload !== 'object') return '';
    const d = payload.data && typeof payload.data === 'object' ? payload.data : {};
    const r = payload.result && typeof payload.result === 'object' ? payload.result : {};
    const dl =
        r.response ||
        r.download?.url ||
        r.download ||
        r.downloadUrl ||
        r.download_url ||
        r.url ||
        r.video ||
        r.mp4 ||
        d.dl ||
        d.download ||
        d.downloadUrl ||
        d.download_url ||
        d.url ||
        d.video ||
        d.mp4 ||
        payload.downloadUrl ||
        payload.download_url ||
        payload.download ||
        payload.url ||
        payload.video ||
        payload.mp4 ||
        '';
    return typeof dl === 'string' ? dl.trim() : '';
}

function extractAioVideoUrl(payload) {
    const direct = extractDownloadUrlFromPayload(payload);
    if (direct && /^https?:\/\//i.test(direct)) return direct;

    const containers = [
        payload,
        payload?.data,
        payload?.result,
        payload?.data?.result,
        payload?.result?.data
    ].filter((x) => x && typeof x === 'object');

    for (const box of containers) {
        const lists = [box.medias, box.formats, box.links, box.videos, box.items, box.download].filter(Array.isArray);
        for (const list of lists) {
            const videoItem = list.find((item) => {
                if (!item || typeof item !== 'object') return false;
                const candidateUrl = item.url || item.downloadUrl || item.download_url || item.link || '';
                if (!/^https?:\/\//i.test(String(candidateUrl))) return false;
                const typeOrExt = String(item.type || item.ext || item.extension || item.mimeType || item.quality || '').toLowerCase();
                return !typeOrExt.includes('audio') || typeOrExt.includes('mp4') || typeOrExt.includes('video');
            });
            if (videoItem) {
                return String(videoItem.url || videoItem.downloadUrl || videoItem.download_url || videoItem.link).trim();
            }
        }
    }

    return '';
}

function scoreVideoCandidate(video, query) {
    const title = String(video?.title || '').toLowerCase();
    const qLower = String(query || '').toLowerCase();
    const wantsLyrics = /\blyrics?\b/i.test(query);
    const wantsFull = /\bfull\b/i.test(query);
    const wantsCompilation = /\b(compilation|mix|hour|playlist|loop|extended)\b/i.test(query);

    let score = 0;
    // Parse "song title by artist" so the actual song title must match.
    const byMatch = qLower.match(/^(.+?)\s+by\s+(.+)$/);
    const songPart = (byMatch ? byMatch[1] : qLower).replace(/\b(official|video|lyrics?)\b/g, '').trim();
    const artistPart = byMatch ? byMatch[2].trim() : '';
    const author = String(video?.author?.name || '').toLowerCase();
    if (songPart && title.includes(songPart)) score += 40;
    const songTokens = songPart.split(/\s+/).filter((t) => t.length > 1);
    for (const token of songTokens) {
        if (title.includes(token)) score += 8;
        else score -= 20; // missing song-title word = wrong video
    }
    if (artistPart) {
        if (title.includes(artistPart) || author.includes(artistPart)) score += 15;
        else score -= 10;
    }

    if (wantsLyrics && /\blyrics?\b/i.test(title)) score += 6;
    if (!wantsLyrics && /\blyrics?\b/i.test(title)) score -= 25;
    if (!wantsLyrics && /\b(official audio|audio only|visualizer|karaoke|instrumental|cover)\b/i.test(title)) score -= 12;
    if (/\b(official (music )?video|music video)\b/i.test(title)) score += 15;
    if (/\bofficial\b/i.test(title)) score += 5;
    if (wantsFull && /\b(full|official|audio|video)\b/i.test(title)) score += 4;
    if (!wantsCompilation && /\b(10 hour|1 hour|mix|compilation)\b/i.test(title)) score -= 8;
    if (typeof video?.seconds === 'number' && video.seconds > 0 && video.seconds <= MAX_MINUTES * 60) {
        score += 2;
    }

    return score;
}

async function searchYouTubeVideo(query) {
    const wantsLyrics = /\blyrics?\b/i.test(query);
    const byMatch = query.match(/^(.+?)\s+by\s+(.+)$/i);
    const baseQuery = byMatch ? `${byMatch[2].trim()} ${byMatch[1].trim()}` : query;
    const searchQuery = wantsLyrics || /\b(video|official)\b/i.test(query)
        ? baseQuery
        : `${baseQuery} official video`;
    try {
        const primarySearch = await yts(searchQuery);
        const primaryVids = Array.isArray(primarySearch?.videos) ? primarySearch.videos : [];
        if (primaryVids.length) {
            const top = [...primaryVids.slice(0, 15)].sort(
                (a, b) => scoreVideoCandidate(b, query) - scoreVideoCandidate(a, query)
            );
            return top[0];
        }
    } catch (_) {}

    const fallbackQuery = query;
    try {
        const fallbackSearch = await yts(fallbackQuery);
        const vids = Array.isArray(fallbackSearch?.videos) ? fallbackSearch.videos : [];
        if (vids.length) {
            vids.sort((a, b) => scoreVideoCandidate(b, query) - scoreVideoCandidate(a, query));
            return vids[0];
        }
    } catch (_) {}

    return null;
}

// ---------------------------------------------------------------------------
// Download helper: fetch a URL into a validated Buffer with live progress
// ---------------------------------------------------------------------------
async function downloadBuffer(url, onProgress = null) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 60000,
        maxContentLength: MAX_DOWNLOAD_BYTES,
        maxBodyLength: MAX_DOWNLOAD_BYTES,
        headers: { 'User-Agent': UA },
        validateStatus: (s) => s >= 200 && s < 300,
        onDownloadProgress: (progressEvent) => {
            if (typeof onProgress !== 'function') return;
            const loaded = Number(progressEvent?.loaded || 0);
            const total = Number(progressEvent?.total || res?.headers?.['content-length'] || 0);
            onProgress(loaded, total);
        }
    });

    const contentType = String(res.headers?.['content-type'] || '');
    const buffer = Buffer.from(res.data);

    if (/text\/html|application\/json/i.test(contentType)) {
        throw new Error(`link returned ${contentType} instead of a video`);
    }
    if (buffer.length < MIN_VALID_BYTES) {
        throw new Error(`file too small (${buffer.length} bytes)`);
    }
    if (typeof onProgress === 'function') {
        onProgress(buffer.length, buffer.length);
    }
    return buffer;
}

function execFfmpeg(args, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
        execFile(FFMPEG_PATH, ['-nostdin', '-loglevel', 'error', '-nostats', ...args],
            { timeout: timeoutMs, maxBuffer: 20 * 1024 * 1024 }, (err, _stdout, stderr) => {
            if (err) {
                if (err.code === 'ENOENT') {
                    ffmpegMissing = true;
                }
                reject(new Error(stderr || err.message || 'ffmpeg failed'));
                return;
            }
            resolve();
        });
    });
}

// ---------------------------------------------------------------------------
// Fast container check & lightweight remux/normalize only when needed
// ---------------------------------------------------------------------------
async function normalizeWhatsAppMp4(inputBuffer, progress = null) {
    if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length < MIN_VALID_BYTES) {
        return { buffer: inputBuffer, forceDocument: false };
    }

    // WhatsApp only plays H.264 + AAC. An MP4 holding AV1/VP9/HEVC
    // shows "something is wrong with the video file", so those must
    // be transcoded even though the container looks fine.
    const head = inputBuffer.subarray(0, Math.min(inputBuffer.length, 2 * 1024 * 1024)).toString('latin1');
    const badCodec = /av01|vp09|vp9 |hev1|hvc1/.test(head);
    const hasH264 = head.includes('avc1');
    if (isIsoMp4Buffer(inputBuffer) && hasH264 && !badCodec) {
        return { buffer: inputBuffer, forceDocument: false };
    }

    if (ffmpegMissing) {
        return { buffer: inputBuffer, forceDocument: true };
    }

    const tmpDir = path.join(os.tmpdir(), 'tresfor_video');
    try { fs.mkdirSync(tmpDir, { recursive: true }); } catch (_) {}

    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inPath = path.join(tmpDir, `in_${stamp}.bin`);
    const outPath = path.join(tmpDir, `out_${stamp}.mp4`);

    try {
        fs.writeFileSync(inPath, inputBuffer);
        if (progress) await progress.update(82, 'Remuxing video container...', formatBytes(inputBuffer.length));

        try {
            if (badCodec) throw new Error('codec needs transcode');
            await execFfmpeg([
                '-y',
                '-i', inPath,
                '-c:v', 'copy',
                '-c:a', 'aac',
                '-b:a', '128k',
                '-movflags', '+faststart',
                outPath
            ], 45000);
            const remuxed = fs.readFileSync(outPath);
            if (Buffer.isBuffer(remuxed) && remuxed.length >= MIN_VALID_BYTES && isIsoMp4Buffer(remuxed)) {
                console.log(`[VIDEO] fast-remuxed via ffmpeg (${remuxed.length} bytes)`);
                return { buffer: remuxed, forceDocument: false };
            }
        } catch (_) {}

        if (progress) await progress.update(86, 'Transcoding to WhatsApp MP4...', formatBytes(inputBuffer.length));

        // Retry ladder: smaller/faster each time. -threads 2 avoids
        // panel OOM kills from x264 spawning a thread per core.
        let lastErr = null;
        for (const [width, crf] of [[640, '28'], [480, '30'], [360, '32']]) {
            try {
                await execFfmpeg([
                    '-y',
                    '-threads', '2',
                    '-i', inPath,
                    '-vf', `scale=min(${width}\\,iw):-2`,
                    '-r', '24',
                    '-c:v', 'libx264',
                    '-preset', 'ultrafast',
                    '-crf', crf,
                    '-pix_fmt', 'yuv420p',
                    '-c:a', 'aac',
                    '-b:a', '96k',
                    '-movflags', '+faststart',
                    outPath
                ], 240000);
                const normalized = fs.readFileSync(outPath);
                if (Buffer.isBuffer(normalized) && normalized.length >= MIN_VALID_BYTES && isIsoMp4Buffer(normalized)) {
                    console.log(`[VIDEO] transcoded via ffmpeg (${normalized.length} bytes, ${width}px)`);
                    return { buffer: normalized, forceDocument: false };
                }
                lastErr = new Error('transcoded file invalid');
            } catch (err) {
                lastErr = err;
                console.warn(`[VIDEO] transcode ${width}px failed:`,
                    String(err?.message || err).split('\n').filter(Boolean).pop());
            }
        }
        throw lastErr || new Error('transcode failed');
    } catch (err) {
        console.warn('[VIDEO] ffmpeg normalization failed:', String(err?.message || err).split('\n').filter(Boolean).pop());
    } finally {
        try { fs.unlinkSync(inPath); } catch (_) {}
        try { fs.unlinkSync(outPath); } catch (_) {}
    }

    // Never send a file WhatsApp cannot open.
    if (badCodec) return { buffer: null, forceDocument: false, unplayable: true };
    return {
        buffer: inputBuffer,
        forceDocument: true
    };
}

// ---------------------------------------------------------------------------
// Providers. Each returns { buffer } or { url }.
// ---------------------------------------------------------------------------
async function providerKnightBot(youtubeUrl) {
    const cleanBase = String(KNIGHTBOT_API_BASE || '').replace(/\/+$/, '');
    const endpoints = [
        `${cleanBase}/api/download`,
        `${cleanBase}/api/ytmp4`,
        `${cleanBase}/api/download/ytmp4`
    ];

    let lastErr = null;
    for (const endpoint of endpoints) {
        try {
            const res = await axios.get(endpoint, {
                params: {
                    apikey: KNIGHTBOT_API_KEY,
                    type: 'mp4',
                    url: youtubeUrl
                },
                timeout: 15000,
                headers: { 'User-Agent': UA }
            });
            const dlUrl = extractDownloadUrlFromPayload(res?.data);
            if (dlUrl && /^https?:\/\//i.test(dlUrl)) {
                return { url: dlUrl };
            }
            lastErr = new Error('knightbot returned no download url');
        } catch (err) {
            lastErr = err;
        }
    }
    throw lastErr || new Error('knightbot failed');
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
        { timeout: 15000, headers }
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

async function providerEmmyAio(youtubeUrl) {
    const endpoint = String(EMMY_AIO_API_URL || '').trim();
    if (!endpoint) {
        throw new Error('Emmy AIO API URL not configured (skipped)');
    }

    const res = await axios.get(endpoint, {
        params: { url: youtubeUrl },
        timeout: 15000,
        headers: {
            'Accept': 'application/json, text/plain, */*',
            'User-Agent': UA
        }
    });

    const dlUrl = extractAioVideoUrl(res?.data);
    if (dlUrl && /^https?:\/\//i.test(dlUrl)) {
        return { url: dlUrl };
    }
    throw new Error('Emmy AIO returned no video download url');
}

async function providerHuntApi(youtubeUrl) {
    if (!HUNTAPI_BASE_URL || !HUNTAPI_KEY) {
        throw new Error('HuntAPI not configured (skipped)');
    }

    const cleanBase = String(HUNTAPI_BASE_URL).replace(/\/+$/, '');
    const headers = {
        'User-Agent': UA,
        'x-api-key': HUNTAPI_KEY
    };

    const initRes = await axios.get(`${cleanBase}/audio/download`, {
        params: {
            query: youtubeUrl,
            download_type: 'video',
            audio_format: 'mp4',
            audio_quality: 'best'
        },
        headers,
        timeout: 15000
    });

    const initData = initRes?.data || {};
    const immediateUrl = extractDownloadUrlFromPayload(initData);
    if (immediateUrl && /^https?:\/\//i.test(immediateUrl)) {
        return { url: immediateUrl };
    }

    const jobId = initData?.job_id || initData?.result?.job_id;
    if (!jobId) {
        throw new Error('HuntAPI returned no download url or job_id');
    }

    for (let i = 0; i < 10; i += 1) {
        await new Promise((r) => setTimeout(r, 2000));
        const jobRes = await axios.get(`${cleanBase}/jobs/${jobId}`, {
            headers,
            timeout: 15000
        });
        const jobData = jobRes?.data || {};
        const status = jobData?.status;

        if (status === 'CompletedJob' || status === 'completed' || status === 'done') {
            const dlUrl = extractDownloadUrlFromPayload(jobData);
            if (dlUrl && /^https?:\/\//i.test(dlUrl)) {
                return { url: dlUrl };
            }
            throw new Error('HuntAPI job completed without url');
        }

        if (status === 'Error' || status === 'NotFound' || status === 'BadRequest' || status === 'failed') {
            throw new Error(`HuntAPI job failed: ${status}`);
        }
    }

    throw new Error('HuntAPI timed out waiting for job');
}

async function providerZylaApi(youtubeUrl) {
    if (!ZYLA_AUDIO_API_URL || !ZYLA_AUDIO_API_KEY) {
        throw new Error('Zyla API not configured (skipped)');
    }

    const res = await axios.get(ZYLA_AUDIO_API_URL, {
        params: { url: youtubeUrl },
        headers: {
            'Authorization': `Bearer ${ZYLA_AUDIO_API_KEY}`,
            'User-Agent': UA
        },
        timeout: 15000
    });

    const dlUrl = extractDownloadUrlFromPayload(res?.data);
    if (dlUrl && /^https?:\/\//i.test(dlUrl)) {
        return { url: dlUrl };
    }
    throw new Error('Zyla API returned no download url');
}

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
        execFile(YTDLP_PATH, args, { timeout: 75000 }, (err, _stdout, stderr) => {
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

function makePublicProvider(endpointBuilder) {
    return async (youtubeUrl) => {
        const res = await axios.get(endpointBuilder(encodeURIComponent(youtubeUrl)), {
            timeout: 15000,
            headers: { 'User-Agent': UA }
        });
        const dlUrl = extractDownloadUrlFromPayload(res?.data);
        if (dlUrl && /^https?:\/\//i.test(dlUrl)) return { url: dlUrl };
        throw new Error('no download url in response');
    };
}

// Fast direct APIs first, slower pollers/binaries after.
const PROVIDERS = [
    { name: 'knightbot', run: providerKnightBot },
    { name: 'cobalt', run: providerCobalt },
    { name: 'emmy-aio', run: providerEmmyAio },
    { name: 'siputzx', run: makePublicProvider((u) => `https://api.siputzx.my.id/api/d/ytmp4?url=${u}`) },
    { name: 'vreden', run: makePublicProvider((u) => `https://api.vreden.my.id/api/ytmp4?url=${u}`) },
    { name: 'huntapi', run: providerHuntApi },
    { name: 'zyla', run: providerZylaApi },
    { name: 'yt-dlp', run: providerYtDlp }
];

async function fetchVideoBuffer(youtubeUrl, progress = null) {
    const failures = [];

    for (let i = 0; i < PROVIDERS.length; i += 1) {
        const provider = PROVIDERS[i];
        const stagePct = 20 + Math.min(25, Math.round(((i + 1) / PROVIDERS.length) * 25));
        try {
            if (progress) {
                await progress.update(stagePct, `Resolving via ${provider.name}...`);
            }
            const result = await provider.run(youtubeUrl);

            const buffer = result.buffer || await downloadBuffer(result.url, (loaded, total) => {
                if (!progress) return;
                if (total > 0) {
                    const ratio = Math.min(1, loaded / total);
                    const dlPct = 45 + Math.round(ratio * 35);
                    progress.update(
                        dlPct,
                        `Downloading stream (${provider.name})...`,
                        `${formatBytes(loaded)} / ${formatBytes(total)}`
                    );
                } else {
                    progress.update(
                        55,
                        `Downloading stream (${provider.name})...`,
                        `${formatBytes(loaded)} received`
                    );
                }
            });

            console.log(`[VIDEO] provider "${provider.name}" OK (${buffer.length} bytes)`);
            if (progress) {
                await progress.update(80, 'Video downloaded', formatBytes(buffer.length), { force: true });
            }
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
    let progress = null;

    try {
        if (!sock || !chatId || !message?.key) return;

        // ".video <title/link>" and replying ".video" to a link both work
        const query = getCommandArg(message);
        if (!query) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('🎥 𝐕𝐈𝐃𝐄𝐎 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑', [
                        'Usage   : *.video <title or YouTube link>*',
                        'Example : *.video Suzume trailer*',
                        'Tip     : Searches full songs & lyrics videos too'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        progress = createProgressTracker(sock, chatId, message, query);
        await progress.update(10, 'Searching YouTube...', '', { force: true });

        let targetUrl = query;
        let videoMeta = null;

        if (!/^https?:\/\//i.test(query)) {
            const bestMatch = await searchYouTubeVideo(query);
            if (!bestMatch) {
                const errText = formatError('🔍 𝐍𝐎 𝐕𝐈𝐃𝐄𝐎 𝐅𝐎𝐔𝐍𝐃', `No YouTube results for "${query}".`);
                await progress.fail(errText);
                if (!progress.getStatusMsg()?.key) {
                    await sock.sendMessage(chatId, { text: errText }, { quoted: message });
                }
                return;
            }
            targetUrl = bestMatch.url;
            videoMeta = bestMatch;
        } else {
            const id = extractVideoId(query);
            if (id) {
                try { videoMeta = await yts({ videoId: id }); } catch (_) {}
            }
        }

        if (videoMeta?.seconds && videoMeta.seconds > MAX_MINUTES * 60) {
            const errText = formatError('⏱️ 𝐕𝐈𝐃𝐄𝐎 𝐓𝐎𝐎 𝐋𝐎𝐍𝐆', `Videos longer than ${MAX_MINUTES} minutes are not supported.`);
            await progress.fail(errText);
            if (!progress.getStatusMsg()?.key) {
                await sock.sendMessage(chatId, { text: errText }, { quoted: message });
            }
            return;
        }

        const resolvedTitle = videoMeta?.title || targetUrl;
        const thumbUrl = resolveThumbnailUrl(videoMeta, targetUrl);
        const thumbBuffer = await fetchThumbnailBuffer(thumbUrl);
        await progress.attachThumbnail(thumbBuffer, resolvedTitle);
        await progress.update(18, 'Preparing video download...', '', { force: true });

        const { buffer, failures } = await fetchVideoBuffer(targetUrl, progress);

        if (!buffer) {
            console.error('[VIDEO] all providers failed:', failures.join(' | '));
            const failText = formatError(
                '❌ 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃 𝐅𝐀𝐈𝐋𝐄𝐃',
                'Video download servers are currently busy or blocking this link. Try another query or try again later.'
            );
            await progress.fail(failText);
            if (!progress.getStatusMsg()?.key) {
                await sock.sendMessage(chatId, { text: failText }, { quoted: message });
            }
            return;
        }

        const prepared = await normalizeWhatsAppMp4(buffer, progress);
        if (!prepared.buffer) {
            const failText = formatError('❌ VIDEO FORMAT', 'That video came in a format WhatsApp cannot play and conversion failed. Try *.video* again.');
            await progress.fail(failText);
            if (!progress.getStatusMsg()?.key) {
                await sock.sendMessage(chatId, { text: failText }, { quoted: message });
            }
            return;
        }
        const finalBuffer = prepared.buffer;
        const title = videoMeta?.title || 'video';
        const safeTitle = title.replace(/[\\/:*?"<>|]/g, '').slice(0, 60) || 'video';
        const caption = `🎬 *${title}*`;

        await progress.update(92, 'Sending video to WhatsApp...', formatBytes(finalBuffer.length), { force: true });

        if (finalBuffer.length > MAX_VIDEO_BYTES || prepared.forceDocument) {
            await sock.sendMessage(
                chatId,
                {
                    document: finalBuffer,
                    mimetype: 'video/mp4',
                    fileName: `${safeTitle}.mp4`,
                    caption,
                    ...(thumbBuffer ? { jpegThumbnail: thumbBuffer } : {})
                },
                { quoted: message }
            );
        } else {
            await sock.sendMessage(
                chatId,
                {
                    video: finalBuffer,
                    mimetype: 'video/mp4',
                    fileName: `${safeTitle}.mp4`,
                    caption,
                    ...(thumbBuffer ? { jpegThumbnail: thumbBuffer } : {})
                },
                { quoted: message }
            );
        }

        await progress.complete(title);
    } catch (err) {
        console.error('[VIDEO] Error:', err?.stack || err?.message || err);
        const errText = formatError('❌ 𝐕𝐈𝐃𝐄𝐎 𝐄𝐑𝐑𝐎𝐑', 'Failed to download video. Please try again later.');
        try {
            if (progress?.getStatusMsg()?.key) {
                await progress.fail(errText);
            } else {
                await sock.sendMessage(chatId, { text: errText }, { quoted: message });
            }
        } catch (_) {}
    }
}

module.exports = videoCommand;
