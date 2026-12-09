/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/attp.js
 * Description : Generates animated blinking text stickers via FFmpeg and
 *               writeExifVid with TRESFOR-XD pack branding and error banners.
 * ============================================================================ */

const { spawn } = require('child_process');
const fs = require('fs');
const { writeExifVid } = require('../lib/exif');
const settings = require('../settings');

const LINUX_FONT_CANDIDATES = [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
    '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf'
];

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatAttpBanner(lines, headerTag = '🎨 𝐀𝐓𝐓𝐏 𝐒𝐓𝐈𝐂𝐊𝐄𝐑') {
    const brand = getBrandTitle();
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function extractCommandText(message) {
    const m = message?.message || {};
    const rawText = (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();

    if (!rawText) return '';
    const parts = rawText.split(/\s+/);
    return parts.slice(1).join(' ').trim();
}

function resolveFontFile() {
    if (process.platform === 'win32') {
        const winFont = 'C:/Windows/Fonts/arialbd.ttf';
        return fs.existsSync(winFont) ? winFont : '';
    }
    for (const candidate of LINUX_FONT_CANDIDATES) {
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }
    return '';
}

function escapeDrawtextText(input) {
    return String(input || '')
        .replace(/\\/g, '\\\\')
        .replace(/:/g, '\\:')
        .replace(/,/g, '\\,')
        .replace(/'/g, "\\'")
        .replace(/\[/g, '\\[')
        .replace(/\]/g, '\\]')
        .replace(/%/g, '\\%');
}

function buildFontOption(fontPath) {
    if (!fontPath) return '';
    const normalized = process.platform === 'win32'
        ? fontPath.replace(/\\/g, '/').replace(':', '\\:')
        : fontPath;
    return `fontfile='${normalized}':`;
}

function computeFontSize(text) {
    const len = String(text || '').length;
    if (len <= 6) return 64;
    if (len <= 12) return 52;
    if (len <= 20) return 40;
    return 32;
}

// --- Render Static PNG With FFmpeg ---
function renderTextToPngWithFfmpeg(text) {
    return new Promise((resolve, reject) => {
        const fontPath = resolveFontFile();
        const fontOpt = buildFontOption(fontPath);
        const safeText = escapeDrawtextText(text);
        const fontSize = computeFontSize(text);

        const args = [
            '-y',
            '-f', 'lavfi',
            '-i', 'color=c=#00000000:s=512x512',
            '-vf', `drawtext=${fontOpt}text='${safeText}':fontcolor=white:fontsize=${fontSize}:borderw=2:bordercolor=black@0.6:x=(w-text_w)/2:y=(h-text_h)/2`,
            '-frames:v', '1',
            '-f', 'image2',
            'pipe:1'
        ];

        const ff = spawn('ffmpeg', args);
        const chunks = [];
        const errors = [];

        ff.stdout.on('data', (d) => chunks.push(d));
        ff.stderr.on('data', (e) => errors.push(e));
        ff.on('error', reject);
        ff.on('close', (code) => {
            if (code === 0) return resolve(Buffer.concat(chunks));
            reject(new Error(Buffer.concat(errors).toString() || `ffmpeg exited with code ${code}`));
        });
    });
}

// --- Render Blinking Video With FFmpeg ---
function renderBlinkingVideoWithFfmpeg(text) {
    return new Promise((resolve, reject) => {
        const fontPath = resolveFontFile();
        const fontOpt = buildFontOption(fontPath);
        const safeText = escapeDrawtextText(text);
        const fontSize = computeFontSize(text);

        const cycle = 0.3;
        const dur = 1.8;

        const drawRed = `drawtext=${fontOpt}text='${safeText}':fontcolor=red:borderw=2:bordercolor=black@0.6:fontsize=${fontSize}:x=(w-text_w)/2:y=(h-text_h)/2:enable='lt(mod(t\\,${cycle})\\,0.1)'`;
        const drawBlue = `drawtext=${fontOpt}text='${safeText}':fontcolor=blue:borderw=2:bordercolor=black@0.6:fontsize=${fontSize}:x=(w-text_w)/2:y=(h-text_h)/2:enable='between(mod(t\\,${cycle})\\,0.1\\,0.2)'`;
        const drawGreen = `drawtext=${fontOpt}text='${safeText}':fontcolor=green:borderw=2:bordercolor=black@0.6:fontsize=${fontSize}:x=(w-text_w)/2:y=(h-text_h)/2:enable='gte(mod(t\\,${cycle})\\,0.2)'`;

        const filter = `${drawRed},${drawBlue},${drawGreen}`;

        const args = [
            '-y',
            '-f', 'lavfi',
            '-i', `color=c=black:s=512x512:d=${dur}:r=20`,
            '-vf', filter,
            '-c:v', 'libx264',
            '-pix_fmt', 'yuv420p',
            '-movflags', '+faststart+frag_keyframe+empty_moov',
            '-t', String(dur),
            '-f', 'mp4',
            'pipe:1'
        ];

        const ff = spawn('ffmpeg', args);
        const chunks = [];
        const errors = [];

        ff.stdout.on('data', (d) => chunks.push(d));
        ff.stderr.on('data', (e) => errors.push(e));
        ff.on('error', reject);
        ff.on('close', (code) => {
            if (code === 0) return resolve(Buffer.concat(chunks));
            reject(new Error(Buffer.concat(errors).toString() || `ffmpeg exited with code ${code}`));
        });
    });
}

// --- Main ATTP Command Handler ---
async function attpCommand(sock, chatId, message) {
    let webpPath = '';

    try {
        if (!sock || !chatId || !message?.key) return;

        const text = extractCommandText(message);
        if (!text) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAttpBanner([
                        '⚠️ 𝐌𝐢𝐬𝐬𝐢𝐧𝐠 𝐓𝐞𝐱𝐭',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐭𝐞𝐱𝐭 𝐚𝐟𝐭𝐞𝐫 𝐭𝐡𝐞 *.𝐚𝐭𝐭𝐩* 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                    ], '⚠️ 𝐀𝐓𝐓𝐏 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        const brand = getBrandTitle();
        const mp4Buffer = await renderBlinkingVideoWithFfmpeg(text);
        webpPath = await writeExifVid(mp4Buffer, {
            packname: brand,
            author: settings?.author || 'TresforWrld'
        });

        const webpBuffer = fs.readFileSync(webpPath);
        try {
            fs.unlinkSync(webpPath);
            webpPath = '';
        } catch (_) {}

        await sock.sendMessage(
            chatId,
            { sticker: webpBuffer },
            { quoted: message }
        );
    } catch (error) {
        if (webpPath && fs.existsSync(webpPath)) {
            try {
                fs.unlinkSync(webpPath);
            } catch (_) {}
        }

        console.error('[ATTP] Error generating local sticker:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAttpBanner([
                        '❌ 𝐒𝐭𝐢𝐜𝐤𝐞𝐫 𝐄𝐫𝐫𝐨𝐫',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐧𝐞𝐫𝐚𝐭𝐞 𝐭𝐡𝐞 𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐥𝐨𝐜𝐚𝐥𝐥𝐲.'
                    ], '⚠️ 𝐀𝐓𝐓𝐏 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[ATTP] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = attpCommand;
module.exports.renderTextToPngWithFfmpeg = renderTextToPngWithFfmpeg;
module.exports.renderBlinkingVideoWithFfmpeg = renderBlinkingVideoWithFfmpeg;
