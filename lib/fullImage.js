'use strict';
/* Full-image fitting for WhatsApp.
 * WhatsApp centre-crops image previews whose aspect ratio is outside the
 * range its bubble/header can show (interactive selector headers are a
 * wide ~2.73:1 banner, so a square/wide cover loses its top and bottom).
 * Instead of letting WhatsApp crop the picture itself, we place the WHOLE
 * original, uncropped, on a blurred extension of itself sized to the
 * ratio WhatsApp will display. Any client-side crop then only eats blur.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { imageSize } = require('./imageSize');

const HEADER_RATIO = 2.73; // interactive/list header banner
const MIN_RATIO = 0.8;     // tallest regular bubble preview (4:5)
const MAX_RATIO = 1.91;    // widest regular bubble preview
const cache = new Map();

async function loadImageBuffer(image) {
    if (Buffer.isBuffer(image)) return image;
    const url = String(image?.url || image || '');
    if (!url) return null;
    if (!/^https?:/i.test(url)) {
        try { return fs.readFileSync(url); } catch (_) { return null; }
    }
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
        return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    } catch (_) { return null; }
}

function ffmpegBin() {
    try { return require('ffmpeg-static') || 'ffmpeg'; } catch (_) { return 'ffmpeg'; }
}

function runFfmpeg(args, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
        execFile(ffmpegBin(), args, { timeout: timeoutMs }, (err, _o, stderr) => {
            if (err) reject(new Error(String(stderr || err.message).slice(-300)));
            else resolve();
        });
    });
}

/**
 * Return { buffer, width, height } with the full original visible.
 * targetRatio: force that canvas ratio (selector headers).
 * Without it, images already inside WhatsApp's bubble range pass through
 * untouched; only extreme ratios are padded to the nearest safe ratio.
 */
async function fitFullImage(image, { targetRatio = null } = {}) {
    const buf = await loadImageBuffer(image);
    if (!buf || buf.length < 64) return null;
    const dims = imageSize(buf);
    if (!dims?.width || !dims?.height) return { buffer: buf, width: 0, height: 0 };
    const ratio = dims.width / dims.height;
    const wanted = targetRatio || Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio));
    if (Math.abs(ratio - wanted) / wanted < 0.02) {
        return { buffer: buf, width: dims.width, height: dims.height };
    }

    const key = crypto.createHash('sha1').update(buf).digest('hex') + ':' + wanted.toFixed(2);
    if (cache.has(key)) return cache.get(key);

    // Canvas: long edge 1280, even dimensions for the encoder.
    let W, H;
    if (wanted >= 1) { W = 1280; H = Math.round(1280 / wanted); }
    else { H = 1280; W = Math.round(1280 * wanted); }
    W -= W % 2; H -= H % 2;
    // Foreground keeps a small safety margin so a slightly different
    // client crop ratio still cannot touch the real picture.
    const fgW = Math.floor(W * 0.96), fgH = Math.floor(H * 0.96);

    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inPath = path.join(os.tmpdir(), `fullimg_in_${stamp}`);
    const outPath = path.join(os.tmpdir(), `fullimg_out_${stamp}.jpg`);
    try {
        fs.writeFileSync(inPath, buf);
        const filter = [
            `[0:v]split[bgSrc][fgSrc]`,
            `[bgSrc]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=28:steps=2,eq=brightness=-0.08[bg]`,
            `[fgSrc]scale=${fgW}:${fgH}:force_original_aspect_ratio=decrease[fg]`,
            `[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuvj420p[out]`
        ].join(';');
        await runFfmpeg(['-y', '-i', inPath, '-filter_complex', filter,
            '-map', '[out]', '-frames:v', '1', '-q:v', '3', outPath]);
        const out = fs.readFileSync(outPath);
        if (out.length < 64) throw new Error('empty output');
        const result = { buffer: out, width: W, height: H };
        if (cache.size > 60) cache.clear();
        cache.set(key, result);
        return result;
    } catch (err) {
        console.warn('[IMAGE] full-image fit failed:', String(err?.message || err).slice(-200));
        return { buffer: buf, width: dims.width, height: dims.height };
    } finally {
        try { fs.unlinkSync(inPath); } catch (_) {}
        try { fs.unlinkSync(outPath); } catch (_) {}
    }
}

module.exports = { fitFullImage, loadImageBuffer, HEADER_RATIO };
