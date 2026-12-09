/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/audiosticker.js
 * Description : Attaches an audio clip/voice note to a sticker or image to
 *               create an audio-paired sticker.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const settings = require('../settings');

function tempPath(ext) {
    const dir = process.env.TMPDIR || path.join(process.cwd(), 'temp');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, `asticker_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`);
}

async function downloadToBuffer(mediaObj, mediaType) {
    const stream = await downloadContentFromMessage(mediaObj, mediaType);
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

function buildAnimatedWebpWithAudio(visualPath, isAnimatedVisual, audioPath, outWebpPath) {
    return new Promise((resolve, reject) => {
        const cmd = ffmpeg();

        if (isAnimatedVisual) {
            cmd.input(visualPath).inputOptions(['-stream_loop', '-1']);
        } else {
            cmd.input(visualPath).inputOptions(['-loop', '1']);
        }

        cmd.input(audioPath)
            .outputOptions([
                '-t', '6',
                '-vcodec', 'libwebp',
                '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,fps=15',
                '-loop', '0',
                '-preset', 'default',
                '-an',
                '-vsync', '0'
            ])
            .format('webp')
            .on('end', () => resolve())
            .on('error', (err) => reject(err))
            .save(outWebpPath);
    });
}

function trimAudioClip(audioPath, outAudioPath) {
    return new Promise((resolve, reject) => {
        ffmpeg(audioPath)
            .setDuration(6)
            .audioCodec('libmp3lame')
            .audioBitrate('128k')
            .format('mp3')
            .on('end', () => resolve())
            .on('error', (err) => reject(err))
            .save(outAudioPath);
    });
}

async function audioStickerCommand(sock, chatId, message) {
    const visualIn = tempPath('webp');
    const audioIn = tempPath('ogg');
    const webpOut = tempPath('out.webp');
    const audioOut = tempPath('clip.mp3');

    try {
        if (!sock || !chatId || !message?.key) return;

        const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const stickerMsg = quoted?.stickerMessage || message.message?.stickerMessage;
        const imageMsg = quoted?.imageMessage || message.message?.imageMessage;
        const audioMsg = quoted?.audioMessage || message.message?.audioMessage;

        if (!audioMsg) {
            await sock.sendMessage(
                chatId,
                {
                    text: '❌ Reply to an *audio / voice note* (with a sticker or image replied/attached) using *.audiosticker*.'
                },
                { quoted: message }
            );
            return;
        }

        const audioBuf = await downloadToBuffer(audioMsg, 'audio');
        fs.writeFileSync(audioIn, audioBuf);
        await trimAudioClip(audioIn, audioOut);

        let visualBuf = null;
        let isAnimated = false;

        if (stickerMsg) {
            visualBuf = await downloadToBuffer(stickerMsg, 'sticker');
            isAnimated = Boolean(stickerMsg.isAnimated);
        } else if (imageMsg) {
            visualBuf = await downloadToBuffer(imageMsg, 'image');
            isAnimated = false;
        }

        if (visualBuf && visualBuf.length) {
            fs.writeFileSync(visualIn, visualBuf);
            await buildAnimatedWebpWithAudio(visualIn, isAnimated, audioOut, webpOut);
            await sock.sendMessage(
                chatId,
                {
                    sticker: fs.readFileSync(webpOut),
                    packname: settings?.packname || 'TRESFOR-XD',
                    author: settings?.author || 'ANICADE Tech'
                },
                { quoted: message }
            );
        }

        await sock.sendMessage(
            chatId,
            {
                audio: fs.readFileSync(audioOut),
                mimetype: 'audio/mpeg',
                ptt: false
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[AUDIOSTICKER] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: '❌ Failed to create audio sticker.' },
            { quoted: message }
        );
    } finally {
        for (const p of [visualIn, audioIn, webpOut, audioOut]) {
            if (fs.existsSync(p)) {
                fs.unlink(p, () => {});
            }
        }
    }
}

module.exports = audioStickerCommand;
