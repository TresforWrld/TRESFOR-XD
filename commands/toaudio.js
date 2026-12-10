/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/toaudio.js
 * Description : Converts a replied video or voice note into an MP3 audio
 *               message using ffmpeg.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { promisify } = require('util');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { formatCard, formatError } = require('../lib/uiFormat');

const execAsync = promisify(exec);
const TMP_DIR = path.join(process.cwd(), 'tmp');

async function downloadMediaBuffer(mediaObj, mediaType) {
    const stream = await downloadContentFromMessage(mediaObj, mediaType);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
}

async function toAudioCommand(sock, chatId, message) {
    let inputPath = '';
    let outputPath = '';

    try {
        if (!sock || !chatId || !message?.key) return;

        const m = message.message || {};
        const quoted =
            m.extendedTextMessage?.contextInfo?.quotedMessage ||
            m.videoMessage?.contextInfo?.quotedMessage ||
            null;

        const targetMedia = quoted?.videoMessage || quoted?.audioMessage || m.videoMessage;
        const mediaType = quoted?.videoMessage || m.videoMessage ? 'video' : quoted?.audioMessage ? 'audio' : null;

        if (!targetMedia || !mediaType) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('🎵 𝐓𝐎𝐀𝐔𝐃𝐈𝐎 𝐆𝐔𝐈𝐃𝐄', [
                        'Reply to a *video* or *voice note* with *.toaudio*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        if (!fs.existsSync(TMP_DIR)) {
            fs.mkdirSync(TMP_DIR, { recursive: true });
        }

        const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        inputPath = path.join(TMP_DIR, `in_${stamp}.${mediaType === 'video' ? 'mp4' : 'ogg'}`);
        outputPath = path.join(TMP_DIR, `out_${stamp}.mp3`);

        const buffer = await downloadMediaBuffer(targetMedia, mediaType);
        fs.writeFileSync(inputPath, buffer);

        await execAsync(`ffmpeg -y -i "${inputPath}" -vn -ar 44100 -ac 2 -b:a 192k "${outputPath}"`);

        if (!fs.existsSync(outputPath)) {
            throw new Error('FFmpeg did not generate output audio.');
        }

        const audioBuffer = fs.readFileSync(outputPath);
        await sock.sendMessage(
            chatId,
            {
                audio: audioBuffer,
                mimetype: 'audio/mpeg',
                ptt: false
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[TOAUDIO] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            {
                text: formatError(
                    '❌ 𝐓𝐎𝐀𝐔𝐃𝐈𝐎 𝐄𝐑𝐑𝐎𝐑',
                    err?.message || 'Conversion failed. Make sure ffmpeg is installed on the host.'
                )
            },
            { quoted: message }
        );
    } finally {
        try { if (inputPath && fs.existsSync(inputPath)) fs.unlinkSync(inputPath); } catch (_) {}
        try { if (outputPath && fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
    }
}

module.exports = toAudioCommand;
