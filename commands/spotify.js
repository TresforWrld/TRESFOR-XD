/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/spotify.js
 * Description : Searches and downloads Spotify tracks automatically without
 *               selection menus, sends a download-complete banner, and delivers
 *               the track as a voice note (PTT) in TRESFOR-XD style.
 * ============================================================================ */

const axios = require('axios');
const { getCommandArg, sendOptionMenu, getChoice } = require('../lib/downloadOptions');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const settings = require('../settings');
const { spotifyPlayerOption } = require('../lib/spotifyPlayer');

const REQUEST_TIMEOUT_MS = 30000;
const spotifyPending = new Map();
function spotifyKey(chatId, message) {
    return `${chatId}:${message?.key?.participant || message?.key?.remoteJid || ''}`;
}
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

        const query = getCommandArg(message);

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

        // Spotify's old free API is dead; search iTunes for the real
        // track + cover, then deliver audio through the music engine.
        const { data } = await axios.get('https://itunes.apple.com/search', {
            params: { term: query, media: 'music', entity: 'song', limit: 1 },
            timeout: REQUEST_TIMEOUT_MS,
            headers: { 'user-agent': 'Mozilla/5.0' }
        });
        const r = data?.results?.[0];
        if (!r) {
            await sock.sendMessage(chatId, {
                text: formatSpotifyBanner([
                    '❌ 𝐍𝐨 𝐓𝐫𝐚𝐜𝐤 𝐅𝐨𝐮𝐧𝐝',
                    `𝐐𝐮𝐞𝐫𝐲 : ${query}`,
                    '𝐓𝐫𝐲 𝐭𝐡𝐞 𝐞𝐱𝐚𝐜𝐭 𝐬𝐨𝐧𝐠 + 𝐚𝐫𝐭𝐢𝐬𝐭.'
                ], '⚠️ 𝐒𝐏𝐎𝐓𝐈𝐅𝐘 𝐍𝐎𝐓 𝐅𝐎𝐔𝐍𝐃')
            }, { quoted: message });
            return;
        }
        const title = r.trackName || query;
        const artist = r.artistName || 'Unknown Artist';
        const coverUrl = String(r.artworkUrl100 || '').replace('100x100', '600x600');

        let cover = null;
        if (coverUrl) {
            try {
                const img = await axios.get(coverUrl, { responseType: 'arraybuffer', timeout: 10000 });
                if (Buffer.from(img.data).length > 512) cover = Buffer.from(img.data);
            } catch (_) {}
        }
        spotifyPending.set(spotifyKey(chatId, message), {
            title,
            artist,
            album: r.collectionName || undefined,
            coverUrl: coverUrl || undefined,
            coverBuffer: cover || undefined,
            durationSeconds: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : undefined
        });
        await sendOptionMenu(sock, chatId, {
            text: `🎵 *${title}* — ${artist}\nChoose how to receive it:`,
            options: [
                { id: 'spotify:1', title: '🎵 Audio MP3', description: 'Play in chat' },
                { id: 'spotify:2', title: '📁 Audio File', description: 'Document download' },
                { id: 'spotify:3', title: '🎙️ Voice Note', description: 'PTT style' },
                spotifyPlayerOption('spotify')
            ],
            quoted: message,
            buttonText: 'Choose an option',
            image: cover || undefined
        });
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

async function handleSpotifyReply(sock, chatId, message) {
    const choice = getChoice(message, 'spotify');
    if (!choice) return false;
    const pending = spotifyPending.get(spotifyKey(chatId, message));
    if (!pending) return false;
    spotifyPending.delete(spotifyKey(chatId, message));
    try {
        const yts = require('yt-search');
        const { videos } = await yts(`${pending.title} ${pending.artist} audio`);
        if (!videos?.length) throw new Error('no audio source found');
        const play = require('./play');
        await play.deliverMusicChoice(sock, chatId, message, {
            video: videos[0],
            title: sanitizeFileName(`${pending.title} - ${pending.artist}`),
            meta: {
                title: pending.title,
                artist: pending.artist,
                album: pending.album,
                coverUrl: pending.coverUrl,
                coverBuffer: pending.coverBuffer,
                durationSeconds: pending.durationSeconds
            }
        }, choice);
    } catch (err) {
        console.error('[SPOTIFY] delivery error:', err?.message || err);
        await sock.sendMessage(chatId, { text: '❌ Could not fetch that track. Try *.song <title>* or try again later.' }, { quoted: message });
    }
    return true;
}

module.exports = spotifyCommand;
module.exports.handleSpotifyReply = handleSpotifyReply;
