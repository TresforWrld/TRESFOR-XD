/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/toaudio.js
 * Description : Converts a replied video message into audio via Knightbot API
 *               (with local ffmpeg fallback).
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const ffmpeg = require('fluent-ffmpeg');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { fetchBuffer } = require('../lib/myfunc');
const settings = require('../settings');

const KNIGHTBOT_API_BASE = process.env.KNIGHTBOT_API_URL || 'https://api.knightbot.icu';
const KNIGHTBOT_API_KEY = process.env.KNIGHTBOT_API_KEY || settings?.knightbotApiKey || '';

function createTempPath(ext) {
    const tempDir = process.env.TMPDIR || path.join(process.cwd(), 'temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    return path.join(tempDir, `toaudio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`);
}

async function convertViaKnightbotApi(videoBuffer) {
    const endpoints = [
        `${KNIGHTBOT_API_BASE}/api/toaudio`,
        `${KNIGHTBOT_API_BASE}/api/tools/toaudio`,
        `${KNIGHTBOT_API_BASE}/api/convert/toaudio`
    ];

    const base64Video = videoBuffer.toString('base64');

    for (const url of endpoints) {
        try {
            const res = await axios.post(
                url,
                {
                    videoBase64: base64Video,
                    mimeType: 'video/mp4',
                    ...(KNIGHTBOT_API_KEY ? { apikey: KNIGHTBOT_API_KEY, key: KNIGHTBOT_API_KEY } : {})
                },
                { timeout: 45000 }
            );

            const data = res?.data || {};
            const audioUrl =
                data?.result?.url ||
                data?.result?.audio ||
                data?.result?.download_url ||
                data?.url ||
                data?.audio ||
                '';

            if (typeof audioUrl === 'string' && /^https?:\/\//i.test(audioUrl)) {
                const buf = await fetchBuffer(audioUrl);
                if (Buffer.isBuffer(buf) && buf.length > 0) return buf;
            }

            const audioB64 = data?.result?.base64 || data?.base64 || '';
            if (typeof audioB64 === 'string' && audioB64.length > 100) {
                const buf = Buffer.from(audioB64, 'base64');
                if (buf.length > 0) return buf;
            }
        } catch (_) {}
    }

    return null;
}

function convertViaFfmpeg(inputPath, outputPath) {
    return new Promise((resolve, reject) => {
        ffmpeg(inputPath)
            .noVideo()
            .audioCodec('libmp3lame')
            .audioBitrate('128k')
            .format('mp3')
            .on('end', () => resolve())
            .on('error', (err) => reject(err))
            .save(outputPath);
    });
}

async function toAudioCommand(sock, chatId, message) {
    const inputVideoPath = createTempPath('mp4');
    const outputAudioPath = createTempPath('mp3');

    try {
        if (!sock || !chatId || !message?.key) return;

        const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const videoMsg = quoted?.videoMessage || message.message?.videoMessage;

        if (!videoMsg) {
            await sock.sendMessage(
                chatId,
                { text: '❌ Please reply to a video with *.toaudio* to convert it into audio.' },
                { quoted: message }
            );
            return;
        }

        const stream = await downloadContentFromMessage(videoMsg, 'video');
        const chunks = [];
        for await (const chunk of stream) {
            chunks.push(chunk);
        }
        const videoBuffer = Buffer.concat(chunks);

        if (!videoBuffer.length) {
            await sock.sendMessage(
                chatId,
                { text: '❌ Could not download the video to convert.' },
                { quoted: message }
            );
            return;
        }

        let audioBuffer = await convertViaKnightbotApi(videoBuffer);

        if (!audioBuffer) {
            fs.writeFileSync(inputVideoPath, videoBuffer);
            await convertViaFfmpeg(inputVideoPath, outputAudioPath);
            audioBuffer = fs.readFileSync(outputAudioPath);
        }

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
        console.error('[TOAUDIO] Conversion error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: '❌ Failed to convert video to audio.' },
            { quoted: message }
        );
    } finally {
        for (const p of [inputVideoPath, outputAudioPath]) {
            if (fs.existsSync(p)) {
                fs.unlink(p, () => {});
            }
        }
    }
}

module.exports = toAudioCommand;
