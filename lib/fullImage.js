'use strict';
/* Image fitting for WhatsApp — NO blur bars, ever.
 * Regular image messages pass through untouched at their real size, so
 * the full picture is sent exactly as-is.
 * Interactive selector headers are a fixed wide ~2.73:1 banner: a cover
 * with any other ratio is scaled to FILL that frame edge-to-edge and
 * centre-cropped the minimum amount needed. No blurred/solid side bars,
 * no letterboxing — the picture itself fills the whole header.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { imageSize } = require('./imageSize');

const HEADER_RATIO = 2.73; // interactive/list header banner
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
 * Return { buffer, width, height }.
 * Without targetRatio the original passes through untouched (full image,
 * real dimensions so WhatsApp sizes the bubble correctly).
 * With targetRatio (selector headers) the picture is cover-fitted to
 * that exact ratio: scaled up until it fills the frame, then the
 * smallest possible centre crop. Never padded, never blurred.
 */
async function fitFullImage(image, { targetRatio = null } = {}) {
    const buf = await loadImageBuffer(image);
    if (!buf || buf.length < 64) return null;
    const dims = imageSize(buf);
    if (!dims?.width || !dims?.height) return { buffer: buf, width: 0, height: 0 };
    const ratio = dims.width / dims.height;
    if (!targetRatio || Math.abs(ratio - targetRatio) / targetRatio < 0.02) {
        return { buffer: buf, width: dims.width, height: dims.height };
    }

    const key = crypto.createHash('sha1').update(buf).update(':cover:').digest('hex')
        + ':' + targetRatio.toFixed(2);
    if (cache.has(key)) return cache.get(key);

    // Canvas: long edge 1280, even dimensions for the encoder.
    let W, H;
    if (targetRatio >= 1) { W = 1280; H = Math.round(1280 / targetRatio); }
    else { H = 1280; W = Math.round(1280 * targetRatio); }
    W -= W % 2; H -= H % 2;

    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inPath = path.join(os.tmpdir(), `fullimg_in_${stamp}`);
    const outPath = path.join(os.tmpdir(), `fullimg_out_${stamp}.jpg`);
    try {
        fs.writeFileSync(inPath, buf);
        // Cover-fill: scale until both edges reach the frame, centre-crop
        // the overflow. The image fills the header completely.
        const filter =
            `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,` +
            `crop=${W}:${H},setsar=1,format=yuvj420p[out]`;
        await runFfmpeg(['-y', '-i', inPath, '-filter_complex', filter,
            '-map', '[out]', '-frames:v', '1', '-q:v', '3', outPath]);
        const out = fs.readFileSync(outPath);
        if (out.length < 64) throw new Error('empty output');
        const result = { buffer: out, width: W, height: H };
        if (cache.size > 60) cache.clear();
        cache.set(key, result);
        return result;
    } catch (err) {
        console.warn('[IMAGE] cover fit failed:', String(err?.message || err).slice(-200));
        return { buffer: buf, width: dims.width, height: dims.height };
    } finally {
        try { fs.unlinkSync(inPath); } catch (_) {}
        try { fs.unlinkSync(outPath); } catch (_) {}
    }
}

module.exports = { fitFullImage, loadImageBuffer, HEADER_RATIO };
