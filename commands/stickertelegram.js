const fetch = require('node-fetch');
const delay = (time) => new Promise((res) => setTimeout(res, time));
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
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
    const match = String(rawUrl).trim().match(/(?:https?:\/\/)?t\.me\/addstickers\/([^/?#\s]+)/i);
    return match ? decodeURIComponent(match[1]) : '';
}

async function fetchStickerUrlsFromWebPage(packName) {
    const pageUrl = `https://t.me/addstickers/${encodeURIComponent(packName)}`;
    const res = await fetch(pageUrl, {
        method: 'GET',
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        }
    });

    if (!res.ok) {
        throw new Error(`Web preview HTTP ${res.status}`);
    }

    const html = await res.text();
    const urls = new Set();

    // Match sticker media/preview URLs inside the Telegram addstickers web page
    const regexList = [
        /https?:\/\/cdn\d*\.telesco\.pe\/file\/[^\s"'<>]+/gi,
        /https?:\/\/[^\s"'<>]*t\.me\/file\/[^\s"'<>]+/gi,
        /data-src="(https?:\/\/[^"]+)"/gi,
        /src="(https?:\/\/[^"]*(?:sticker|file)[^"]*)"/gi
    ];

    for (const rx of regexList) {
        let m;
        while ((m = rx.exec(html)) !== null) {
            const candidate = (m[1] || m[0] || '').replace(/&amp;/g, '&').trim();
            if (candidate && !candidate.includes('/logo') && !candidate.includes('/avatar')) {
                urls.add(candidate);
            }
        }
    }

    const list = [...urls];
    if (list.length === 0) {
        throw new Error('Sticker pack not found or no public stickers on page');
    }

    return list.map((url, idx) => ({
        directUrl: url,
        emoji: '🌹',
        isAnimated: false,
        index: idx
    }));
}

async function fetchStickerItems(packName, botToken) {
    const candidates = [packName];
    if (packName !== packName.toLowerCase()) {
        candidates.push(packName.toLowerCase());
    }

    let apiError = null;

    if (botToken) {
        for (const name of candidates) {
            try {
                const response = await fetch(
                    `https://api.telegram.org/bot${botToken}/getStickerSet?name=${encodeURIComponent(name)}`,
                    {
                        method: 'GET',
                        headers: {
                            'Accept': 'application/json',
                            'User-Agent': 'Mozilla/5.0'
                        }
                    }
                );

                if (response.ok) {
                    const data = await response.json();
                    const stickers = data?.result?.stickers;
                    if (data?.ok && Array.isArray(stickers) && stickers.length > 0) {
                        return {
                            resolvedName: name,
                            items: stickers.map((s) => ({
                                fileId: s.file_id,
                                emoji: s.emoji || '🌹',
                                isAnimated: Boolean(s.is_animated || s.is_video)
                            }))
                        };
                    }
                    apiError = new Error(data?.description || 'Empty sticker set');
                } else {
                    apiError = new Error(`Bot API HTTP ${response.status}`);
                }
            } catch (err) {
                apiError = err;
            }
        }
    }

    // Fallback to public t.me/addstickers/<name> HTML scrape when Bot API fails
    for (const name of candidates) {
        try {
            const webItems = await fetchStickerUrlsFromWebPage(name);
            return { resolvedName: name, items: webItems };
        } catch (webErr) {
            apiError = webErr;
        }
    }

    throw apiError || new Error('Could not load Telegram sticker pack');
}

function prepareInputForFfmpeg(rawBuffer, tempInputPath) {
    if (Buffer.isBuffer(rawBuffer) && rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b) {
        try {
            const decompressed = zlib.gunzipSync(rawBuffer);
            const jsonPath = `${tempInputPath}.json`;
            fs.writeFileSync(jsonPath, decompressed);
            return jsonPath;
        } catch (_) {}
    }

    fs.writeFileSync(tempInputPath, rawBuffer);
    return tempInputPath;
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
                    '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐓𝐞𝐥𝐞𝐠𝐫𝐚𝐦 𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐔𝐑𝐋.'
                ])
            }, { quoted: msg });
            return;
        }

        const botToken = process.env.TELEGRAM_BOT_TOKEN || '7801479976:AAGuPL0a7kXXBYz6XUSR_ll2SR5V_W6oHl4';
        const { resolvedName, items } = await fetchStickerItems(packName, botToken);

        await sock.sendMessage(chatId, {
            text: formatTgBanner([
                `📦 𝐅𝐨𝐮𝐧𝐝 : ${items.length} 𝐬𝐭𝐢𝐜𝐤𝐞𝐫𝐬`,
                `🏷️ 𝐏𝐚𝐜𝐤  : ${resolvedName}`,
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

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const baseInput = path.join(tmpDir, `tg_in_${Date.now()}_${i}`);
            let actualInput = baseInput;
            const tempOutput = path.join(tmpDir, `tg_out_${Date.now()}_${i}.webp`);

            try {
                let fileUrl = item.directUrl || '';

                if (!fileUrl && item.fileId) {
                    const fileInfo = await fetch(
                        `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(item.fileId)}`
                    );
                    if (!fileInfo.ok) continue;

                    const fileData = await fileInfo.json();
                    const filePath = fileData?.result?.file_path;
                    if (!fileData?.ok || !filePath) continue;

                    fileUrl = `https://api.telegram.org/file/bot${botToken}/${filePath}`;
                }

                if (!fileUrl) continue;

                const imageResponse = await fetch(fileUrl);
                if (!imageResponse.ok) continue;

                const imageBuffer = await imageResponse.buffer();
                if (!imageBuffer || imageBuffer.length === 0) continue;

                actualInput = prepareInputForFfmpeg(imageBuffer, baseInput);
                await runFfmpegWebp(actualInput, tempOutput, Boolean(item.isAnimated));

                const webpBuffer = fs.readFileSync(tempOutput);
                const img = new webp.Image();
                await img.load(webpBuffer);
                img.exif = buildStickerExif(packLabel, publisherLabel, item.emoji);

                const finalBuffer = await img.save(null);

                await sock.sendMessage(chatId, {
                    sticker: finalBuffer
                });

                successCount++;
                await delay(1000);
            } catch (err) {
                console.error(`[TG STICKER] Error processing sticker ${i}:`, err?.message || err);
            } finally {
                safeUnlink(baseInput);
                safeUnlink(actualInput);
                safeUnlink(tempOutput);
            }
        }

        await sock.sendMessage(chatId, {
            text: formatTgBanner([
                '✅ 𝐓𝐞𝐥𝐞𝐠𝐫𝐚𝐦 𝐒𝐭𝐢𝐜𝐤𝐞𝐫𝐬 𝐂𝐨𝐦𝐩𝐥𝐞𝐭𝐞',
                `𝐒𝐮𝐜𝐜𝐞𝐬𝐬 : ${successCount}/${items.length}`,
                `𝐁𝐲      : ${publisherLabel}`
            ])
        }, { quoted: msg });
    } catch (error) {
        console.error('[TG STICKER] Error in stickertelegram command:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatTgBanner([
                '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐩𝐫𝐨𝐜𝐞𝐬𝐬 𝐓𝐞𝐥𝐞𝐠𝐫𝐚𝐦 𝐬𝐭𝐢𝐜𝐤𝐞𝐫𝐬!',
                `𝐑𝐞𝐚𝐬𝐨𝐧 : ${error?.message || '𝐔𝐧𝐤𝐧𝐨𝐰𝐧 𝐞𝐫𝐫𝐨𝐫'}`
            ])
        }, { quoted: msg });
    }
}

module.exports = stickerTelegramCommand;
