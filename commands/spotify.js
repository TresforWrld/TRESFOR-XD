/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/spotify.js
 * Description : Searches and downloads Spotify tracks automatically without
 *               selection menus, sends a download-complete banner, and delivers
 *               the track as a voice note (PTT) in TRESFOR-XD style.
 * ============================================================================ */

const axios = require('axios');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const settings = require('../settings');

const REQUEST_TIMEOUT_MS = 30000;
const DOWNLOAD_TIMEOUT_MS = 45000;

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatSpotifyBanner(lines, headerTag = '🎵 𝐒𝐏𝐎𝐓𝐈𝐅𝐘') {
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

function extractMessageText(message) {
    const msg = message?.message || {};
    return String(
        msg.conversation ||
        msg.extendedTextMessage?.text ||
        msg.imageMessage?.caption ||
        msg.videoMessage?.caption ||
        ''
    ).trim();
}

function sanitizeFileName(name, fallback = 'track') {
    const cleaned = String(name || fallback)
        .replace(/[\\/:*?"<>|]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || fallback;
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

// --- Convert Audio Buffer to WhatsApp Voice Note (OGG/Opus) When Possible ---
async function prepareVoiceNoteAudio(audioBuffer, contentType) {
    const tmpDir = path.join(process.cwd(), 'tmp');
    if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
    }

    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inExt = contentType.includes('ogg') ? 'ogg' : 'mp3';
    const inputPath = path.join(tmpDir, `spt_${stamp}.${inExt}`);
    const outputPath = path.join(tmpDir, `spt_${stamp}.ogg`);

    try {
        fs.writeFileSync(inputPath, audioBuffer);
        await runFfmpeg([
            '-y',
            '-i', inputPath,
            '-c:a', 'libopus',
            '-b:a', '48k',
            '-vbr', 'on',
            '-application', 'voip',
            outputPath
        ]);

        const opusBuffer = fs.readFileSync(outputPath);
        if (opusBuffer && opusBuffer.length > 0) {
            return {
                buffer: opusBuffer,
                mimetype: 'audio/ogg; codecs=opus'
            };
        }
    } catch (_) {
        // Fallback to raw audio buffer if ffmpeg/libopus is unavailable
    } finally {
        try { fs.unlinkSync(inputPath); } catch (_) {}
        try { fs.unlinkSync(outputPath); } catch (_) {}
    }

    return {
        buffer: audioBuffer,
        mimetype: contentType.includes('audio/') ? contentType.split(';')[0] : 'audio/mpeg'
    };
}

// --- Main Spotify Command Handler ---
async function spotifyCommand(sock, chatId, message) {
    const botName = getBrandTitle();

    try {
        if (!sock || !chatId || !message?.key) return;

        const rawText = extractMessageText(message);
        const used = rawText ? rawText.split(/\s+/)[0] : '.spotify';
        const query = rawText.slice(used.length).trim();

        if (!query) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatSpotifyBanner([
                        '⚠️ 𝐔𝐬𝐚𝐠𝐞    : *.𝐬𝐩𝐨𝐭𝐢𝐟𝐲 <𝐬𝐨𝐧𝐠/𝐚𝐫𝐭𝐢𝐬𝐭/𝐤𝐞𝐲𝐰𝐨𝐫𝐝𝐬>*',
                        '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐬𝐩𝐨𝐭𝐢𝐟𝐲 𝐜𝐨𝐧 𝐜𝐚𝐥𝐦𝐚*'
                    ], '⚠️ 𝐒𝐏𝐎𝐓𝐈𝐅𝐘 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        const apiUrl = `https://okatsu-rolezapiiz.vercel.app/search/spotify?q=${encodeURIComponent(query)}`;
        const { data } = await axios.get(apiUrl, {
            timeout: REQUEST_TIMEOUT_MS,
            headers: { 'user-agent': 'Mozilla/5.0' }
        });

        const rawResult = data?.result;
        const r = Array.isArray(rawResult) ? rawResult[0] : rawResult;
        if (!data?.status || !r || typeof r !== 'object') {
            throw new Error(`Invalid API response: ${JSON.stringify(data)?.slice(0, 200)}`);
        }

        const audioUrl = String(r.audio || r.url || r.download || '').trim();
        if (!audioUrl || !audioUrl.startsWith('http')) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatSpotifyBanner([
                        '❌ 𝐍𝐨 𝐀𝐮𝐝𝐢𝐨 𝐅𝐨𝐮𝐧𝐝',
                        `𝐐𝐮𝐞𝐫𝐲 : ${query}`,
                        '𝐍𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝𝐚𝐛𝐥𝐞 𝐚𝐮𝐝𝐢𝐨 𝐟𝐨𝐮𝐧𝐝 𝐟𝐨𝐫 𝐭𝐡𝐢𝐬 𝐪𝐮𝐞𝐫𝐲.'
                    ], '⚠️ 𝐒𝐏𝐎𝐓𝐈𝐅𝐘 𝐍𝐎𝐓 𝐅𝐎𝐔𝐍𝐃')
                },
                { quoted: message }
            );
            return;
        }

        const audioRes = await axios.get(audioUrl, {
            responseType: 'arraybuffer',
            timeout: DOWNLOAD_TIMEOUT_MS,
            headers: {
                'user-agent': 'Mozilla/5.0',
                'referer': 'https://open.spotify.com/'
            }
        });

        const audioBuffer = Buffer.from(audioRes.data);
        const contentType = String(audioRes.headers['content-type'] || '').toLowerCase();
        if (!audioBuffer.length || contentType.includes('text/html')) {
            throw new Error(`Audio download returned invalid content-type: ${contentType || 'unknown'}`);
        }

        const title = r.title || r.name || 'Unknown Title';
        const artist = r.artist || 'Unknown Artist';
        const duration = r.duration || 'N/A';
        const trackUrl = r.url || 'N/A';

        const infoBanner = formatSpotifyBanner([
            '🎵 𝐒𝐩𝐨𝐭𝐢𝐟𝐲 𝐓𝐫𝐚𝐜𝐤',
            `𝐓𝐢𝐭𝐥𝐞    : ${title}`,
            `𝐀𝐫𝐭𝐢𝐬𝐭  : ${artist}`,
            `𝐃𝐮𝐫𝐚𝐭𝐢𝐨𝐧 : ${duration}`,
            `𝐋𝐢𝐧𝐤    : ${trackUrl}`
        ], '🎵 𝐒𝐏𝐎𝐓𝐈𝐅𝐘 𝐏𝐋𝐀𝐘𝐄𝐑');

        const thumbUrl = typeof r.thumbnails === 'string' && r.thumbnails.trim()
            ? r.thumbnails.trim()
            : (Array.isArray(r.thumbnails) && r.thumbnails[0] ? String(r.thumbnails[0]).trim() : '');

        if (thumbUrl) {
            try {
                await sock.sendMessage(
                    chatId,
                    {
                        image: { url: thumbUrl },
                        caption: infoBanner
                    },
                    { quoted: message }
                );
            } catch (thumbErr) {
                console.warn('[SPOTIFY] thumbnail send failed, falling back to text:', thumbErr?.message || thumbErr);
                await sock.sendMessage(chatId, { text: infoBanner }, { quoted: message });
            }
        } else {
            await sock.sendMessage(chatId, { text: infoBanner }, { quoted: message });
        }

        const voiceNote = await prepareVoiceNoteAudio(audioBuffer, contentType);
        const safeName = sanitizeFileName(title, 'spotify_track');

        await sock.sendMessage(
            chatId,
            {
                text: formatSpotifyBanner([
                    '✅ 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐂𝐨𝐦𝐩𝐥𝐞𝐭𝐞',
                    `𝐓𝐢𝐭𝐥𝐞   : ${title}`,
                    `𝐀𝐫𝐭𝐢𝐬𝐭 : ${artist}`,
                    '🎙️ 𝐒𝐞𝐧𝐝𝐢𝐧𝐠 𝐚𝐬 𝐯𝐨𝐢𝐜𝐞 𝐧𝐨𝐭𝐞...'
                ], '✅ 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃 𝐂𝐎𝐌𝐏𝐋𝐄𝐓𝐄')
            },
            { quoted: message }
        );

        await sock.sendMessage(
            chatId,
            {
                audio: voiceNote.buffer,
                mimetype: voiceNote.mimetype,
                ptt: true,
                fileName: `${safeName}.ogg`,
                contextInfo: {
                    forwardingScore: 1,
                    isForwarded: true,
                    forwardedNewsletterMessageInfo: {
                        newsletterJid: '',
                        newsletterName: botName,
                        serverMessageId: -1
                    }
                }
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[SPOTIFY] error:', error?.response?.status || '', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatSpotifyBanner([
                        '❌ 𝐒𝐩𝐨𝐭𝐢𝐟𝐲 𝐄𝐫𝐫𝐨𝐫',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐟𝐞𝐭𝐜𝐡 𝐒𝐩𝐨𝐭𝐢𝐟𝐲 𝐚𝐮𝐝𝐢𝐨.',
                        '𝐓𝐫𝐲 𝐚𝐧𝐨𝐭𝐡𝐞𝐫 𝐪𝐮𝐞𝐫𝐲 𝐥𝐚𝐭𝐞𝐫.'
                    ], '⚠️ 𝐒𝐏𝐎𝐓𝐈𝐅𝐘 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[SPOTIFY] error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = spotifyCommand;
