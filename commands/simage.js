/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/simage.js
 * Description : Converts static stickers to PNG images and animated stickers
 *               to short MP4 videos with automatic temp file cleanup.
 * ============================================================================ */

const sharp = require('sharp');
const fs = require('fs');
const fsPromises = require('fs/promises');
const fse = require('fs-extra');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const settings = require('../settings');

const execFileAsync = promisify(execFile);

const tempDir = path.join(process.cwd(), 'temp');
if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
}

function formatSimageBanner(lines, headerTag = '🎨 𝐒𝐓𝐈𝐂𝐊𝐄𝐑 𝐂𝐎𝐍𝐕𝐄𝐑𝐓𝐄𝐑') {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

const scheduleFileDeletion = (filePath, delayMs = 10000) => {
    if (!filePath) return;
    setTimeout(async () => {
        try {
            if (await fse.pathExists(filePath)) {
                await fse.remove(filePath);
                console.log(`[SIMAGE] Temp file deleted: ${filePath}`);
            }
        } catch (error) {
            console.error(`[SIMAGE] Failed to delete file (${filePath}):`, error?.message || error);
        }
    }, delayMs); // 10 seconds
};

async function isAnimatedSticker(stickerMessage, stickerBuffer, stickerFilePath) {
    if (stickerMessage?.isAnimated) {
        return true;
    }

    try {
        const meta = await sharp(stickerBuffer, { animated: true }).metadata();
        if (typeof meta?.pages === 'number' && meta.pages > 1) {
            return true;
        }
    } catch {
        // Fallback to RIFF/WEBP chunk check
    }

    try {
        const raw = stickerBuffer || (await fsPromises.readFile(stickerFilePath));
        return raw.includes(Buffer.from('ANIM')) || raw.includes(Buffer.from('ANMF'));
    } catch {
        return false;
    }
}

async function convertAnimatedStickerToMp4(inputWebpPath, outputMp4Path) {
    // Convert animated WebP into a WhatsApp-compatible short MP4 video
    await execFileAsync('ffmpeg', [
        '-y',
        '-i', inputWebpPath,
        '-movflags', '+faststart',
        '-pix_fmt', 'yuv420p',
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', '26',
        '-an',
        outputMp4Path
    ], { timeout: 60000 });

    const exists = await fse.pathExists(outputMp4Path);
    if (!exists) {
        throw new Error('FFmpeg did not generate output MP4 file');
    }

    const stats = await fsPromises.stat(outputMp4Path);
    if (!stats || stats.size < 512) {
        throw new Error('Generated MP4 file is empty or too small');
    }
}

const convertStickerToImage = async (sock, quotedMessage, chatId) => {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const createdFiles = [];

    try {
        if (!sock || !chatId) return;

        const stickerMessage = quotedMessage?.stickerMessage;
        if (!stickerMessage) {
            await sock.sendMessage(chatId, {
                text: formatSimageBanner([
                    '⚠️ 𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐰𝐢𝐭𝐡 *.𝐬𝐢𝐦𝐚𝐠𝐞*.',
                    '𝐒𝐮𝐩𝐩𝐨𝐫𝐭𝐬 𝐬𝐭𝐚𝐭𝐢𝐜 (𝐏𝐍𝐆) & 𝐚𝐧𝐢𝐦𝐚𝐭𝐞𝐝 (𝐌𝐏𝟒) 𝐬𝐭𝐢𝐜𝐤𝐞𝐫𝐬.'
                ])
            });
            return;
        }

        const stamp = Date.now();
        const stickerFilePath = path.join(tempDir, `sticker_${stamp}.webp`);
        createdFiles.push(stickerFilePath);

        const stream = await downloadContentFromMessage(stickerMessage, 'sticker');
        const chunks = [];
        for await (const chunk of stream) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const buffer = Buffer.concat(chunks);

        if (!buffer.length) {
            throw new Error('Downloaded sticker buffer is empty');
        }

        await fsPromises.writeFile(stickerFilePath, buffer);

        const animated = await isAnimatedSticker(stickerMessage, buffer, stickerFilePath);

        if (animated) {
            const outputVideoPath = path.join(tempDir, `converted_video_${stamp}.mp4`);
            createdFiles.push(outputVideoPath);

            try {
                await convertAnimatedStickerToMp4(stickerFilePath, outputVideoPath);
                const videoBuffer = await fsPromises.readFile(outputVideoPath);

                await sock.sendMessage(chatId, {
                    video: videoBuffer,
                    mimetype: 'video/mp4',
                    fileName: `sticker_${stamp}.mp4`,
                    caption: formatSimageBanner([
                        '🎬 𝐀𝐧𝐢𝐦𝐚𝐭𝐞𝐝 𝐒𝐭𝐢𝐜𝐤𝐞𝐫 → 𝐌𝐏𝟒',
                        `𝐂𝐨𝐧𝐯𝐞𝐫𝐭𝐞𝐝 𝐛𝐲 : ${botName}`
                    ], '🎬 𝐕𝐈𝐃𝐄𝐎 𝐎𝐔𝐓𝐏𝐔𝐓')
                });

                createdFiles.forEach((f) => scheduleFileDeletion(f, 10000));
                return;
            } catch (videoErr) {
                console.warn('[SIMAGE] Animated MP4 conversion failed, falling back to PNG:', videoErr?.message || videoErr);
            }
        }

        const outputImagePath = path.join(tempDir, `converted_image_${stamp}.png`);
        createdFiles.push(outputImagePath);

        await sharp(buffer, { animated: false })
            .png()
            .toFile(outputImagePath);

        const imageBuffer = await fsPromises.readFile(outputImagePath);

        await sock.sendMessage(chatId, {
            image: imageBuffer,
            caption: formatSimageBanner([
                '🖼️ 𝐒𝐭𝐢𝐜𝐤𝐞𝐫 → 𝐏𝐍𝐆 𝐈𝐦𝐚𝐠𝐞',
                `𝐂𝐨𝐧𝐯𝐞𝐫𝐭𝐞𝐝 𝐛𝐲 : ${botName}`
            ], '🖼️ 𝐈𝐌𝐀𝐆𝐄 𝐎𝐔𝐓𝐏𝐔𝐓')
        });

        createdFiles.forEach((f) => scheduleFileDeletion(f, 10000));
    } catch (error) {
        console.error('[SIMAGE] Error converting sticker:', error?.message || error);
        createdFiles.forEach((f) => scheduleFileDeletion(f, 2000));

        try {
            await sock.sendMessage(chatId, {
                text: formatSimageBanner([
                    '❌ 𝐂𝐨𝐧𝐯𝐞𝐫𝐬𝐢𝐨𝐧 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐀𝐧 𝐞𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝 𝐰𝐡𝐢𝐥𝐞 𝐜𝐨𝐧𝐯𝐞𝐫𝐭𝐢𝐧𝐠 𝐭𝐡𝐞 𝐬𝐭𝐢𝐜𝐤𝐞𝐫.'
                ], '⚠️ 𝐂𝐎𝐍𝐕𝐄𝐑𝐓𝐄𝐑 𝐄𝐑𝐑𝐎𝐑')
            });
        } catch (sendErr) {
            console.error('[SIMAGE] Error reply failed:', sendErr?.message || sendErr);
        }
    }
};

module.exports = convertStickerToImage;
