/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/emojimix.js
 * Description : Mixes two emojis into a WhatsApp sticker (WebP via ffmpeg or
 *               PNG fallback) with multi-source Emoji Kitchen lookup and
 *               TRESFOR-XD banner formatting.
 * ============================================================================ */

const fetch = require('node-fetch');
const fs = require('fs');
const { execFile } = require('child_process');
const path = require('path');
const settings = require('../settings');

const TENOR_API_KEY = settings?.tenorApiKey || 'AIzaSyAyimkuYQYF_FXVALexPuGQctUWRURdCYQ';
const REQUEST_TIMEOUT_MS = 15000;
const FFMPEG_TIMEOUT_MS = 30000;

function formatEmojimixBanner(lines, headerTag = '🎴 𝐄𝐌𝐎𝐉𝐈 𝐌𝐈𝐗') {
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

function cleanupFile(filePath) {
    if (!filePath) return;
    try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (_) {}
}

function emojiToCodepoints(emoji) {
    const clean = String(emoji || '').replace(/\uFE0F/g, '').trim();
    const cps = [];
    for (const ch of clean) {
        const cp = ch.codePointAt(0);
        if (cp && cp !== 0x200d) {
            cps.push(cp.toString(16).toLowerCase());
        }
    }
    return cps.join('-');
}

async function fetchJsonWithTimeout(url) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

    try {
        const response = await fetch(url, {
            signal: controller ? controller.signal : undefined,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });
        if (!response.ok) {
            return null;
        }
        return await response.json();
    } catch (_) {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function fetchBufferWithTimeout(url) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

    try {
        const response = await fetch(url, {
            signal: controller ? controller.signal : undefined,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': 'image/*,*/*;q=0.8'
            }
        });
        if (!response.ok) {
            return null;
        }
        const buf = await response.buffer();
        return Buffer.isBuffer(buf) && buf.length > 0 ? buf : null;
    } catch (_) {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

function extractTenorImageUrl(resultItem) {
    const formats = resultItem?.media_formats || {};
    const candidates = [
        formats.png_transparent?.url,
        formats.webp_transparent?.url,
        formats.tinypng?.url,
        formats.nanopng?.url,
        formats.gif?.url,
        formats.tinygif?.url,
        formats.nanogif?.url
    ];

    for (const candidate of candidates) {
        if (typeof candidate === 'string' && /^https?:\/\//i.test(candidate.trim())) {
            return candidate.trim();
        }
    }

    return '';
}

// --- Query Tenor Emoji Kitchen ---
async function queryTenorPair(emoji1, emoji2) {
    const query = `${encodeURIComponent(emoji1)}_${encodeURIComponent(emoji2)}`;
    const url =
        `https://tenor.googleapis.com/v2/featured` +
        `?key=${encodeURIComponent(TENOR_API_KEY)}` +
        `&contentfilter=high` +
        `&media_filter=png_transparent` +
        `&component=proactive` +
        `&collection=emoji_kitchen_v5` +
        `&q=${query}`;

    const data = await fetchJsonWithTimeout(url);
    const results = Array.isArray(data?.results) ? data.results : [];
    for (const item of results) {
        const imgUrl = extractTenorImageUrl(item);
        if (imgUrl) return imgUrl;
    }
    return '';
}

// --- Fallback Direct Emoji Kitchen PNG Lookup ---
async function queryDirectEmojiKitchenBuffer(emoji1, emoji2) {
    const cp1 = emojiToCodepoints(emoji1);
    const cp2 = emojiToCodepoints(emoji2);
    if (!cp1 || !cp2) return null;

    const comboPairs = [
        [`u${cp1}`, `u${cp2}`],
        ...(cp1 !== cp2 ? [[`u${cp2}`, `u${cp1}`]] : [])
    ];

    const years = ['20230301', '20221101', '20220815', '20220506', '20210831', '20201001'];

    for (const [a, b] of comboPairs) {
        for (const dateVer of years) {
            const directUrl =
                `https://www.gstatic.com/android/keyboard/emojikitchen/${dateVer}/${a}/${a}_${b}.png`;
            const buf = await fetchBufferWithTimeout(directUrl);
            if (buf) return buf;
        }
    }

    return null;
}

// --- Resolve Mixed Emoji Image Buffer ---
async function resolveMixedEmojiBuffer(emoji1, emoji2) {
    const pairs = [
        [emoji1, emoji2],
        ...(emoji1 !== emoji2 ? [[emoji2, emoji1]] : [])
    ];

    for (const [first, second] of pairs) {
        const tenorUrl = await queryTenorPair(first, second);
        if (tenorUrl) {
            const buf = await fetchBufferWithTimeout(tenorUrl);
            if (buf) return buf;
        }
    }

    return queryDirectEmojiKitchenBuffer(emoji1, emoji2);
}

function convertToStickerWebp(inputPath, outputPath) {
    const vfFilter =
        'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000';

    return new Promise((resolve, reject) => {
        execFile(
            'ffmpeg',
            ['-y', '-i', inputPath, '-vf', vfFilter, outputPath],
            { timeout: FFMPEG_TIMEOUT_MS },
            (error) => {
                if (error) return reject(error);
                if (!fs.existsSync(outputPath)) {
                    return reject(new Error('FFmpeg did not produce output file'));
                }
                resolve();
            }
        );
    });
}

// --- Main Command Handler ---
async function emojimixCommand(sock, chatId, msg) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    let tempFile = null;
    let outputFile = null;

    try {
        if (!sock || !chatId || !msg?.key) return;

        const text =
            msg.message?.conversation?.trim() ||
            msg.message?.extendedTextMessage?.text?.trim() ||
            msg.message?.imageMessage?.caption?.trim() ||
            '';

        const afterCommand = text.replace(/^[.!#/\\]?(?:emojimix|mix)\b\s*/i, '').trim();

        if (!afterCommand) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatEmojimixBanner([
                        '🎴 𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐞𝐦𝐨𝐣𝐢𝐦𝐢𝐱 😎+🥰*',
                        `𝐁𝐲 : ${botName}`
                    ], '⚠️ 𝐄𝐌𝐎𝐉𝐈 𝐌𝐈𝐗 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: msg }
            );
            return;
        }

        if (!afterCommand.includes('+')) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatEmojimixBanner([
                        '✳️ 𝐒𝐞𝐩𝐚𝐫𝐚𝐭𝐞 𝐭𝐡𝐞 𝐞𝐦𝐨𝐣𝐢 𝐰𝐢𝐭𝐡 𝐚 *+* 𝐬𝐢𝐠𝐧',
                        '📌 𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐞𝐦𝐨𝐣𝐢𝐦𝐢𝐱 😎+🥰*'
                    ], '⚠️ 𝐄𝐌𝐎𝐉𝐈 𝐌𝐈𝐗 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: msg }
            );
            return;
        }

        const parts = afterCommand.split('+').map((e) => e.trim()).filter(Boolean);
        const emoji1 = parts[0] || '';
        const emoji2 = parts[1] || '';

        if (!emoji1 || !emoji2) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatEmojimixBanner([
                        '⚠️ 𝐏𝐫𝐨𝐯𝐢𝐝𝐞 𝐓𝐰𝐨 𝐄𝐦𝐨𝐣𝐢𝐬',
                        '📌 𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐞𝐦𝐨𝐣𝐢𝐦𝐢𝐱 😎+🥰*'
                    ], '⚠️ 𝐄𝐌𝐎𝐉𝐈 𝐌𝐈𝐗 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: msg }
            );
            return;
        }

        const imageBuffer = await resolveMixedEmojiBuffer(emoji1, emoji2);
        if (!imageBuffer) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatEmojimixBanner([
                        '❌ 𝐓𝐡𝐞𝐬𝐞 𝐞𝐦𝐨𝐣𝐢𝐬 𝐜𝐚𝐧𝐧𝐨𝐭 𝐛𝐞 𝐦𝐢𝐱𝐞𝐝!',
                        '𝐓𝐫𝐲 𝐝𝐢𝐟𝐟𝐞𝐫𝐞𝐧𝐭 𝐨𝐧𝐞𝐬.'
                    ], '⚠️ 𝐄𝐌𝐎𝐉𝐈 𝐌𝐈𝐗 𝐑𝐄𝐒𝐔𝐋𝐓')
                },
                { quoted: msg }
            );
            return;
        }

        const tmpDir = path.join(process.cwd(), 'tmp');
        if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
        }

        const stamp = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
        tempFile = path.join(tmpDir, `temp_${stamp}.png`);
        outputFile = path.join(tmpDir, `sticker_${stamp}.webp`);
        fs.writeFileSync(tempFile, imageBuffer);

        try {
            await convertToStickerWebp(tempFile, outputFile);
            const stickerBuffer = fs.readFileSync(outputFile);
            await sock.sendMessage(
                chatId,
                { sticker: stickerBuffer },
                { quoted: msg }
            );
        } catch (ffmpegErr) {
            console.warn('[EMOJIMIX] WebP conversion fallback to image:', ffmpegErr?.message || ffmpegErr);
            await sock.sendMessage(
                chatId,
                {
                    image: imageBuffer,
                    caption: formatEmojimixBanner([
                        `𝐌𝐢𝐱 : ${emoji1} + ${emoji2}`,
                        `𝐁𝐲  : ${botName}`
                    ], '🎴 𝐄𝐌𝐎𝐉𝐈 𝐌𝐈𝐗')
                },
                { quoted: msg }
            );
        }
    } catch (error) {
        console.error('[EMOJIMIX] Error in emojimix command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatEmojimixBanner([
                        "❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐦𝐢𝐱 𝐞𝐦𝐨𝐣𝐢𝐬!",
                        "𝐌𝐚𝐤𝐞 𝐬𝐮𝐫𝐞 𝐲𝐨𝐮'𝐫𝐞 𝐮𝐬𝐢𝐧𝐠 𝐯𝐚𝐥𝐢𝐝 𝐞𝐦𝐨𝐣𝐢𝐬.",
                        "📌 𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐞𝐦𝐨𝐣𝐢𝐦𝐢𝐱 😎+🥰*"
                    ], '⚠️ 𝐄𝐌𝐎𝐉𝐈 𝐌𝐈𝐗 𝐄𝐑𝐑𝐎𝐑')
                },
                msg?.key ? { quoted: msg } : undefined
            );
        } catch (sendErr) {
            console.error('[EMOJIMIX] Error reply failed:', sendErr?.message || sendErr);
        }
    } finally {
        cleanupFile(tempFile);
        cleanupFile(outputFile);
    }
}

module.exports = emojimixCommand;
