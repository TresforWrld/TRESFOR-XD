const fetch = require('node-fetch');
const delay = (time) => new Promise((res) => setTimeout(res, time));
const fs = require('fs');
const path = require('path');
const webp = require('node-webpmux');
const crypto = require('crypto');
const { execFile } = require('child_process');
const settings = require('../settings');

function formatTgBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function extractPackName(rawUrl = '') {
    const match = String(rawUrl).trim().match(/https?:\/\/t\.me\/addstickers\/([^/?#]+)/i);
    return match ? decodeURIComponent(match[1]) : '';
}

function runFfmpegWebp(inputPath, outputPath, isAnimated) {
    const vfFilter = isAnimated
        ? 'scale=512:512:force_original_aspect_ratio=decrease,fps=15,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000'
        : 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000';

    const args = [
        '-y',
        '-i',
        inputPath,
        '-vf',
        vfFilter,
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
        execFile('ffmpeg', args, (error) => {
            if (error) reject(error);
            else resolve();
        });
    });
}

function buildStickerExif(packname, publisher, emoji) {
    const metadata = {
        'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
        'sticker-pack-name': packname,
        'sticker-pack-publisher': publisher,
        'emojis': [emoji || '🌹']
    };

    const exifAttr = Buffer.from([
        0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x16, 0x00, 0x00, 0x00
    ]);
    const jsonBuffer = Buffer.from(JSON.stringify(metadata), 'utf8');
    const exif = Buffer.concat([exifAttr, jsonBuffer]);
    exif.writeUIntLE(jsonBuffer.length, 14, 4);
    return exif;
}

function safeUnlink(filePath) {
    if (!filePath) return;
    try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (_) {}
}

async function stickerTelegramCommand(sock, chatId, msg) {
    try {
        const text =
            msg?.message?.conversation?.trim() ||
            msg?.message?.extendedTextMessage?.text?.trim() ||
            '';

        const args = text.split(/\s+/).slice(1);
        const urlArg = args[0] || '';

        if (!urlArg) {
            await sock.sendMessage(chatId, {
                text: formatTgBanner([
                    '⚠️ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐞𝐧𝐭𝐞𝐫 𝐭𝐡𝐞 𝐓𝐞𝐥𝐞𝐠𝐫𝐚𝐦 𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐔𝐑𝐋!',
                    '𝐄𝐱𝐚𝐦𝐩𝐥𝐞: .𝐭𝐠 𝐡𝐭𝐭𝐩𝐬://𝐭.𝐦𝐞/𝐚𝐝𝐝𝐬𝐭𝐢𝐜𝐤𝐞𝐫𝐬/𝐏𝐨𝐫𝐜𝐢𝐞𝐧𝐭𝐨𝐫𝐞𝐚𝐥'
                ])
            }, { quoted: msg });
            return;
        }

        const packName = extractPackName(urlArg);
        if (!packName) {
            await sock.sendMessage(chatId, {
                text: formatTgBanner([
                    '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐔𝐑𝐋!',
                    '𝐌𝐚𝐤𝐞 𝐬𝐮𝐫𝐞 𝐢𝐭 𝐢𝐬 𝐚 𝐓𝐞𝐥𝐞𝐠𝐫𝐚𝐦 𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐔𝐑𝐋.'
                ])
            }, { quoted: msg });
            return;
        }

        const botToken = '7801479976:AAGuPL0a7kXXBYz6XUSR_ll2SR5V_W6oHl4';

        const response = await fetch(
            `https://api.telegram.org/bot${botToken}/getStickerSet?name=${encodeURIComponent(packName)}`,
            {
                method: 'GET',
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'Mozilla/5.0'
                }
            }
        );

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const stickerSet = await response.json();
        const stickers = stickerSet?.result?.stickers;

        if (!stickerSet?.ok || !Array.isArray(stickers) || stickers.length === 0) {
            throw new Error('Invalid sticker pack or empty sticker list');
        }

        await sock.sendMessage(chatId, {
            text: formatTgBanner([
                `📦 𝐅𝐨𝐮𝐧𝐝 : ${stickers.length} 𝐬𝐭𝐢𝐜𝐤𝐞𝐫𝐬`,
                `🏷️ 𝐏𝐚𝐜𝐤  : ${packName}`,
                '⏳ 𝐒𝐭𝐚𝐫𝐭𝐢𝐧𝐠 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝...'
            ])
        }, { quoted: msg });

        const tmpDir = path.join(process.cwd(), 'tmp');
        if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
        }

        const packLabel = settings?.packname || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const publisherLabel = '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

        let successCount = 0;

        for (let i = 0; i < stickers.length; i++) {
            const sticker = stickers[i];
            const tempInput = path.join(tmpDir, `tg_in_${Date.now()}_${i}`);
            const tempOutput = path.join(tmpDir, `tg_out_${Date.now()}_${i}.webp`);

            try {
                const fileId = sticker?.file_id;
                if (!fileId) continue;

                const fileInfo = await fetch(
                    `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`
                );
                if (!fileInfo.ok) continue;

                const fileData = await fileInfo.json();
                const filePath = fileData?.result?.file_path;
                if (!fileData?.ok || !filePath) continue;

                const fileUrl = `https://api.telegram.org/file/bot${botToken}/${filePath}`;
                const imageResponse = await fetch(fileUrl);
                if (!imageResponse.ok) continue;

                const imageBuffer = await imageResponse.buffer();
                if (!imageBuffer || imageBuffer.length === 0) continue;

                fs.writeFileSync(tempInput, imageBuffer);

                const isAnimated = Boolean(sticker.is_animated || sticker.is_video);
                await runFfmpegWebp(tempInput, tempOutput, isAnimated);

                const webpBuffer = fs.readFileSync(tempOutput);
                const img = new webp.Image();
                await img.load(webpBuffer);
                img.exif = buildStickerExif(packLabel, publisherLabel, sticker.emoji);

                const finalBuffer = await img.save(null);

                await sock.sendMessage(chatId, {
                    sticker: finalBuffer
                });

                successCount++;
                await delay(1000);
            } catch (err) {
                console.error(`[TG STICKER] Error processing sticker ${i}:`, err?.message || err);
            } finally {
                safeUnlink(tempInput);
                safeUnlink(tempOutput);
            }
        }

        await sock.sendMessage(chatId, {
            text: formatTgBanner([
                '✅ 𝐓𝐞𝐥𝐞𝐠𝐫𝐚𝐦 𝐒𝐭𝐢𝐜𝐤𝐞𝐫𝐬 𝐂𝐨𝐦𝐩𝐥𝐞𝐭𝐞',
                `𝐒𝐮𝐜𝐜𝐞𝐬𝐬 : ${successCount}/${stickers.length}`,
                `𝐁𝐲      : ${publisherLabel}`
            ])
        }, { quoted: msg });
    } catch (error) {
        console.error('[TG STICKER] Error in stickertelegram command:', error);
        await sock.sendMessage(chatId, {
            text: formatTgBanner([
                '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐩𝐫𝐨𝐜𝐞𝐬𝐬 𝐓𝐞𝐥𝐞𝐠𝐫𝐚𝐦 𝐬𝐭𝐢𝐜𝐤𝐞𝐫𝐬!',
                '𝟏. 𝐓𝐡𝐞 𝐔𝐑𝐋 𝐢𝐬 𝐜𝐨𝐫𝐫𝐞𝐜𝐭',
                '𝟐. 𝐓𝐡𝐞 𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐩𝐚𝐜𝐤 𝐞𝐱𝐢𝐬𝐭𝐬',
                '𝟑. 𝐓𝐡𝐞 𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐩𝐚𝐜𝐤 𝐢𝐬 𝐩𝐮𝐛𝐥𝐢𝐜'
            ])
        }, { quoted: msg });
    }
}

module.exports = stickerTelegramCommand;
