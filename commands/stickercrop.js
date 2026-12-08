const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const settings = require('../settings');
const webp = require('node-webpmux');
const crypto = require('crypto');

function formatCropBanner(lines) {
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

function runCropFfmpeg(inputPath, outputPath, isAnimated, isLargeFile) {
    let args;

    if (isAnimated) {
        if (isLargeFile) {
            args = [
                '-y',
                '-i',
                inputPath,
                '-t',
                '2',
                '-vf',
                'crop=min(iw\\,ih):min(iw\\,ih),scale=512:512,fps=8',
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
                '30',
                '-compression_level',
                '6',
                '-b:v',
                '100k',
                '-max_muxing_queue_size',
                '1024',
                outputPath
            ];
        } else {
            args = [
                '-y',
                '-i',
                inputPath,
                '-t',
                '3',
                '-vf',
                'crop=min(iw\\,ih):min(iw\\,ih),scale=512:512,fps=12',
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
                '50',
                '-compression_level',
                '6',
                '-b:v',
                '150k',
                '-max_muxing_queue_size',
                '1024',
                outputPath
            ];
        }
    } else {
        args = [
            '-y',
            '-i',
            inputPath,
            '-vf',
            'crop=min(iw\\,ih):min(iw\\,ih),scale=512:512,format=rgba',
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
    }

    return new Promise((resolve, reject) => {
        execFile('ffmpeg', args, (error, stdout, stderr) => {
            if (error) {
                console.error('[STICKERCROP] FFmpeg error:', error?.message || error);
                if (stderr) console.error('[STICKERCROP] FFmpeg stderr:', stderr);
                reject(error);
            } else {
                resolve({ stdout, stderr });
            }
        });
    });
}

function buildCropExif(emojis = ['✂️']) {
    const packname = settings?.packname || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const publisher = '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    const json = {
        'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
        'sticker-pack-name': packname,
        'sticker-pack-publisher': publisher,
        'emojis': emojis
    };

    const exifAttr = Buffer.from([
        0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x16, 0x00, 0x00, 0x00
    ]);
    const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
    const exif = Buffer.concat([exifAttr, jsonBuffer]);
    exif.writeUIntLE(jsonBuffer.length, 14, 4);
    return exif;
}

async function stickercropCommand(sock, chatId, message) {
    const messageToQuote = message;
    let targetMessage = message;
    let tempInput = null;
    let tempOutput = null;

    if (message?.message?.extendedTextMessage?.contextInfo?.quotedMessage) {
        const quotedInfo = message.message.extendedTextMessage.contextInfo;
        targetMessage = {
            key: {
                remoteJid: chatId,
                id: quotedInfo.stanzaId,
                participant: quotedInfo.participant
            },
            message: quotedInfo.quotedMessage
        };
    }

    const mediaMessage =
        targetMessage?.message?.imageMessage ||
        targetMessage?.message?.videoMessage ||
        targetMessage?.message?.documentMessage ||
        targetMessage?.message?.stickerMessage;

    if (!mediaMessage) {
        await sock.sendMessage(chatId, {
            text: formatCropBanner([
                '✂️ 𝐒𝐭𝐢𝐜𝐤𝐞𝐫 𝐂𝐫𝐨𝐩',
                '𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞/𝐯𝐢𝐝𝐞𝐨/𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐰𝐢𝐭𝐡 *.𝐜𝐫𝐨𝐩*,',
                '𝐨𝐫 𝐬𝐞𝐧𝐝 𝐨𝐧𝐞 𝐰𝐢𝐭𝐡 *.𝐜𝐫𝐨𝐩* 𝐚𝐬 𝐭𝐡𝐞 𝐜𝐚𝐩𝐭𝐢𝐨𝐧.'
            ])
        }, { quoted: messageToQuote });
        return;
    }

    try {
        const mediaBuffer = await downloadMediaMessage(
            targetMessage,
            'buffer',
            {},
            {
                logger: undefined,
                reuploadRequest: sock.updateMediaMessage
            }
        );

        if (!mediaBuffer || !Buffer.isBuffer(mediaBuffer) || mediaBuffer.length === 0) {
            await sock.sendMessage(chatId, {
                text: formatCropBanner([
                    '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐦𝐞𝐝𝐢𝐚.',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧.'
                ])
            }, { quoted: messageToQuote });
            return;
        }

        const tmpDir = path.join(process.cwd(), 'tmp');
        if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
        }

        tempInput = path.join(tmpDir, `temp_${Date.now()}`);
        tempOutput = path.join(tmpDir, `crop_${Date.now()}.webp`);

        fs.writeFileSync(tempInput, mediaBuffer);

        const isAnimated = Boolean(
            mediaMessage.mimetype?.includes('gif') ||
            mediaMessage.mimetype?.includes('video') ||
            mediaMessage.seconds > 0
        );

        const fileSizeKB = mediaBuffer.length / 1024;
        const isLargeFile = fileSizeKB > 5000;

        await runCropFfmpeg(tempInput, tempOutput, isAnimated, isLargeFile);

        if (!fs.existsSync(tempOutput)) {
            throw new Error('FFmpeg failed to create output file');
        }

        const outputStats = fs.statSync(tempOutput);
        if (outputStats.size === 0) {
            throw new Error('FFmpeg created empty output file');
        }

        const webpBuffer = fs.readFileSync(tempOutput);
        const finalSizeKB = webpBuffer.length / 1024;
        console.log(`[STICKERCROP] Final sticker size: ${Math.round(finalSizeKB)} KB`);

        if (finalSizeKB > 1000) {
            console.log(`[STICKERCROP] Warning: Sticker size (${Math.round(finalSizeKB)} KB) exceeds 1MB`);
        }

        const img = new webp.Image();
        await img.load(webpBuffer);
        img.exif = buildCropExif(['✂️', '🌹']);

        const finalBuffer = await img.save(null);

        await sock.sendMessage(chatId, {
            sticker: finalBuffer
        }, { quoted: messageToQuote });
    } catch (error) {
        console.error('[STICKERCROP] Error in stickercrop command:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatCropBanner([
                '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐜𝐫𝐨𝐩 𝐬𝐭𝐢𝐜𝐤𝐞𝐫!',
                '𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐰𝐢𝐭𝐡 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐨𝐫 𝐬𝐡𝐨𝐫𝐭 𝐯𝐢𝐝𝐞𝐨.'
            ])
        }, { quoted: messageToQuote });
    } finally {
        safeUnlink(tempInput);
        safeUnlink(tempOutput);
    }
}

module.exports = stickercropCommand;

// Helper: convert a raw media buffer to a cropped sticker using same pipeline
async function stickercropFromBuffer(inputBuffer, isAnimated) {
    const tmpDir = path.join(process.cwd(), 'tmp');
    if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
    }

    const tempInput = path.join(tmpDir, `cropbuf_${Date.now()}`);
    const tempOutput = path.join(tmpDir, `cropbuf_out_${Date.now()}.webp`);

    try {
        fs.writeFileSync(tempInput, inputBuffer);

        const fileSizeKB = inputBuffer.length / 1024;
        const isLargeFile = fileSizeKB > 5000;

        await runCropFfmpeg(tempInput, tempOutput, Boolean(isAnimated), isLargeFile);

        const webpBuffer = fs.readFileSync(tempOutput);
        const img = new webp.Image();
        await img.load(webpBuffer);
        img.exif = buildCropExif(['✂️', '🌹']);

        return await img.save(null);
    } finally {
        safeUnlink(tempInput);
        safeUnlink(tempOutput);
    }
}

module.exports.stickercropFromBuffer = stickercropFromBuffer;
