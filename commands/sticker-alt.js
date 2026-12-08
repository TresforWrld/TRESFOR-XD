const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let webp = null;
try {
    webp = require('node-webpmux');
} catch (_) {}

const tempDir = path.join(process.cwd(), 'temp');

function formatStickerAltBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function safeUnlink(filePath) {
    if (!filePath) return;
    try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (_) {}
}

function runFfmpegWebp(inputPath, outputPath, isVideo) {
    const args = isVideo
        ? [
            '-y',
            '-i',
            inputPath,
            '-vf',
            'scale=320:320:force_original_aspect_ratio=decrease,fps=12',
            '-c:v',
            'libwebp',
            '-preset',
            'default',
            '-loop',
            '0',
            '-vsync',
            '0',
            '-pix_fmt',
            'yuva420p',
            '-quality',
            '65',
            '-compression_level',
            '6',
            '-t',
            '6',
            outputPath
        ]
        : [
            '-y',
            '-i',
            inputPath,
            '-vf',
            'scale=320:320:force_original_aspect_ratio=decrease,format=rgba',
            '-c:v',
            'libwebp',
            '-preset',
            'default',
            '-loop',
            '0',
            '-vsync',
            '0',
            '-pix_fmt',
            'yuva420p',
            '-quality',
            '75',
            '-compression_level',
            '6',
            outputPath
        ];

    return new Promise((resolve, reject) => {
        execFile('ffmpeg', args, (error, _stdout, stderr) => {
            if (error) {
                console.error('[STICKER-ALT] FFmpeg error:', error?.message || error);
                if (stderr) console.error('[STICKER-ALT] FFmpeg stderr:', stderr);
                reject(error);
            } else {
                resolve();
            }
        });
    });
}

async function addTresforMetadata(webpBuffer) {
    if (!webp) return webpBuffer;

    try {
        const img = new webp.Image();
        await img.load(webpBuffer);

        const metadata = {
            'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
            'sticker-pack-name': '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃',
            'sticker-pack-publisher': '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃',
            'emojis': ['🌹', '❄️']
        };

        const exifAttr = Buffer.from([
            0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
            0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x16, 0x00, 0x00, 0x00
        ]);
        const jsonBuffer = Buffer.from(JSON.stringify(metadata), 'utf8');
        const exif = Buffer.concat([exifAttr, jsonBuffer]);
        exif.writeUIntLE(jsonBuffer.length, 14, 4);

        img.exif = exif;
        return await img.save(null);
    } catch (_) {
        return webpBuffer;
    }
}

async function stickerCommand(sock, chatId, message) {
    let tempInput = null;
    let tempOutput = null;

    try {
        const quotedMsg = message?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        if (!quotedMsg) {
            await sock.sendMessage(chatId, {
                text: formatStickerAltBanner([
                    '❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐨𝐫 𝐯𝐢𝐝𝐞𝐨!'
                ])
            }, { quoted: message });
            return;
        }

        const mediaType = quotedMsg.imageMessage
            ? 'imageMessage'
            : quotedMsg.videoMessage
                ? 'videoMessage'
                : null;

        if (!mediaType) {
            await sock.sendMessage(chatId, {
                text: formatStickerAltBanner([
                    '❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐨𝐫 𝐯𝐢𝐝𝐞𝐨!'
                ])
            }, { quoted: message });
            return;
        }

        const downloadKind = mediaType === 'imageMessage' ? 'image' : 'video';
        const stream = await downloadContentFromMessage(quotedMsg[mediaType], downloadKind);
        const chunks = [];
        for await (const chunk of stream) {
            chunks.push(chunk);
        }
        const buffer = Buffer.concat(chunks);

        if (!buffer || buffer.length === 0) {
            throw new Error('Downloaded media buffer is empty');
        }

        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true });
        }

        const ext = mediaType === 'imageMessage' ? 'jpg' : 'mp4';
        tempInput = path.join(tempDir, `temp_${Date.now()}.${ext}`);
        tempOutput = path.join(tempDir, `sticker_${Date.now()}.webp`);

        fs.writeFileSync(tempInput, buffer);

        await runFfmpegWebp(tempInput, tempOutput, mediaType === 'videoMessage');

        const rawWebp = fs.readFileSync(tempOutput);
        const finalSticker = await addTresforMetadata(rawWebp);

        await sock.sendMessage(chatId, {
            sticker: finalSticker
        }, { quoted: message });
    } catch (error) {
        console.error('[STICKER-ALT] Error in sticker command:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatStickerAltBanner([
                '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐜𝐫𝐞𝐚𝐭𝐞 𝐬𝐭𝐢𝐜𝐤𝐞𝐫!'
            ])
        }, { quoted: message });
    } finally {
        safeUnlink(tempInput);
        safeUnlink(tempOutput);
    }
}

module.exports = stickerCommand;
