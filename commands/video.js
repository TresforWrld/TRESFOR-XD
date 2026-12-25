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

const MAX_DOWNLOAD_BYTES = 40 * 1024 * 1024; // 360p default: ~15MB typical // refuse anything bigger
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;    // bigger than this is sent as a document
const MIN_VALID_BYTES = 10 * 1024;           // smaller than this is an error page, not a video
const MAX_MINUTES = 20;

const COBALT_API_URL = process.env.COBALT_API_URL || 'https://api.cobalt.tools/';
const COBALT_API_KEY = process.env.COBALT_API_KEY || '';
const YTDLP_PATH = process.env.YTDLP_PATH || 'yt-dlp';
let FFMPEG_PATH = process.env.FFMPEG_PATH || '';
function resolveFfmpeg() {
    if (FFMPEG_PATH) return FFMPEG_PATH;
    // Explicit ffmpeg-static path: PATH prepend in index.js may not reach
    // panel child processes, and .update does not run npm install.
    try { const p = require('ffmpeg-static'); if (p && fs.existsSync(p)) { FFMPEG_PATH = p; } } catch (_) {}
    if (!FFMPEG_PATH) FFMPEG_PATH = 'ffmpeg';
    console.log(`[VIDEO] ffmpeg=${FFMPEG_PATH}`);
    return FFMPEG_PATH;
}
// Codec probe without ffprobe binary: scan head+tail (moov may be at end).
function probeCodecs(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 12) return { video: 'none', audio: 'none', playable: false, bad: false };
    const head = buf.subarray(0, Math.min(buf.length, 2*1024*1024)).toString('latin1');
    const tail = buf.length > 2*1024*1024 ? buf.subarray(buf.length - 4*1024*1024).toString('latin1') : '';
    const scan = head + tail;
    const bad = /av01|vp09|vp9 |hev1|hvc1/.test(scan);
    const video = scan.includes('avc1') ? 'h264' : bad ? 'vp9/av1/hevc' : 'unknown';
    const audio = scan.includes('mp4a') ? 'aac' : /opus|Opus/.test(scan) ? 'opus' : 'unknown';
    return { video, audio, bad, playable: isIsoMp4Buffer(buf) && video === 'h264' && !bad && audio !== 'opus' };
}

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
    // result.url is the YouTube watch page, NOT a download — medias[] first.
    const containers = [payload, payload?.data, payload?.result, payload?.data?.result, payload?.result?.data]
        .filter((x) => x && typeof x === 'object');
    for (const box of containers) {
        const lists = [box.medias, box.formats, box.links, box.videos, box.items].filter(Array.isArray);
        for (const list of lists) {
            const items = list.filter((i) => i && /^https?:\/\//i.test(String(i.url || i.downloadUrl || '')));
            // Muxed avc1 (video+audio) only; adaptive video-only has no sound.
            const muxed = items.filter((i) => i.audioQuality && Number(i.height) > 0 && /avc1/i.test(String(i.mimeType || '')));
            muxed.sort((a, b) => Math.abs((Number(a.height)||0)-360) - Math.abs((Number(b.height)||0)-360));
            if (muxed[0]) return String(muxed[0].url || muxed[0].downloadUrl).trim();
        }
    }
    const direct = extractDownloadUrlFromPayload(payload);
    if (direct && /^https?:\/\//i.test(direct) && !/youtube\.com\/(watch|shorts)|youtu\.be\//i.test(direct)) return direct;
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
        const primarySearch = await Promise.race([
            yts(searchQuery),
            new Promise((_, rej) => setTimeout(() => rej(new Error('search timeout')), 15000))
        ]);
        const primaryVids = Array.isArray(primarySearch?.videos) ? primarySearch.videos : [];
        if (primaryVids.length) {
            const top = [...primaryVids.slice(0, 15)].sort(
                (a, b) => scoreVideoCandidate(b, query) - scoreVideoCandidate(a, query)
            );
            return top.filter((v)=>!v.seconds||v.seconds<=MAX_MINUTES*60).slice(0,4);
        }
    } catch (_) {}

    const fallbackQuery = query;
    try {
        const fallbackSearch = await yts(fallbackQuery);
        const vids = Array.isArray(fallbackSearch?.videos) ? fallbackSearch.videos : [];
        if (vids.length) {
            vids.sort((a, b) => scoreVideoCandidate(b, query) - scoreVideoCandidate(a, query));
            return vids.filter((v)=>!v.seconds||v.seconds<=MAX_MINUTES*60).slice(0,4);
        }
    } catch (_) {}

    return [];
}

// ---------------------------------------------------------------------------
// Download helper: fetch a URL into a validated Buffer with live progress
// ---------------------------------------------------------------------------
async function downloadBuffer(url, onProgress = null, signal = null, timeoutMs = 70000) {
    const { rangeDownload } = require('../lib/rangeDownload');
    const dl = await rangeDownload(url, { timeout: timeoutMs, maxBytes: MAX_DOWNLOAD_BYTES, signal });
    const res = { data: dl.buffer, headers: { 'content-type': dl.contentType } };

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
        execFile(resolveFfmpeg(), ['-nostdin', '-loglevel', 'error', '-nostats', ...args],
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
    const probe = probeCodecs(inputBuffer);
    const badCodec = probe.bad;
    console.log(`[VIDEO] probe video=${probe.video} audio=${probe.audio} playable=${probe.playable}`);
    if (probe.playable) return { buffer: inputBuffer, forceDocument: false };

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
            ], 30000);
            const remuxed = fs.readFileSync(outPath);
            if (Buffer.isBuffer(remuxed) && remuxed.length >= MIN_VALID_BYTES && probeCodecs(remuxed).playable) {
                console.log(`[VIDEO] fast-remuxed via ffmpeg (${remuxed.length} bytes)`);
                return { buffer: remuxed, forceDocument: false };
            }
        } catch (_) {}

        if (progress) await progress.update(86, 'Transcoding to WhatsApp MP4...', formatBytes(inputBuffer.length));

        // Retry ladder: smaller/faster each time. -threads 2 avoids
        // panel OOM kills from x264 spawning a thread per core.
        let lastErr = null;
        for (const [width, crf, tmo] of [[640, '30', 75000], [480, '30', 50000], [360, '32', 40000]]) {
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
                ], tmo);
                const normalized = fs.readFileSync(outPath);
                if (Buffer.isBuffer(normalized) && normalized.length >= MIN_VALID_BYTES && probeCodecs(normalized).playable) {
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
async function providerKnightBot(youtubeUrl, signal) {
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
                timeout: 10000, signal,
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

async function providerCobalt(youtubeUrl, signal) {
    const headers = {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': UA
    };
    if (COBALT_API_KEY) headers['Authorization'] = `Api-Key ${COBALT_API_KEY}`;

    const res = await axios.post(
        COBALT_API_URL,
        { url: youtubeUrl, videoQuality: '360' },
        { timeout: 10000, signal, headers }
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

async function providerEmmyAio(youtubeUrl, signal) {
    const endpoint = String(EMMY_AIO_API_URL || '').trim();
    if (!endpoint) {
        throw new Error('Emmy AIO API URL not configured (skipped)');
    }

    const res = await axios.get(endpoint, {
        params: { url: youtubeUrl },
        timeout: 12000, signal,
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

// Emmy returns adaptive streams only (no muxed file): avc1 video + m4a audio.
// Download both in parallel and stream-copy mux with ffmpeg (seconds, no
// transcode) — a real path even when yt-dlp is bot-blocked on the panel.
async function providerEmmyMux(youtubeUrl, signal) {
    const endpoint = String(EMMY_AIO_API_URL || '').trim();
    if (!endpoint) throw new Error('Emmy not configured');
    const res = await axios.get(endpoint, {
        params: { url: youtubeUrl }, timeout: 12000, signal,
        headers: { 'Accept': 'application/json', 'User-Agent': UA }
    });
    const medias = res?.data?.result?.medias || res?.data?.medias || [];
    const vids = medias.filter((m) => m?.url && Number(m.height) > 0 && Number(m.height) <= 480
        && /avc1/i.test(String(m.mimeType || '')) && !/vp9|vp09|av01|opus/i.test(String(m.mimeType || ''))
        && Number(m.contentLength || 0) < 25 * 1024 * 1024);
    vids.sort((a, b) => Math.abs(Number(a.height)-360) - Math.abs(Number(b.height)-360)); // 360p: radical speed
    const auds = medias.filter((m) => m?.url && m.audioQuality && /mp4a/i.test(String(m.mimeType || ''))
        && !/opus/i.test(String(m.mimeType || '')));
    auds.sort((a, b) => Number(a.bitrate || 0) - Number(b.bitrate || 0)); // lowest m4a: smaller = faster
    if (!vids[0] || !auds[0]) throw new Error('Emmy: no avc1+m4a pair');
    const [vBuf, aBuf] = await Promise.all([
        downloadBuffer(vids[0].url, null, signal, 45000),
        downloadBuffer(auds[0].url, null, signal, 45000)
    ]);
    const tmpDir = path.join(os.tmpdir(), 'tresfor_video');
    fs.mkdirSync(tmpDir, { recursive: true });
    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const vPath = path.join(tmpDir, `v_${stamp}.mp4`);
    const aPath = path.join(tmpDir, `a_${stamp}.m4a`);
    const oPath = path.join(tmpDir, `o_${stamp}.mp4`);
    try {
        fs.writeFileSync(vPath, vBuf);
        fs.writeFileSync(aPath, aBuf);
        await execFfmpeg(['-y', '-i', vPath, '-i', aPath, '-c', 'copy', '-movflags', '+faststart', oPath], 30000);
        const buffer = fs.readFileSync(oPath);
        const probe = probeCodecs(buffer);
        console.log(`[VIDEO] emmy-mux probe video=${probe.video} audio=${probe.audio}`);
        if (buffer.length < MIN_VALID_BYTES || !probe.playable) throw new Error(`Emmy mux unplayable (${probe.video}/${probe.audio})`);
        return { buffer };
    } finally {
        for (const f of [vPath, aPath, oPath]) { try { fs.unlinkSync(f); } catch (_) {} }
    }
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
    return async (youtubeUrl, signal) => {
        const res = await axios.get(endpointBuilder(encodeURIComponent(youtubeUrl)), {
            timeout: 10000, signal,
            headers: { 'User-Agent': UA }
        });
        const dlUrl = extractDownloadUrlFromPayload(res?.data);
        if (dlUrl && /^https?:\/\//i.test(dlUrl)) return { url: dlUrl };
        throw new Error('no download url in response');
    };
}

// Raced in parallel groups (first success wins, losers aborted) instead of
// sequential stacking, where dead providers each burned their full timeout
// before the next even started — that was the multi-minute .video delay.
const PROVIDER_GROUPS = [
    [
        { name: 'emmy-ytoolkit', run: async (u, signal) => { const r = await require('../lib/ytSources').emmyToolkitVideo({ youtubeUrl: u, title: '', timeout: 20000, signal }); return { url: r.downloadUrl }; } },
        { name: 'ytdl-neww', run: async (u, signal) => { const r = await require('../lib/ytSources').newwVideo({ youtubeUrl: u, title: '', timeout: 20000, signal }); return { url: r.downloadUrl }; } },
        { name: 'emmy-mux', run: providerEmmyMux },
        { name: 'adeel', run: async (u, signal) => { const r = await require('../lib/ytSources').adeelVideo({ youtubeUrl: u, title: '', timeout: 10000, signal }); return { url: r.downloadUrl }; } },
        { name: 'yt-dlp', run: async (u, signal) => { const r = await require('../lib/mediaKit').ytdlpDownload(u, { audio: false, maxMb: 25, timeout: 45000, ladders: [null], format: '18', signal }); return { buffer: r.buffer }; } }
    ],
    [
        { name: 'yt-dlp-tv', run: async (u, signal) => { const r = await require('../lib/mediaKit').ytdlpDownload(u, { audio: false, maxMb: 25, timeout: 45000, ladders: ['tv,web_safari'], signal }); return { buffer: r.buffer }; } },
        { name: 'cobalt', run: providerCobalt },
        { name: 'knightbot', run: providerKnightBot },
        { name: 'siputzx', run: makePublicProvider((u) => `https://api.siputzx.my.id/api/d/ytmp4?url=${u}`) },
        { name: 'vreden', run: makePublicProvider((u) => `https://api.vreden.my.id/api/ytmp4?url=${u}`) }
    ]
];
const GROUP_BUDGET_MS = [65000, 55000];

async function fetchVideoBuffer(youtubeUrl, progress = null) {
    const failures = [];
    let badFallback = null;
    for (let g = 0; g < PROVIDER_GROUPS.length; g += 1) {
        const group = PROVIDER_GROUPS[g];
        const ctrl = new AbortController();
        const budget = setTimeout(() => ctrl.abort(), GROUP_BUDGET_MS[g] || 60000);
        const t0 = Date.now();
        try {
            const winner = await Promise.any(group.map(async (provider) => {
                const pt = Date.now();
                try {
                    const result = await provider.run(youtubeUrl, ctrl.signal);
                    const buffer = result.buffer || await downloadBuffer(result.url, null, ctrl.signal, 45000);
                    const probe = probeCodecs(buffer);
                    console.log(`[VIDEO] source=${provider.name} probe video=${probe.video} audio=${probe.audio} ms=${Date.now() - pt} bytes=${buffer.length}`);
                    if (!probe.playable) {
                        if (!badFallback) badFallback = buffer;
                        throw new Error(`unplayable codec ${probe.video}/${probe.audio}`);
                    }
                    return { buffer, provider: provider.name };
                } catch (err) {
                    const reason = ctrl.signal.aborted ? 'aborted (lost race/budget)' : describeError(err);
                    console.warn(`[VIDEO] source=${provider.name} fail ms=${Date.now() - pt} ${reason}`);
                    failures.push(`${provider.name}: ${reason}`);
                    throw err;
                }
            }));
            ctrl.abort(); // cancel losers
            console.log(`[VIDEO] race group=${g + 1} winner=${winner.provider} ms=${Date.now() - t0}`);
            return { buffer: winner.buffer, provider: winner.provider, failures };
        } catch (_) {
            console.warn(`[VIDEO] race group=${g + 1} all failed ms=${Date.now() - t0}`);
        } finally {
            clearTimeout(budget);
        }
    }
    // All sources gave unplayable codecs: hand back one for transcode attempt.
    if (badFallback) return { buffer: badFallback, provider: 'transcode-fallback', failures };
    return { buffer: null, provider: null, failures };
}

// --- disk cache: repeat request for same video = instant send ---
const CACHE_DIR = path.join(process.cwd(), 'tmp', 'video-cache');
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_CAP_BYTES = 300 * 1024 * 1024;
function cachePaths(videoId) {
    const safe = String(videoId || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!safe) return null;
    return { file: path.join(CACHE_DIR, `${safe}.mp4`), meta: path.join(CACHE_DIR, `${safe}.json`) };
}
function cacheGet(videoId) {
    try {
        const c = cachePaths(videoId);
        if (!c || !fs.existsSync(c.file) || !fs.existsSync(c.meta)) return null;
        const meta = JSON.parse(fs.readFileSync(c.meta, 'utf8'));
        if (Date.now() - (meta.at || 0) > CACHE_TTL_MS) return null;
        const buffer = fs.readFileSync(c.file);
        if (buffer.length < MIN_VALID_BYTES || !probeCodecs(buffer).playable) {
            try { fs.unlinkSync(c.file); fs.unlinkSync(c.meta); } catch (_) {}
            console.warn('[VIDEO] deleted unplayable cache entry', videoId);
            return null;
        }
        fs.utimesSync(c.file, new Date(), new Date());
        return { buffer, title: meta.title || 'video', forceDocument: !!meta.forceDocument };
    } catch (_) { return null; }
}
function cachePut(videoId, buffer, title, forceDocument) {
    try {
        const c = cachePaths(videoId);
        if (!c || !buffer || !probeCodecs(buffer).playable) return;
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        fs.writeFileSync(c.file, buffer);
        fs.writeFileSync(c.meta, JSON.stringify({ at: Date.now(), title, forceDocument: !!forceDocument }));
        // prune oldest beyond cap
        const files = fs.readdirSync(CACHE_DIR).filter((f) => f.endsWith('.mp4'))
            .map((f) => { const fp = path.join(CACHE_DIR, f); const st = fs.statSync(fp); return { fp, size: st.size, mtime: st.mtimeMs }; })
            .sort((a, b) => b.mtime - a.mtime);
        let total = 0;
        for (const f of files) {
            total += f.size;
            if (total > CACHE_CAP_BYTES) {
                try { fs.unlinkSync(f.fp); fs.unlinkSync(f.fp.replace(/\.mp4$/, '.json')); } catch (_) {}
            }
        }
    } catch (_) {}
}
function cacheDelete(videoId) {
    try { const c = cachePaths(videoId); if (c) { fs.unlinkSync(c.file); fs.unlinkSync(c.meta); } } catch (_) {}
}
// query -> videoId memory so a repeat search skips YouTube search too
const queryCache = new Map();
// dedupe: concurrent requests for same video share ONE download
const inflight = new Map();
function fetchDeduped(targetUrl, progress) {
    const key = extractVideoId(targetUrl) || targetUrl;
    if (inflight.has(key)) {
        console.log(`[VIDEO] dedupe join in-flight key=${key}`);
        return inflight.get(key);
    }
    const job = fetchVideoBuffer(targetUrl, progress).finally(() => inflight.delete(key));
    inflight.set(key, job);
    return job;
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------
async function videoCommand(sock, chatId, message) {
    const t0 = Date.now();
    let replied = false;
    // Inner command sends the video itself whenever it finishes — even after
    // the watchdog card — so the user never has to re-send the command.
    const work = videoCommandInner(sock, chatId, message, t0).then(() => { replied = true; });
    const progressTimer = setTimeout(async () => {
        if (replied) return;
        console.log(`[VIDEO] progress update ms=${Date.now() - t0}`);
        try {
            await sock.sendMessage(chatId, {
                text: formatError('⏳ 𝐒𝐓𝐈𝐋𝐋 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐈𝐍𝐆', 'Servers are slow — still working on your video. It will be sent here automatically, no need to send the command again.')
            }, { quoted: message });
        } catch (_) {}
    }, 45000);
    const watchdog = new Promise((resolve) => setTimeout(resolve, 160000));
    const done = await Promise.race([work.then(() => true), watchdog.then(() => false)]);
    clearTimeout(progressTimer);
    if (!done && !replied) {
        console.warn(`[VIDEO] watchdog fired ms=${Date.now() - t0} (auto-send pending)`);
        try {
            await sock.sendMessage(chatId, {
                text: formatError('⏱️ 𝐕𝐈𝐃𝐄𝐎 𝐓𝐀𝐊𝐈𝐍𝐆 𝐋𝐎𝐍𝐆', 'Download servers are slow right now. Your video will be sent here automatically once ready — no need to send the command again.')
            }, { quoted: message });
        } catch (_) {}
        work.then(() => console.log(`[VIDEO] auto-sent after watchdog total ms=${Date.now() - t0}`)).catch(() => {});
    }
}

async function videoCommandInner(sock, chatId, message, t0 = Date.now()) {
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
        let candidates = [];

        const qKey = query.toLowerCase().replace(/\s+/g, ' ').trim();
        if (!/^https?:\/\//i.test(query) && queryCache.has(qKey)) {
            const hit = queryCache.get(qKey);
            if (Date.now() - hit.at < CACHE_TTL_MS) {
                targetUrl = hit.url;
                videoMeta = hit.meta;
                candidates = hit.candidates || [hit.meta];
                console.log(`[VIDEO] search cache hit ms=${Date.now() - t0}`);
            }
        }
        if (!videoMeta && !/^https?:\/\//i.test(query)) {
            const ts = Date.now();
            candidates = await searchYouTubeVideo(query);
            const bestMatch = candidates[0];
            console.log(`[VIDEO] search ms=${Date.now() - ts} found=${candidates.length}`);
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
            queryCache.set(qKey, { at: Date.now(), url: targetUrl, meta: bestMatch, candidates });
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
        const thumbPromise = fetchThumbnailBuffer(thumbUrl); // parallel, never blocks download
        const videoId = videoMeta?.videoId || extractVideoId(targetUrl);

        const cached = cacheGet(videoId);
        if (cached) {
            console.log(`[VIDEO] cache HIT id=${videoId} bytes=${cached.buffer.length} ms=${Date.now() - t0}`);
            const thumbBuffer = await thumbPromise;
            const safeTitle = cached.title.replace(/[\\/:*?"<>|]/g, '').slice(0, 60) || 'video';
            try { await sock.sendMessage(chatId, { react: { text: '▶️', key: message.key } }); } catch (_) {}
            const ts2 = Date.now();
            await sock.sendMessage(chatId, cached.forceDocument || cached.buffer.length > MAX_VIDEO_BYTES
                ? { document: cached.buffer, mimetype: 'video/mp4', fileName: `${safeTitle}.mp4`, caption: `🎬 *${cached.title}*`, ...(thumbBuffer ? { jpegThumbnail: thumbBuffer } : {}) }
                : { video: cached.buffer, mimetype: 'video/mp4', fileName: `${safeTitle}.mp4`, caption: `🎬 *${cached.title}*`, ...(thumbBuffer ? { jpegThumbnail: thumbBuffer } : {}) },
                { quoted: message });
            console.log(`[VIDEO] send ms=${Date.now() - ts2} total ms=${Date.now() - t0} (cached)`);
            await progress.complete(cached.title);
            return;
        }

        // Try candidates in order: download/format failure on one result
        // automatically moves to the next instead of an error card.
        let prepared = null;
        let thumbBuffer = await thumbPromise;
        const tries = candidates.length ? candidates.slice(0, 3) : [videoMeta];
        for (let ci = 0; ci < tries.length; ci += 1) {
            const meta = tries[ci];
            const url = meta?.url || targetUrl;
            const vid = meta?.videoId || extractVideoId(url);
            if (ci > 0) {
                console.log(`[VIDEO] trying next result ${ci + 1}/${tries.length}: ${meta?.title || url}`);
                const c2 = cacheGet(vid);
                if (c2) { prepared = { buffer: c2.buffer, forceDocument: c2.forceDocument }; videoMeta = meta; targetUrl = url; break; }
            }
            const td = Date.now();
            const { buffer, failures } = await fetchDeduped(url, progress);
            console.log(`[VIDEO] download ms=${Date.now() - td} candidate=${ci + 1}`);
            if (!buffer) {
                console.error('[VIDEO] candidate providers failed:', failures.join(' | '));
                continue;
            }
            const tn = Date.now();
            const prep = await normalizeWhatsAppMp4(buffer, progress);
            console.log(`[VIDEO] normalize/transcode ms=${Date.now() - tn} candidate=${ci + 1}`);
            if (!prep.buffer) {
                cacheDelete(vid); // never poison retry with bad format
                console.warn('[VIDEO] format fail, moving to next source/result');
                continue;
            }
            prepared = prep;
            videoMeta = meta;
            targetUrl = url;
            break;
        }
        if (!prepared?.buffer) {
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
        const finalBuffer = prepared.buffer;
        const title = videoMeta?.title || 'video';
        const safeTitle = title.replace(/[\\/:*?"<>|]/g, '').slice(0, 60) || 'video';
        const caption = `🎬 *${title}*`;

        cachePut(videoMeta?.videoId || extractVideoId(targetUrl), finalBuffer, title, prepared.forceDocument);
        await progress.update(92, 'Sending video to WhatsApp...', formatBytes(finalBuffer.length), { force: true });
        // ▶️ only now, when the video is actually being sent (⏳ while working)
        try { await sock.sendMessage(chatId, { react: { text: '▶️', key: message.key } }); } catch (_) {}
        const tSend = Date.now();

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

        console.log(`[VIDEO] send ms=${Date.now() - tSend} total ms=${Date.now() - t0}`);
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
