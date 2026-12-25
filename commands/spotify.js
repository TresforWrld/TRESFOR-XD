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

const REQUEST_TIMEOUT_MS = 30000;
const spotifyPending = new Map(); // key -> {title, artist, chatId, senderIds, createdAt}
const PENDING_TTL_MS = 10 * 60 * 1000;
// A tap can arrive with a different sender id form than the command
// (phone JID vs LID, participant present on one and not the other).
// Keying pending selections on one exact form made taps silently do
// nothing, so collect every id form and fall back to the latest
// pending selection in the chat (same approach as commands/song.js).
function senderIdForms(message) {
    const k = message?.key || {};
    return [k.participant, k.participantAlt, message?.participant, k.remoteJid, k.remoteJidAlt]
        .filter(Boolean).map(String);
}
function spotifyKey(chatId, message) {
    return `${chatId}:${senderIdForms(message)[0] || ''}`;
}
function pruneSpotifyPending() {
    const now = Date.now();
    for (const [key, entry] of spotifyPending.entries()) {
        if (now - (entry.createdAt || 0) > PENDING_TTL_MS) spotifyPending.delete(key);
    }
}
function takeSpotifyPending(chatId, message) {
    pruneSpotifyPending();
    const forms = new Set(senderIdForms(message));
    let latest = null;
    for (const [key, entry] of spotifyPending.entries()) {
        if (entry.chatId !== chatId) continue;
        if ((entry.senderIds || []).some((id) => forms.has(id))) {
            spotifyPending.delete(key);
            return entry;
        }
        if (!latest || entry.createdAt > latest.entry.createdAt) latest = { key, entry };
    }
    if (latest) {
        spotifyPending.delete(latest.key);
        return latest.entry;
    }
    return null;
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
        // If iTunes errors or finds nothing, fall back to the raw query
        // so the user still gets the selector instead of a dead end.
        let r = null;
        try {
            const { data } = await axios.get('https://itunes.apple.com/search', {
                params: { term: query, media: 'music', entity: 'song', limit: 5 },
                timeout: REQUEST_TIMEOUT_MS,
                headers: { 'user-agent': 'Mozilla/5.0' }
            });
            const results = Array.isArray(data?.results) ? data.results : [];
            r = results.find((x) => x?.trackName) || null;
        } catch (searchErr) {
            console.warn('[SPOTIFY] iTunes search failed, using query fallback:', searchErr?.message || searchErr);
        }
        const title = r?.trackName || query;
        const artist = r?.artistName || '';
        const coverUrl = String(r?.artworkUrl100 || '').replace('100x100', '600x600');

        pruneSpotifyPending();
        spotifyPending.set(spotifyKey(chatId, message), {
            title,
            artist,
            chatId,
            senderIds: senderIdForms(message),
            createdAt: Date.now()
        });
        let cover = null;
        if (coverUrl) {
            try {
                const img = await axios.get(coverUrl, { responseType: 'arraybuffer', timeout: 10000 });
                if (Buffer.from(img.data).length > 512) cover = Buffer.from(img.data);
            } catch (_) {}
        }
        await sendOptionMenu(sock, chatId, {
            text: `🎵 *${title}*${artist ? ` — ${artist}` : ''}\nChoose how to receive it:`,
            options: [
                { id: 'spotify:1', title: '🎵 Audio MP3', description: 'Play in chat' },
                { id: 'spotify:2', title: '📁 Audio File', description: 'Document download' },
                { id: 'spotify:3', title: '🎙️ Voice Note', description: 'PTT style' }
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
    if (!['1', '2', '3'].includes(choice)) return false;
    const pending = takeSpotifyPending(chatId, message);
    if (!pending) {
        // Never silent: the selection expired or the bot restarted.
        try {
            await sock.sendMessage(chatId, {
                text: formatSpotifyBanner([
                    '⌛ 𝐒𝐞𝐥𝐞𝐜𝐭𝐢𝐨𝐧 𝐄𝐱𝐩𝐢𝐫𝐞𝐝',
                    '𝐒𝐞𝐧𝐝 *.𝐬𝐩𝐨𝐭𝐢𝐟𝐲 <𝐬𝐨𝐧𝐠>* 𝐚𝐠𝐚𝐢𝐧',
                    '𝐚𝐧𝐝 𝐭𝐚𝐩 𝐚𝐧 𝐨𝐩𝐭𝐢𝐨𝐧.'
                ], '⚠️ 𝐒𝐏𝐎𝐓𝐈𝐅𝐘')
            }, { quoted: message });
        } catch (_) {}
        return true;
    }
    if (message?.key) {
        try { await sock.sendMessage(chatId, { react: { text: '⏳', key: message.key } }); } catch (_) {}
    }
    try {
        const yts = require('yt-search');
        const searchText = [pending.title, pending.artist].filter(Boolean).join(' ');
        const { videos } = await yts(`${searchText} audio`);
        if (!videos?.length) throw new Error('no audio source found');
        const play = require('./play');
        let lastErr = null;
        // First result can be region-blocked/dead: try alternates.
        for (const video of videos.slice(0, 5)) {
            try {
                await play.deliverMusicChoice(sock, chatId, message,
                    { video, title: sanitizeFileName([pending.title, pending.artist].filter(Boolean).join(' - ')) }, choice);
                lastErr = null;
                break;
            } catch (e) {
                lastErr = e;
                console.warn('[SPOTIFY] alternate failed:', video?.title, e?.message || e);
            }
        }
        if (lastErr) throw lastErr;
    } catch (err) {
        console.error('[SPOTIFY] delivery error:', err?.message || err);
        await sock.sendMessage(chatId, {
            text: formatSpotifyBanner([
                '❌ 𝐂𝐨𝐮𝐥𝐝 𝐍𝐨𝐭 𝐅𝐞𝐭𝐜𝐡 𝐓𝐫𝐚𝐜𝐤',
                '𝐓𝐫𝐲 *.𝐬𝐨𝐧𝐠 <𝐭𝐢𝐭𝐥𝐞>* 𝐨𝐫',
                '𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
            ], '⚠️ 𝐒𝐏𝐎𝐓𝐈𝐅𝐘 𝐄𝐑𝐑𝐎𝐑')
        }, { quoted: message });
    }
    return true;
}

module.exports = spotifyCommand;
module.exports.handleSpotifyReply = handleSpotifyReply;
