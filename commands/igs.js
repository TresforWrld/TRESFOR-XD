/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/igs.js
 * Description : Downloads Instagram images/videos and converts them into
 *               WebP stickers (normal & cropped) with EXIF metadata and
 *               TRESFOR-XD banner messages.
 * ============================================================================ */

const { igdl } = require('ruhend-scraper');
const axios = require('axios');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const webp = require('node-webpmux');
const crypto = require('crypto');
const settings = require('../settings');
const { stickercropFromBuffer } = require('./stickercrop');

const MAX_STICKER_BYTES = 900 * 1024;
const TMP_DIR = path.join(process.cwd(), 'tmp');

function formatIgsBanner(lines, headerTag = '🖼️ 𝐈𝐆 𝐒𝐓𝐈𝐂𝐊𝐄𝐑') {
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function ensureTmpDir() {
    if (!fs.existsSync(TMP_DIR)) {
        fs.mkdirSync(TMP_DIR, { recursive: true });
    }
}

function cleanupFileSafe(filePath, delayMs = 0) {
    if (!filePath) return;
    const removeNow = () => {
        try {
            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } catch {}
    };
    if (delayMs > 0) {
        const timer = setTimeout(removeNow, delayMs);
        if (typeof timer.unref === 'function') timer.unref();
    } else {
        removeNow();
    }
}

function runExec(cmd) {
    return new Promise((resolve, reject) => {
        exec(cmd, (error, _stdout, stderr) => {
            if (error) {
                error.stderr = stderr;
                return reject(error);
            }
            resolve();
        });
    });
}

async function attachStickerExif(webpBuffer) {
    const img = new webp.Image();
    await img.load(webpBuffer);

    const packName = settings.packname || settings.botName || 'TRESFOR-XD';
    const json = {
        'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
        'sticker-pack-name': packName,
        'emojis': ['📸']
    };

    const exifAttr = Buffer.from([
        0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x16, 0x00, 0x00, 0x00
    ]);
    const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
    const exif = Buffer.concat([exifAttr, jsonBuffer]);
    exif.writeUIntLE(jsonBuffer.length, 14, 4);
    img.exif = exif;

    return img.save(null);
}

// --- Convert Image/Video Buffer to Sticker WebP ---
async function convertBufferToStickerWebp(inputBuffer, isAnimated, cropSquare) {
    ensureTmpDir();

    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const tempInput = path.join(TMP_DIR, `igs_${stamp}${isAnimated ? '.mp4' : '.jpg'}`);
    const tempOutput = path.join(TMP_DIR, `igs_out_${stamp}.webp`);
    let tempOutput2 = '';
    let tempOutput3 = '';

    fs.writeFileSync(tempInput, inputBuffer);

    const vfCropSquareImg = 'crop=min(iw\\,ih):min(iw\\,ih),scale=512:512';
    const vfPadSquareImg = 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000';

    try {
        let ffmpegCommand;
        if (isAnimated) {
            const isLargeVideo = inputBuffer.length > 5 * 1024 * 1024;
            if (cropSquare) {
                ffmpegCommand = isLargeVideo
                    ? `ffmpeg -y -i "${tempInput}" -t 2 -vf "crop=min(iw\\,ih):min(iw\\,ih),scale=512:512,fps=8" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality 30 -compression_level 6 -b:v 100k -max_muxing_queue_size 1024 "${tempOutput}"`
                    : `ffmpeg -y -i "${tempInput}" -t 3 -vf "crop=min(iw\\,ih):min(iw\\,ih),scale=512:512,fps=12" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality 50 -compression_level 6 -b:v 150k -max_muxing_queue_size 1024 "${tempOutput}"`;
            } else {
                ffmpegCommand = isLargeVideo
                    ? `ffmpeg -y -i "${tempInput}" -t 2 -vf "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,fps=8" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality 35 -compression_level 6 -b:v 100k -max_muxing_queue_size 1024 "${tempOutput}"`
                    : `ffmpeg -y -i "${tempInput}" -t 3 -vf "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,fps=12" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality 45 -compression_level 6 -b:v 150k -max_muxing_queue_size 1024 "${tempOutput}"`;
            }
        } else {
            const vf = `${cropSquare ? vfCropSquareImg : vfPadSquareImg},format=rgba`;
            ffmpegCommand = `ffmpeg -y -i "${tempInput}" -vf "${vf}" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality 75 -compression_level 6 "${tempOutput}"`;
        }

        await runExec(ffmpegCommand);

        let webpBuffer = fs.readFileSync(tempOutput);
        if (isAnimated && webpBuffer.length > 1000 * 1024) {
            try {
                tempOutput2 = path.join(TMP_DIR, `igs_out2_${Date.now()}_${Math.random().toString(36).slice(2)}.webp`);
                const harsherCmd = cropSquare
                    ? `ffmpeg -y -i "${tempInput}" -t 2 -vf "crop=min(iw\\,ih):min(iw\\,ih),scale=512:512,fps=8" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality 30 -compression_level 6 -b:v 100k -max_muxing_queue_size 1024 "${tempOutput2}"`
                    : `ffmpeg -y -i "${tempInput}" -t 2 -vf "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,fps=8" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality 35 -compression_level 6 -b:v 100k -max_muxing_queue_size 1024 "${tempOutput2}"`;
                await runExec(harsherCmd);
                if (fs.existsSync(tempOutput2)) {
                    webpBuffer = fs.readFileSync(tempOutput2);
                }
            } catch {}
        }

        let finalBuffer = await attachStickerExif(webpBuffer);

        if (finalBuffer.length > MAX_STICKER_BYTES) {
            try {
                tempOutput3 = path.join(TMP_DIR, `igs_out3_${Date.now()}_${Math.random().toString(36).slice(2)}.webp`);
                const vfSmall = cropSquare
                    ? `crop=min(iw\\,ih):min(iw\\,ih),scale=320:320${isAnimated ? ',fps=8' : ''}`
                    : `scale=320:320:force_original_aspect_ratio=decrease,pad=320:320:(ow-iw)/2:(oh-ih)/2:color=#00000000${isAnimated ? ',fps=8' : ''}`;
                const cmdSmall = `ffmpeg -y -i "${tempInput}" ${isAnimated ? '-t 2' : ''} -vf "${vfSmall}" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality ${isAnimated ? 28 : 65} -compression_level 6 -b:v 80k -max_muxing_queue_size 1024 "${tempOutput3}"`;
                await runExec(cmdSmall);
                if (fs.existsSync(tempOutput3)) {
                    const smallWebp = fs.readFileSync(tempOutput3);
                    finalBuffer = await attachStickerExif(smallWebp);
                }
            } catch {}
        }

        return finalBuffer;
    } finally {
        cleanupFileSafe(tempInput, 5000);
        cleanupFileSafe(tempOutput);
        cleanupFileSafe(tempOutput2);
        cleanupFileSafe(tempOutput3);
    }
}

async function fetchBufferFromUrl(url) {
    const commonHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': '*/*',
        'Accept-Encoding': 'identity'
    };

    try {
        const res = await axios.get(url, {
            responseType: 'arraybuffer',
            headers: commonHeaders,
            timeout: 30000,
            maxContentLength: Infinity,
            maxBodyLength: Infinity,
            decompress: true,
            validateStatus: (s) => s >= 200 && s < 400
        });
        return Buffer.from(res.data);
    } catch (e1) {
        try {
            const res = await axios.get(url, {
                responseType: 'stream',
                headers: commonHeaders,
                timeout: 40000,
                maxContentLength: Infinity,
                maxBodyLength: Infinity,
                validateStatus: (s) => s >= 200 && s < 400
            });
            const chunks = [];
            await new Promise((resolve, reject) => {
                res.data.on('data', (c) => chunks.push(c));
                res.data.on('end', resolve);
                res.data.on('error', reject);
            });
            return Buffer.concat(chunks);
        } catch (e2) {
            console.error('[IGS] Both download attempts failed:', e1?.message || e1, e2?.message || e2);
            throw e2;
        }
    }
}

async function forceMiniSticker(inputBuffer, isVideo, cropSquare) {
    ensureTmpDir();

    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const tempInput = path.join(TMP_DIR, `mini_${stamp}.${isVideo ? 'mp4' : 'jpg'}`);
    const tempOutput = path.join(TMP_DIR, `mini_out_${stamp}.webp`);
    fs.writeFileSync(tempInput, inputBuffer);

    try {
        const vf = cropSquare
            ? `crop=min(iw\\,ih):min(iw\\,ih),scale=256:256${isVideo ? ',fps=6' : ''}`
            : `scale=256:256:force_original_aspect_ratio=decrease,pad=256:256:(ow-iw)/2:(oh-ih)/2:color=#00000000${isVideo ? ',fps=6' : ''}`;

        const cmd = `ffmpeg -y -i "${tempInput}" ${isVideo ? '-t 2' : ''} -vf "${vf}" -c:v libwebp -preset default -loop 0 -pix_fmt yuva420p -quality 25 -compression_level 6 -b:v 60k "${tempOutput}"`;
        await runExec(cmd);

        if (!fs.existsSync(tempOutput)) return null;
        const smallWebp = fs.readFileSync(tempOutput);
        return attachStickerExif(smallWebp);
    } finally {
        cleanupFileSafe(tempInput);
        cleanupFileSafe(tempOutput);
    }
}

// --- Main Command Handler ---
async function igsCommand(sock, chatId, message, crop = false) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const text = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
        const urlMatch = text.match(/https?:\/\/\S+/);
        if (!urlMatch) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatIgsBanner([
                        '⚠️ 𝐋𝐢𝐧𝐤 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                        '𝐒𝐞𝐧𝐝 𝐚𝐧 𝐈𝐧𝐬𝐭𝐚𝐠𝐫𝐚𝐦 𝐩𝐨𝐬𝐭/𝐫𝐞𝐞𝐥 𝐥𝐢𝐧𝐤.',
                        '𝐔𝐬𝐚𝐠𝐞 : *.𝐢𝐠𝐬 <𝐮𝐫𝐥>* 𝐨𝐫 *.𝐢𝐠𝐬𝐜 <𝐮𝐫𝐥>*'
                    ], '⚠️ 𝐈𝐆𝐒 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        await sock.sendMessage(chatId, { react: { text: '🔄', key: message.key } });

        const downloadData = await igdl(urlMatch[0]).catch(() => null);
        if (!downloadData || !downloadData.data) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatIgsBanner([
                        '❌ 𝐅𝐞𝐭𝐜𝐡 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐟𝐞𝐭𝐜𝐡 𝐦𝐞𝐝𝐢𝐚 𝐟𝐫𝐨𝐦 𝐈𝐧𝐬𝐭𝐚𝐠𝐫𝐚𝐦 𝐥𝐢𝐧𝐤.'
                    ], '⚠️ 𝐈𝐆𝐒 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
            return;
        }

        const rawItems = (downloadData.data || []).filter((m) => m && m.url);
        const seenUrls = new Set();
        const items = [];
        for (const m of rawItems) {
            if (!seenUrls.has(m.url)) {
                seenUrls.add(m.url);
                items.push(m);
            }
        }

        if (items.length === 0) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatIgsBanner([
                        '❌ 𝐍𝐨 𝐌𝐞𝐝𝐢𝐚 𝐅𝐨𝐮𝐧𝐝',
                        '𝐍𝐨 𝐦𝐞𝐝𝐢𝐚 𝐟𝐨𝐮𝐧𝐝 𝐚𝐭 𝐭𝐡𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞𝐝 𝐥𝐢𝐧𝐤.'
                    ], '⚠️ 𝐈𝐆𝐒 𝐑𝐄𝐒𝐔𝐋𝐓')
                },
                { quoted: message }
            );
            return;
        }

        const maxItems = Math.min(items.length, 10);
        const seenHashes = new Set();
        let sentCount = 0;

        for (let i = 0; i < maxItems; i++) {
            try {
                const media = items[i];
                const mediaUrl = media.url;
                const isVideo = media?.type === 'video' || /\.(mp4|mov|avi|mkv|webm)(?:[?#].*)?$/i.test(mediaUrl);

                const buffer = await fetchBufferFromUrl(mediaUrl);
                if (!Buffer.isBuffer(buffer) || buffer.length === 0) continue;

                const hash = crypto.createHash('sha1').update(buffer).digest('hex');
                if (seenHashes.has(hash)) continue;
                seenHashes.add(hash);

                let stickerBuffer = crop
                    ? await stickercropFromBuffer(buffer, isVideo)
                    : await convertBufferToStickerWebp(buffer, isVideo, false);

                if (stickerBuffer.length > MAX_STICKER_BYTES) {
                    try {
                        const fallback = await forceMiniSticker(buffer, isVideo, crop);
                        if (fallback && fallback.length <= MAX_STICKER_BYTES) {
                            stickerBuffer = fallback;
                        }
                    } catch (e) {
                        console.error('[IGS] forceMiniSticker error:', e?.message || e);
                    }
                }

                await sock.sendMessage(chatId, { sticker: stickerBuffer }, { quoted: message });
                sentCount++;

                if (i < maxItems - 1) {
                    await new Promise((r) => setTimeout(r, 800));
                }
            } catch (perItemErr) {
                console.error(`[IGS] Item ${i + 1} error:`, perItemErr?.message || perItemErr);
            }
        }

        if (sentCount === 0) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatIgsBanner([
                        '❌ 𝐒𝐭𝐢𝐜𝐤𝐞𝐫 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐜𝐨𝐧𝐯𝐞𝐫𝐭 𝐦𝐞𝐝𝐢𝐚 𝐢𝐧𝐭𝐨 𝐬𝐭𝐢𝐜𝐤𝐞𝐫𝐬.'
                    ], '⚠️ 𝐈𝐆𝐒 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        }
    } catch (err) {
        console.error('[IGS] Error in igs command:', err?.message || err);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatIgsBanner([
                        '❌ 𝐈𝐆𝐒 𝐄𝐫𝐫𝐨𝐫',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐜𝐫𝐞𝐚𝐭𝐞 𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐟𝐫𝐨𝐦 𝐈𝐧𝐬𝐭𝐚𝐠𝐫𝐚𝐦 𝐥𝐢𝐧𝐤.'
                    ], '⚠️ 𝐈𝐆𝐒 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[IGS] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = { igsCommand };
