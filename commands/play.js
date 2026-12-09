/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/play.js
 * Description : Searches YouTube tracks, renders a bold 🎶 NOW QUEUED card
 *               with song details and music emojis, downloads/validates
 *               audio, sends the download-complete banner, and delivers
 *               playable audio/voice notes right below it.
 * ============================================================================ */

const yts = require('yt-search');
const axios = require('axios');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const settings = require('../settings');

const API_TIMEOUT_MS = 60000;
const AUDIO_DOWNLOAD_TIMEOUT_MS = 90000;
const MAX_AUDIO_BYTES = 64 * 1024 * 1024;
const MIN_VALID_AUDIO_BYTES = 2048;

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

🎧 *𝐀𝐮𝐭𝐨-𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝𝐢𝐧𝐠 𝐩𝐥𝐚𝐲𝐚𝐛𝐥𝐞 𝐚𝐮𝐝𝐢𝐨...* 🎶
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

    const downloadUrl =
        r.downloadUrl ||
        r.download_url ||
        r.url ||
        r.audio ||
        d.downloadUrl ||
        d.download_url ||
        d.url ||
        d.audio ||
        payload.downloadUrl ||
        payload.url ||
        '';

    const title =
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

async function fetchKnightbotAudio(videoUrl, fallbackTitle) {
    const endpoints = [
        `https://knightbot-api.vercel.app/api/ytmp3?url=${encodeURIComponent(videoUrl)}`,
        `https://knightbot-api.vercel.app/api/download/ytmp3?url=${encodeURIComponent(videoUrl)}`
    ];

    let lastErr = null;
    for (const endpoint of endpoints) {
        try {
            const res = await axios.get(endpoint, {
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

async function downloadVerifiedAudioBuffer(downloadUrl) {
    const res = await axios.get(downloadUrl, {
        responseType: 'arraybuffer',
        timeout: AUDIO_DOWNLOAD_TIMEOUT_MS,
        maxContentLength: MAX_AUDIO_BYTES,
        maxBodyLength: MAX_AUDIO_BYTES,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
    });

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
        execFile('ffmpeg', args, { timeout: 30000 }, (err, _stdout, stderr) => {
            if (err) {
                reject(new Error(stderr || err.message || 'FFmpeg conversion failed'));
                return;
            }
            resolve();
        });
    });
}

// --- Transcode Audio to Playable WhatsApp Voice Note (OGG/Opus) With MP3 Fallback ---
async function preparePlayableAudio(audioBuffer, contentType, safeTitle) {
    const tmpDir = path.join(os.tmpdir(), 'tresfor_play');
    if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
    }

    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inExt = contentType.includes('ogg') ? 'ogg' : contentType.includes('m4a') ? 'm4a' : 'mp3';
    const inputPath = path.join(tmpDir, `in_${stamp}.${inExt}`);
    const outputOggPath = path.join(tmpDir, `out_${stamp}.ogg`);

    try {
        fs.writeFileSync(inputPath, audioBuffer);
        await runFfmpeg([
            '-y',
            '-i', inputPath,
            '-vn',
            '-c:a', 'libopus',
            '-b:a', '48k',
            '-vbr', 'on',
            '-application', 'voip',
            outputOggPath
        ]);

        const oggBuffer = fs.readFileSync(outputOggPath);
        const isOggContainer = oggBuffer && oggBuffer.length >= 512 && oggBuffer.toString('ascii', 0, 4) === 'OggS';
        if (isOggContainer) {
            return {
                audio: oggBuffer,
                mimetype: 'audio/ogg; codecs=opus',
                ptt: true,
                fileName: `${safeTitle}.ogg`
            };
        }
    } catch (_) {
        // Fallback to direct audio buffer if ffmpeg/libopus is unavailable
    } finally {
        try { fs.unlinkSync(inputPath); } catch (_) {}
        try { fs.unlinkSync(outputOggPath); } catch (_) {}
    }

    const fallbackMime = contentType.includes('audio/')
        ? contentType.split(';')[0].trim()
        : 'audio/mpeg';

    return {
        audio: audioBuffer,
        mimetype: fallbackMime,
        ptt: false,
        fileName: `${safeTitle}.${fallbackMime.includes('ogg') ? 'ogg' : 'mp3'}`
    };
}

// --- Main Play Command Handler ---
async function playCommand(sock, chatId, message) {
    const botName = getBrandTitle();

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Step 1: Parse Search Query ---
        const text = extractMessageText(message);
        const searchQuery = text.split(/\s+/).slice(1).join(' ').trim();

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

        // --- Step 2: Search YouTube ---
        const { videos } = await yts(searchQuery);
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

        // --- Step 3: Send Large Queued Song Card ---
        await sock.sendMessage(chatId, {
            text: formatQueuedSongCard(video, videoTitle)
        }, { quoted: message });

        // --- Step 4: Fetch, Download & Prepare Playable Audio ---
        const { downloadUrl, title } = await fetchKnightbotAudio(video.url, videoTitle);
        const { buf: rawAudioBuffer, contentType } = await downloadVerifiedAudioBuffer(downloadUrl);
        const playable = await preparePlayableAudio(rawAudioBuffer, contentType, title);

        // --- Step 5: Send Final Download Complete Message, Then Playable Audio Right Below It ---
        await sock.sendMessage(chatId, {
            text: formatPlayBanner([
                '✅ 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐂𝐨𝐦𝐩𝐥𝐞𝐭𝐞 🎶',
                `🎼 𝐓𝐢𝐭𝐥𝐞 : ${title}`,
                playable.ptt ? '🎙️ 𝐒𝐞𝐧𝐝𝐢𝐧𝐠 𝐩𝐥𝐚𝐲𝐚𝐛𝐥𝐞 𝐯𝐨𝐢𝐜𝐞 𝐧𝐨𝐭𝐞 𝐛𝐞𝐥𝐨𝐰... 🎵' : '🎧 𝐒𝐞𝐧𝐝𝐢𝐧𝐠 𝐩𝐥𝐚𝐲𝐚𝐛𝐥𝐞 𝐚𝐮𝐝𝐢𝐨 𝐛𝐞𝐥𝐨𝐰... 🎵',
                '𝐅𝐨𝐫𝐦𝐚𝐭 𝐂𝐡𝐨𝐢𝐜𝐞 : 𝐔𝐬𝐞 *.𝐬𝐨𝐧𝐠* 𝐢𝐟 𝐲𝐨𝐮 𝐰𝐚𝐧𝐭 𝐭𝐨 𝐩𝐢𝐜𝐤 𝐚 𝐟𝐨𝐫𝐦𝐚𝐭.',
                `𝐁𝐲    : ${botName}`
            ], '✅ 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃 𝐂𝐎𝐌𝐏𝐋𝐄𝐓𝐄')
        }, { quoted: message });

        await sock.sendMessage(chatId, {
            audio: playable.audio,
            mimetype: playable.mimetype,
            ptt: playable.ptt,
            fileName: playable.fileName
        }, { quoted: message });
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
