/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/play.js
 * Description : Searches YouTube tracks, renders a bold 🎶 NOW QUEUED card
 *               with song details and music emojis, downloads/validates
 *               audio with multi-source fallback, sends the download-complete
 *               banner, and delivers playable MP3 audio below it.
 * ============================================================================ */

const yts = require('yt-search');
const { getCommandArg, sendOptionMenu, getChoice } = require('../lib/downloadOptions');
const axios = require('axios');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const settings = require('../settings');
const { emmyAppleMusic, emmySoundCloud, emmySoundCloudStream, emmyYoutubeAudio } = require('../lib/emmyBackups');
const { adeelAudio, abzAudio, emmyToolkitAudio } = require('../lib/ytSources');

const API_TIMEOUT_MS = 60000;
const AUDIO_DOWNLOAD_TIMEOUT_MS = 180000;
const MAX_AUDIO_BYTES = 64 * 1024 * 1024;
const MIN_VALID_AUDIO_BYTES = 2048;

const KNIGHTBOT_API_BASE = process.env.KNIGHTBOT_API_URL || 'https://knightbot-api.vercel.app';
const KNIGHTBOT_API_KEY = process.env.KNIGHTBOT_API_KEY || settings?.knightbotApiKey || '';

const HUNTAPI_BASE_URL = process.env.HUNTAPI_BASE_URL || 'https://api.huntapi.com/v1';
const HUNTAPI_KEY = process.env.HUNTAPI_KEY || settings?.huntApiKey || '';

const ZYLA_AUDIO_API_URL =
    process.env.ZYLA_AUDIO_API_URL ||
    'https://zylalabs.com/api/381/youtube-to-audio-api/22174/download-audio';
const ZYLA_AUDIO_API_KEY = process.env.ZYLA_AUDIO_API_KEY || settings?.zylaAudioApiKey || '';

const BACKUP_AUDIO_API_URL = process.env.BACKUP_AUDIO_API_URL || settings?.backupAudioApiUrl || '';
const BACKUP_AUDIO_API_KEY = process.env.BACKUP_AUDIO_API_KEY || settings?.backupAudioApiKey || '';

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatPlayBanner(lines, headerTag = '🎵 𝐏𝐋𝐀𝐘 𝐀𝐔𝐃𝐈𝐎') {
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

function formatQueuedSongCard(video, fallbackTitle) {
    const brand = getBrandTitle();
    const title = video?.title || fallbackTitle || 'Unknown Title';
    const artist = video?.author?.name || 'YouTube Artist';
    const duration = video?.timestamp || 'N/A';

    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🎶 𝐍𝐎𝐖 𝐐𝐔𝐄𝐔𝐄𝐃 🎵
┗━━━━━━━━━━━━━❥❥❥

🎼 *${title}* 🎶
🎤 *${artist}* 🎵
⏱ *${duration}* 🎼

🎧 *𝐀𝐮𝐭𝐨-𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝𝐢𝐧𝐠 𝐌𝐏𝟑 𝐚𝐮𝐝𝐢𝐨...* 🎶
🎵 *𝐔𝐬𝐞 *.𝐬𝐨𝐧𝐠* 𝐭𝐨 𝐩𝐢𝐜𝐤 𝐚 𝐟𝐨𝐫𝐦𝐚𝐭* 🎼

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function extractMessageText(message) {
    const m = message?.message || {};
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
}

function sanitizeFileName(name, fallback = 'audio') {
    const cleaned = String(name || fallback)
        .replace(/[\\/:*?"<>|]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || fallback;
}

function extractAudioPayload(payload, fallbackTitle = 'audio') {
    if (!payload || typeof payload !== 'object') {
        return { downloadUrl: '', title: fallbackTitle };
    }
    const r = payload.result && typeof payload.result === 'object' ? payload.result : {};
    const d = payload.data && typeof payload.data === 'object' ? payload.data : {};
    const meta = r.metadata && typeof r.metadata === 'object' ? r.metadata : {};

    const downloadUrl =
        r.response ||
        r.downloadUrl ||
        r.download_url ||
        r.url ||
        r.audio ||
        r.audio_url ||
        d.response ||
        d.downloadUrl ||
        d.download_url ||
        d.url ||
        d.audio ||
        d.audio_url ||
        payload.response ||
        payload.downloadUrl ||
        payload.download_url ||
        payload.url ||
        payload.audio ||
        '';

    const title =
        meta.title ||
        r.title ||
        d.title ||
        payload.title ||
        fallbackTitle;

    return {
        downloadUrl: typeof downloadUrl === 'string' ? downloadUrl.trim() : '',
        title: sanitizeFileName(title, fallbackTitle)
    };
}

function isValidAudioBuffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < MIN_VALID_AUDIO_BYTES) return false;
    const headText = buf.slice(0, 128).toString('utf8').trim().toLowerCase();
    if (
        headText.startsWith('<!doctype') ||
        headText.startsWith('<html') ||
        headText.startsWith('<?xml') ||
        headText.startsWith('{') ||
        headText.startsWith('[') ||
        headText.includes('error') ||
        headText.includes('not found')
    ) {
        return false;
    }
    return true;
}

function isMp3Buffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
    if (buf.toString('ascii', 0, 3) === 'ID3') return true;
    return buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0;
}

async function fetchFromKnightbot(videoUrl, fallbackTitle) {
    const base = KNIGHTBOT_API_BASE.replace(/\/+$/, '');
    const endpoints = [
        `${base}/api/ytmp3`,
        `${base}/api/download/ytmp3`
    ];

    let lastErr = null;
    for (const endpoint of endpoints) {
        try {
            const res = await axios.get(endpoint, {
                params: {
                    url: videoUrl,
                    ...(KNIGHTBOT_API_KEY ? { apikey: KNIGHTBOT_API_KEY, key: KNIGHTBOT_API_KEY } : {})
                },
                timeout: API_TIMEOUT_MS,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            });
            const parsed = extractAudioPayload(res?.data, fallbackTitle);
            if (parsed.downloadUrl && /^https?:\/\//i.test(parsed.downloadUrl)) {
                return parsed;
            }
            lastErr = new Error('No valid downloadUrl returned by Knightbot API');
        } catch (err) {
            lastErr = err;
        }
    }

    throw lastErr || new Error('Failed to fetch audio from Knightbot API');
}

async function fetchFromJobAudioApi(providerName, baseUrl, apiKey, videoUrl, fallbackTitle) {
    if (!baseUrl) {
        throw new Error(`${providerName} base URL not configured`);
    }

    const cleanBase = baseUrl.replace(/\/+$/, '');
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        ...(apiKey ? { 'x-api-key': apiKey, Authorization: `Bearer ${apiKey}` } : {})
    };

    const initRes = await axios.get(`${cleanBase}/audio/download`, {
        params: {
            query: videoUrl,
            url: videoUrl,
            download_type: 'audio',
            audio_format: 'mp3',
            audio_quality: 'best',
            ...(apiKey ? { apikey: apiKey, key: apiKey } : {})
        },
        headers,
        timeout: API_TIMEOUT_MS
    });

    const initData = initRes?.data || {};
    const immediate = extractAudioPayload(initData, fallbackTitle);
    if (immediate.downloadUrl && /^https?:\/\//i.test(immediate.downloadUrl)) {
        return immediate;
    }

    const jobId = initData?.job_id || initData?.result?.job_id;
    if (!jobId) {
        throw new Error(`${providerName} did not return a download URL or job_id`);
    }

    for (let i = 0; i < 30; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 3000));

        const jobRes = await axios.get(`${cleanBase}/jobs/${jobId}`, {
            headers,
            timeout: API_TIMEOUT_MS
        });

        const jobData = jobRes?.data || {};
        const status = jobData?.status;

        if (status === 'CompletedJob' || status === 'completed' || status === 'done') {
            const parsed = extractAudioPayload(jobData, fallbackTitle);
            if (parsed.downloadUrl && /^https?:\/\//i.test(parsed.downloadUrl)) {
                return parsed;
            }
            throw new Error(`${providerName} job completed without audio link`);
        }

        if (status === 'Error' || status === 'NotFound' || status === 'BadRequest' || status === 'failed') {
            throw new Error(`${providerName} job failed with status: ${status}`);
        }
    }

    throw new Error(`${providerName} timed out waiting for job ${jobId}`);
}

async function fetchFromZylaAudio(videoUrl, fallbackTitle) {
    if (!ZYLA_AUDIO_API_KEY) {
        throw new Error('Zyla Audio API key not configured');
    }

    const res = await axios.get(ZYLA_AUDIO_API_URL, {
        params: { url: videoUrl },
        headers: {
            Authorization: `Bearer ${ZYLA_AUDIO_API_KEY}`,
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        timeout: API_TIMEOUT_MS
    });

    const parsed = extractAudioPayload(res?.data, fallbackTitle);
    if (parsed.downloadUrl && /^https?:\/\//i.test(parsed.downloadUrl)) {
        return parsed;
    }

    throw new Error('Zyla Audio API did not return a valid download URL');
}

async function fetchAudioWithFallback(videoUrl, fallbackTitle) {
    // 0. Emmy AIO direct YouTube audio stream (verified working)
    try {
        const r = await emmyYoutubeAudio({ youtubeUrl: videoUrl, title: fallbackTitle });
        return { downloadUrl: r.downloadUrl, title: sanitizeFileName(r.title, fallbackTitle), provider: 'Emmy YouTube' };
    } catch (e) {
        console.warn('[PLAY] Emmy YouTube failed:', e?.message || e);
    }
    // 1. Primary source: Knightbot API
    try {
        const primary = await fetchFromKnightbot(videoUrl, fallbackTitle);
        return { ...primary, provider: 'Knightbot API' };
    } catch (primaryErr) {
        console.warn('[PLAY] Knightbot API failed, trying backup sources:', primaryErr?.message || primaryErr);
    }

    // 2. Backup source A: HuntAPI (if configured)
    if (HUNTAPI_KEY) {
        try {
            const hunt = await fetchFromJobAudioApi('HuntAPI', HUNTAPI_BASE_URL, HUNTAPI_KEY, videoUrl, fallbackTitle);
            return { ...hunt, provider: 'HuntAPI' };
        } catch (huntErr) {
            console.warn('[PLAY] HuntAPI backup failed:', huntErr?.message || huntErr);
        }
    }

    // 3. Backup source B: Zyla YouTube-to-Audio API (if configured)
    if (ZYLA_AUDIO_API_KEY) {
        try {
            const zyla = await fetchFromZylaAudio(videoUrl, fallbackTitle);
            return { ...zyla, provider: 'Zyla Audio API' };
        } catch (zylaErr) {
            console.warn('[PLAY] Zyla Audio API backup failed:', zylaErr?.message || zylaErr);
        }
    }

    // 4. Emmy backups: SoundCloud MP3, Apple Music, SoundCloud stream
    const emmySources = [
        ['SoundCloud (Emmy)', emmySoundCloud],
        ['Apple Music (Emmy)', emmyAppleMusic],
        ['SoundCloud Stream (Emmy)', emmySoundCloudStream]
    ];
    for (const [name, fn] of emmySources) {
        try {
            const r = await fn({ youtubeUrl: videoUrl, title: fallbackTitle });
            return { downloadUrl: r.downloadUrl, title: sanitizeFileName(r.title, fallbackTitle), provider: name };
        } catch (e) {
            console.warn(`[PLAY] ${name} failed:`, e?.message || e);
        }
    }

    // 5. Backup source C: Custom Backup Audio API (if configured)
    if (BACKUP_AUDIO_API_URL) {
        const custom = await fetchFromJobAudioApi('Backup Audio API', BACKUP_AUDIO_API_URL, BACKUP_AUDIO_API_KEY, videoUrl, fallbackTitle);
        return { ...custom, provider: 'Backup Audio API' };
    }

    throw new Error('Primary audio source failed and no backup API succeeded.');
}

async function downloadVerifiedAudioBuffer(downloadUrl) {
    const { rangeDownload } = require('../lib/rangeDownload');
    const dl = await rangeDownload(downloadUrl, { timeout: AUDIO_DOWNLOAD_TIMEOUT_MS, maxBytes: MAX_AUDIO_BYTES });
    const res = { data: dl.buffer, headers: { 'content-type': dl.contentType } };

    const contentType = String(res?.headers?.['content-type'] || '').toLowerCase();
    if (contentType.includes('text/html') || contentType.includes('application/json')) {
        throw new Error(`Audio URL returned ${contentType} instead of audio`);
    }

    const buf = Buffer.from(res.data);
    if (!isValidAudioBuffer(buf)) {
        throw new Error('Downloaded audio file is empty or invalid');
    }

    return { buf, contentType };
}

function runFfmpeg(args) {
    return new Promise((resolve, reject) => {
        execFile('ffmpeg', args, { timeout: 45000 }, (err, _stdout, stderr) => {
            if (err) {
                reject(new Error(stderr || err.message || 'FFmpeg conversion failed'));
                return;
            }
            resolve();
        });
    });
}

// --- Transcode Audio to Playable MP3 (ptt: false) With Safe Fallback ---
async function preparePlayableAudio(audioBuffer, contentType, safeTitle) {
    if (isMp3Buffer(audioBuffer)) {
        return {
            audio: audioBuffer,
            mimetype: 'audio/mpeg',
            ptt: false,
            fileName: `${safeTitle}.mp3`
        };
    }

    const tmpDir = path.join(os.tmpdir(), 'tresfor_play');
    if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
    }

    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inExt = contentType.includes('ogg') ? 'ogg' : contentType.includes('m4a') ? 'm4a' : 'bin';
    const inputPath = path.join(tmpDir, `in_${stamp}.${inExt}`);
    const outputMp3Path = path.join(tmpDir, `out_${stamp}.mp3`);

    try {
        fs.writeFileSync(inputPath, audioBuffer);
        await runFfmpeg([
            '-y',
            '-i', inputPath,
            '-vn',
            '-ar', '44100',
            '-ac', '2',
            '-c:a', 'libmp3lame',
            '-b:a', '192k',
            outputMp3Path
        ]);

        const mp3Buffer = fs.readFileSync(outputMp3Path);
        if (isValidAudioBuffer(mp3Buffer) && isMp3Buffer(mp3Buffer)) {
            return {
                audio: mp3Buffer,
                mimetype: 'audio/mpeg',
                ptt: false,
                fileName: `${safeTitle}.mp3`
            };
        }
    } catch (_) {
        // Fallback to direct MP3/audio buffer if ffmpeg/libmp3lame is unavailable
    } finally {
        try { fs.unlinkSync(inputPath); } catch (_) {}
        try { fs.unlinkSync(outputMp3Path); } catch (_) {}
    }

    const fallbackMime = contentType.includes('audio/')
        ? contentType.split(';')[0].trim()
        : 'audio/mpeg';

    return {
        audio: audioBuffer,
        mimetype: fallbackMime,
        ptt: false,
        fileName: `${safeTitle}.mp3`
    };
}

const musicPending = new Map(); // key -> {video, title, chatId, senderIds, createdAt}
const MUSIC_PENDING_TTL_MS = 10 * 60 * 1000;
// Taps can arrive with a different sender id form than the command
// (phone JID vs LID); exact-key lookup made taps silently do nothing.
function musicSenderIdForms(message) {
    const k = message?.key || {};
    return [k.participant, k.participantAlt, message?.participant, k.remoteJid, k.remoteJidAlt]
        .filter(Boolean).map(String);
}
function musicKey(chatId, message) {
    return `${chatId}:${musicSenderIdForms(message)[0] || ''}`;
}
function pruneMusicPending() {
    const now = Date.now();
    for (const [key, entry] of musicPending.entries()) {
        if (now - (entry.createdAt || 0) > MUSIC_PENDING_TTL_MS) musicPending.delete(key);
    }
}
function takeMusicPending(chatId, message) {
    pruneMusicPending();
    const forms = new Set(musicSenderIdForms(message));
    let latest = null;
    for (const [key, entry] of musicPending.entries()) {
        if (entry.chatId !== chatId) continue;
        if ((entry.senderIds || []).some((id) => forms.has(id))) {
            musicPending.delete(key);
            return entry;
        }
        if (!latest || entry.createdAt > latest.entry.createdAt) latest = { key, entry };
    }
    if (latest) {
        musicPending.delete(latest.key);
        return latest.entry;
    }
    return null;
}

async function downloadTrackAudio(video, videoTitle) {
    const failures = [];
    const urlSources = [
        ['Adeel', adeelAudio], ['Emmy-ytoolkit', emmyToolkitAudio], ['SaveTube', abzAudio], ['Emmy YouTube', emmyYoutubeAudio]
    ];
    for (const [name, fn] of urlSources) {
        try {
            const r = await fn({ youtubeUrl: video.url, title: videoTitle });
            const dl = r.buffer
                ? { buf: r.buffer, contentType: r.contentType || 'audio/mpeg' }
                : await downloadVerifiedAudioBuffer(r.downloadUrl);
            return { ...dl, title: sanitizeFileName(r.title, videoTitle), provider: name };
        } catch (e) {
            failures.push(`${name}: ${e?.response?.status || e?.message || e}`);
            console.warn(`[PLAY] ${name} failed:`, e?.message || e);
        }
    }
    try {
        const alt = await require('../lib/ytdlp').getAudio(video);
        return { buf: alt.buffer, contentType: alt.contentType, title: videoTitle, provider: 'yt-dlp' };
    } catch (e) { failures.push(`yt-dlp: ${e?.message || e}`); }
    try {
        const found = await fetchAudioWithFallback(video.url, videoTitle);
        return { ...found, ...(await downloadVerifiedAudioBuffer(found.downloadUrl)) };
    } catch (e) {
        failures.push(`Fallback: ${e?.message || e}`);
        throw new Error('All download sources failed. ' + failures.slice(0, 6).join(' | '));
    }
}

async function deliverMusicChoice(sock, chatId, message, pending, choice) {
    const track = await downloadTrackAudio(pending.video, pending.title);
    const playable = await preparePlayableAudio(track.buf, track.contentType, track.title || pending.title);
    if (choice === '2') {
        await sock.sendMessage(chatId, {
            document: playable.audio,
            mimetype: 'audio/mpeg',
            fileName: playable.fileName
        }, { quoted: message });
    } else if (choice === '3') {
        await sock.sendMessage(chatId, {
            audio: playable.audio,
            mimetype: playable.mimetype,
            ptt: true,
            fileName: playable.fileName
        }, { quoted: message });
    } else {
        await sock.sendMessage(chatId, {
            audio: playable.audio,
            mimetype: playable.mimetype,
            ptt: false,
            fileName: playable.fileName
        }, { quoted: message });
    }
}

async function handleMusicReply(sock, chatId, message) {
    const choice = getChoice(message, 'music');
    if (!['1', '2', '3'].includes(choice)) return false;
    const pending = takeMusicPending(chatId, message);
    if (!pending) {
        try {
            await sock.sendMessage(chatId, {
                text: formatPlayBanner([
                    '⌛ 𝐒𝐞𝐥𝐞𝐜𝐭𝐢𝐨𝐧 𝐄𝐱𝐩𝐢𝐫𝐞𝐝',
                    '𝐒𝐞𝐧𝐝 *.𝐦𝐮𝐬𝐢𝐜 <𝐬𝐨𝐧𝐠>* 𝐚𝐠𝐚𝐢𝐧',
                    '𝐚𝐧𝐝 𝐭𝐚𝐩 𝐚𝐧 𝐨𝐩𝐭𝐢𝐨𝐧.'
                ], '⚠️ 𝐌𝐔𝐒𝐈𝐂')
            }, { quoted: message });
        } catch (_) {}
        return true;
    }
    if (message?.key) {
        try { await sock.sendMessage(chatId, { react: { text: '⏳', key: message.key } }); } catch (_) {}
    }
    try {
        await deliverMusicChoice(sock, chatId, message, pending, choice);
    } catch (err) {
        console.error('[MUSIC] delivery error:', err?.message || err);
        await sock.sendMessage(chatId, { text: '❌ Could not fetch that audio. Try *.song <title>* or try again later.' }, { quoted: message });
    }
    return true;
}

// --- Main Play Command Handler ---
async function playCommand(sock, chatId, message) {
    const botName = getBrandTitle();

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Step 1: Parse Search Query ---
        // ".play <title>" and replying ".play" to a title/link both work
        const searchQuery = getCommandArg(message);

        if (!searchQuery) {
            await sock.sendMessage(chatId, {
                text: formatPlayBanner([
                    '⚠️ 𝐌𝐢𝐬𝐬𝐢𝐧𝐠 𝐒𝐨𝐧𝐠 𝐍𝐚𝐦𝐞 🎶',
                    '𝐔𝐬𝐚𝐠𝐞 : *.𝐩𝐥𝐚𝐲 <𝐬𝐨𝐧𝐠 𝐧𝐚𝐦𝐞 𝐨𝐫 𝐚𝐫𝐭𝐢𝐬𝐭>* 🎵',
                    '𝐓𝐢𝐩  : 𝐔𝐬𝐞 *.𝐬𝐨𝐧𝐠 <𝐪𝐮𝐞𝐫𝐲>* 𝐭𝐨 𝐬𝐞𝐥𝐞𝐜𝐭 𝐚 𝐟𝐨𝐫𝐦𝐚𝐭. 🎼'
                ], '⚠️ 𝐏𝐋𝐀𝐘 𝐔𝐒𝐀𝐆𝐄')
            }, { quoted: message });
            return;
        }

        // --- Step 2: Search YouTube (or use a pasted/replied link) ---
        const isLink = /^https?:\/\//i.test(searchQuery);
        const { videos } = isLink
            ? { videos: [{ url: searchQuery, title: searchQuery }] }
            : await yts(searchQuery);
        if (!Array.isArray(videos) || videos.length === 0) {
            await sock.sendMessage(chatId, {
                text: formatPlayBanner([
                    '🔍 𝐍𝐨 𝐒𝐨𝐧𝐠𝐬 𝐅𝐨𝐮𝐧𝐝 🎵',
                    `𝐐𝐮𝐞𝐫𝐲 : ${searchQuery}`
                ], '⚠️ 𝐒𝐄𝐀𝐑𝐂𝐇 𝐑𝐄𝐒𝐔𝐋𝐓')
            }, { quoted: message });
            return;
        }

        const video = videos[0];
        const videoTitle = sanitizeFileName(video.title || searchQuery, searchQuery);

        // Selector like .song: cover photo + tappable format options.
        pruneMusicPending();
        musicPending.set(musicKey(chatId, message), {
            video,
            title: videoTitle,
            chatId,
            senderIds: musicSenderIdForms(message),
            createdAt: Date.now()
        });
        let cover = null;
        if (video.thumbnail) {
            try {
                const img = await axios.get(video.thumbnail, { responseType: 'arraybuffer', timeout: 10000 });
                if (Buffer.from(img.data).length > 512) cover = Buffer.from(img.data);
            } catch (_) {}
        }
        await sendOptionMenu(sock, chatId, {
            text: `🎼 *${video.title || videoTitle}*\nChoose how to receive it:`,
            options: [
                { id: 'music:1', title: '🎵 Audio MP3', description: 'Play in chat' },
                { id: 'music:2', title: '📁 Audio File', description: 'Document download' },
                { id: 'music:3', title: '🎙️ Voice Note', description: 'PTT style' }
            ],
            quoted: message,
            buttonText: 'Choose an option',
            image: cover || undefined
        });
    } catch (error) {
        console.error('[PLAY] Error in play command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatPlayBanner([
                    '❌ 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐅𝐚𝐢𝐥𝐞𝐝 🎵',
                    '𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐟𝐞𝐭𝐜𝐡 𝐨𝐫 𝐬𝐞𝐧𝐝 𝐭𝐡𝐞 𝐚𝐮𝐝𝐢𝐨.',
                    '𝐓𝐫𝐲 *.𝐬𝐨𝐧𝐠 <𝐪𝐮𝐞𝐫𝐲>* 𝐨𝐫 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                ], '⚠️ 𝐏𝐋𝐀𝐘 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
        } catch (sendErr) {
            console.error('[PLAY] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = playCommand;
module.exports.handleMusicReply = handleMusicReply;
module.exports.downloadTrackAudio = downloadTrackAudio;
module.exports.deliverMusicChoice = deliverMusicChoice;
module.exports.musicPending = musicPending;
module.exports.musicKey = musicKey;
