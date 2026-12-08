const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const settings = require('../settings');
const webp = require('node-webpmux');
const crypto = require('crypto');

function formatStickerBanner(lines) {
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

function runFfmpegArgs(args) {
    return new Promise((resolve, reject) => {
        execFile('ffmpeg', args, (error, stdout, stderr) => {
            if (error) {
                console.error('[STICKER] FFmpeg error:', error?.message || error);
                if (stderr) console.error('[STICKER] FFmpeg stderr:', stderr);
                reject(error);
            } else {
                resolve({ stdout, stderr });
            }
        });
    });
}

function buildStickerExif(emojis = ['🌹', '❄️']) {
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

async function attachExifToWebp(webpBuffer, emojis = ['🌹', '❄️']) {
    const img = new webp.Image();
    await img.load(webpBuffer);
    img.exif = buildStickerExif(emojis);
    return await img.save(null);
}

async function stickerCommand(sock, chatId, message) {
    const messageToQuote = message;
    let targetMessage = message;
    let tempInput = null;
    let tempOutput = null;
    let tempOutput2 = null;
    let tempOutput3 = null;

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
        targetMessage?.message?.documentMessage;

    if (!mediaMessage) {
        await sock.sendMessage(chatId, {
            text: formatStickerBanner([
                '🖼️ 𝐒𝐭𝐢𝐜𝐤𝐞𝐫 𝐌𝐚𝐤𝐞𝐫',
                '𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞/𝐯𝐢𝐝𝐞𝐨 𝐰𝐢𝐭𝐡 *.𝐬𝐭𝐢𝐜𝐤𝐞𝐫* 𝐨𝐫 *.𝐬*,',
                '𝐨𝐫 𝐬𝐞𝐧𝐝 𝐨𝐧𝐞 𝐰𝐢𝐭𝐡 *.𝐬𝐭𝐢𝐜𝐤𝐞𝐫* 𝐚𝐬 𝐭𝐡𝐞 𝐜𝐚𝐩𝐭𝐢𝐨𝐧.'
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
                text: formatStickerBanner([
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
        tempOutput = path.join(tmpDir, `sticker_${Date.now()}.webp`);

        fs.writeFileSync(tempInput, mediaBuffer);

        const isAnimated = Boolean(
            mediaMessage.mimetype?.includes('gif') ||
            mediaMessage.mimetype?.includes('video') ||
            mediaMessage.seconds > 0
        );

        const primaryArgs = isAnimated
            ? [
                '-y',
                '-i',
                tempInput,
                '-vf',
                'scale=512:512:force_original_aspect_ratio=decrease,fps=15,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000',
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
                tempOutput
            ]
            : [
                '-y',
                '-i',
                tempInput,
                '-vf',
                'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000',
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
                tempOutput
            ];

        await runFfmpegArgs(primaryArgs);

        let webpBuffer = fs.readFileSync(tempOutput);

        if (isAnimated && webpBuffer.length > 1000 * 1024) {
            try {
                tempOutput2 = path.join(tmpDir, `sticker_fallback_${Date.now()}.webp`);
                const fileSizeKB = mediaBuffer.length / 1024;
                const isLargeFile = fileSizeKB > 5000;

                const fallbackArgs = isLargeFile
                    ? [
                        '-y',
                        '-i',
                        tempInput,
                        '-t',
                        '2',
                        '-vf',
                        'scale=512:512:force_original_aspect_ratio=decrease,fps=8,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000',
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
                        tempOutput2
                    ]
                    : [
                        '-y',
                        '-i',
                        tempInput,
                        '-t',
                        '3',
                        '-vf',
                        'scale=512:512:force_original_aspect_ratio=decrease,fps=12,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000',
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
                        '45',
                        '-compression_level',
                        '6',
                        '-b:v',
                        '150k',
                        '-max_muxing_queue_size',
                        '1024',
                        tempOutput2
                    ];

                await runFfmpegArgs(fallbackArgs);
                if (fs.existsSync(tempOutput2)) {
                    webpBuffer = fs.readFileSync(tempOutput2);
                }
            } catch (_) {}
        }

        let finalBuffer = await attachExifToWebp(webpBuffer, ['🌹', '❄️']);

        if (isAnimated && finalBuffer.length > 900 * 1024) {
            try {
                tempOutput3 = path.join(tmpDir, `sticker_small_${Date.now()}.webp`);
                const smallArgs = [
                    '-y',
                    '-i',
                    tempInput,
                    '-t',
                    '2',
                    '-vf',
                    'scale=320:320:force_original_aspect_ratio=decrease,fps=8,pad=320:320:(ow-iw)/2:(oh-ih)/2:color=#00000000',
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
                    '80k',
                    '-max_muxing_queue_size',
                    '1024',
                    tempOutput3
                ];

                await runFfmpegArgs(smallArgs);
                if (fs.existsSync(tempOutput3)) {
                    const smallWebp = fs.readFileSync(tempOutput3);
                    finalBuffer = await attachExifToWebp(smallWebp, ['🌹', '❄️']);
                }
            } catch (_) {}
        }

        await sock.sendMessage(chatId, {
            sticker: finalBuffer
        }, { quoted: messageToQuote });
    } catch (error) {
        console.error('[STICKER] Error in sticker command:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatStickerBanner([
                '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐜𝐫𝐞𝐚𝐭𝐞 𝐬𝐭𝐢𝐜𝐤𝐞𝐫!',
                '𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
            ])
        }, { quoted: messageToQuote });
    } finally {
        safeUnlink(tempInput);
        safeUnlink(tempOutput);
        safeUnlink(tempOutput2);
        safeUnlink(tempOutput3);
    }
}

module.exports = stickerCommand;
