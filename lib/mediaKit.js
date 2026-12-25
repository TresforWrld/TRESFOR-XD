/* ============================================================================
 * Media/network helpers: ffmpeg, yt-dlp, uploads, safe fetching, OG scraping.
 * Requires the `ffmpeg` and `yt-dlp` binaries on PATH.
 * ========================================================================== */
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const dns = require('dns').promises;
const crypto = require('crypto');
const axios = require('axios');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const TMP_DIR = path.join(os.tmpdir(), 'tresfor_kit');

function tmpPath(ext) {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    return path.join(TMP_DIR, `${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`);
}

function rm(...files) {
    files.forEach((f) => { try { fs.unlinkSync(f); } catch (_) {} });
}

function run(bin, args, timeout = 60000, signal) {
    return new Promise((resolve, reject) => {
        const child = execFile(bin, args, { timeout, maxBuffer: 20 * 1024 * 1024 }, (err, stdout, stderr) => {
            if (err) {
                const hint = err.code === 'ENOENT' ? `${bin} is not installed` : String(stderr || err.message).slice(-300);
                return reject(new Error(hint));
            }
            return resolve({ stdout: String(stdout), stderr: String(stderr) });
        });
        if (signal) {
            const kill = () => { try { child.kill('SIGKILL'); } catch (_) {} };
            if (signal.aborted) kill();
            else signal.addEventListener('abort', kill, { once: true });
        }
    });
}

let _ffmpegBin = '';
function resolveFfmpegBin() {
    if (_ffmpegBin) return _ffmpegBin;
    if (process.env.FFMPEG_PATH) _ffmpegBin = process.env.FFMPEG_PATH;
    else { try { const p = require('ffmpeg-static'); if (p && fs.existsSync(p)) _ffmpegBin = p; } catch (_) {} }
    if (!_ffmpegBin) _ffmpegBin = 'ffmpeg';
    return _ffmpegBin;
}
async function ffmpegConvert(inputBuf, inExt, outExt, outArgs = [], { timeout = 90000, inArgs = [] } = {}) {
    const inp = tmpPath(inExt || 'bin');
    const out = tmpPath(outExt);
    try {
        fs.writeFileSync(inp, inputBuf);
        await run(resolveFfmpegBin(), ['-y', '-hide_banner', '-loglevel', 'error', ...inArgs, '-i', inp, ...outArgs, out], timeout);
        return fs.readFileSync(out);
    } finally {
        rm(inp, out);
    }
}

function extFromMime(mime = '') {
    const m = mime.toLowerCase();
    if (m.includes('ogg') || m.includes('opus')) return 'ogg';
    if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
    if (m.includes('mp4') && m.startsWith('audio')) return 'm4a';
    if (m.startsWith('video')) return 'mp4';
    if (m.includes('webp')) return 'webp';
    if (m.includes('png')) return 'png';
    if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
    if (m.includes('wav')) return 'wav';
    return 'bin';
}

function mimeFromName(name = '') {
    const ext = String(name).split('.').pop().toLowerCase();
    return {
        mp4: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', mov: 'video/quicktime',
        mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac',
        jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
        pdf: 'application/pdf', zip: 'application/zip', apk: 'application/vnd.android.package-archive'
    }[ext] || 'application/octet-stream';
}

// ------------------------------------------------------------ safe networking
function isPrivateIp(ip) {
    if (!net.isIP(ip)) return true;
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number);
        return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
            (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) || (a === 192 && b === 0) || a >= 224;
    }
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return true;
    if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
    return /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
}

function isUrl(s) {
    return /^https?:\/\/\S+$/i.test(String(s || '').trim());
}

async function assertPublicUrl(urlStr) {
    let u;
    try { u = new URL(urlStr); } catch (_) { throw new Error('Invalid URL'); }
    if (!/^https?:$/.test(u.protocol)) throw new Error('Only http/https links are allowed');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host)) {
        if (isPrivateIp(host)) throw new Error('Blocked: internal address');
        return u;
    }
    if (!host.includes('.')) throw new Error('Blocked: not a public hostname');
    const addrs = await dns.lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('Blocked: internal address');
    return u;
}

const beforeRedirect = (opts) => {
    const h = String(opts.hostname || '').replace(/^\[|\]$/g, '');
    if (net.isIP(h) && isPrivateIp(h)) throw new Error('Blocked redirect to internal address');
};

async function getBuffer(url, { maxBytes = 60 * 1024 * 1024, timeout = 90000, headers = {} } = {}) {
    await assertPublicUrl(url);
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout,
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        maxRedirects: 4,
        beforeRedirect,
        headers: { 'User-Agent': UA, ...headers },
        validateStatus: (s) => s >= 200 && s < 400
    });
    return { buffer: Buffer.from(res.data), contentType: String(res.headers['content-type'] || '').toLowerCase() };
}

async function getJson(url, { headers = {}, timeout = 30000, params } = {}) {
    const res = await axios.get(url, { timeout, params, headers: { 'User-Agent': UA, Accept: 'application/json', ...headers } });
    return res.data;
}

function decodeHtml(s = '') {
    return String(s)
        .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x2F;/g, '/');
}

// Social crawlers get server-rendered OpenGraph tags on many sites.
async function fetchOg(url) {
    await assertPublicUrl(url);
    const res = await axios.get(url, {
        timeout: 25000, maxRedirects: 5, beforeRedirect, validateStatus: (s) => s < 400,
        headers: { 'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uagent.php)', 'Accept-Language': 'en' }
    });
    const html = String(res.data || '');
    const meta = (prop) => {
        const a = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, 'i').exec(html);
        const b = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, 'i').exec(html);
        return decodeHtml((a || b || [])[1] || '');
    };
    return {
        html,
        title: meta('og:title'),
        description: meta('og:description') || meta('description'),
        image: meta('og:image'),
        video: meta('og:video:secure_url') || meta('og:video:url') || meta('og:video'),
        url: meta('og:url')
    };
}

// ------------------------------------------------------------ uploads
async function uploadForm(endpoint, fields, buffer, filename) {
    const form = new FormData();
    Object.entries(fields).forEach(([k, v]) => form.append(k, v));
    form.append('fileToUpload', new Blob([buffer]), filename);
    const res = await fetch(endpoint, { method: 'POST', body: form, headers: { 'User-Agent': UA } });
    const text = (await res.text()).trim();
    if (!/^https?:\/\//i.test(text)) throw new Error(`Upload failed: ${text.slice(0, 100)}`);
    return text;
}

// Permanent link (catbox.moe)
function uploadCatbox(buffer, filename = 'file.bin') {
    const fields = { reqtype: 'fileupload' };
    if (process.env.CATBOX_USERHASH) fields.userhash = process.env.CATBOX_USERHASH;
    return uploadForm('https://catbox.moe/user/api.php', fields, buffer, filename);
}

// Temporary link (litterbox, expires), used for AI inputs so photos don't stay online.
function uploadTemp(buffer, filename = 'file.bin', time = '1h') {
    return uploadForm('https://litterbox.catbox.moe/resources/internals/api.php', { reqtype: 'fileupload', time }, buffer, filename);
}

// ------------------------------------------------------------ yt-dlp
// Auto-install: panels often lack yt-dlp. Download standalone binary to
// ./bin once, cache it, verify --version. pip fallback if python exists.
let ytdlpBinPromise = null;
async function ensureYtdlp() {
    if (ytdlpBinPromise) return ytdlpBinPromise;
    ytdlpBinPromise = (async () => {
        try { await run('yt-dlp', ['--version'], 15000); return 'yt-dlp'; } catch (_) {}
        const binDir = path.join(process.cwd(), 'bin');
        const local = path.join(binDir, 'yt-dlp');
        try {
            if (fs.existsSync(local)) { await run(local, ['--version'], 15000); return local; }
        } catch (_) { try { fs.unlinkSync(local); } catch (_) {} }
        const arch = process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
        const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${arch}`;
        try {
            console.log('[YT-DLP] not found, downloading standalone binary (one-time, ~40MB)...');
            fs.mkdirSync(binDir, { recursive: true });
            const res = await axios.get(url, {
                responseType: 'arraybuffer', timeout: 300000,
                maxContentLength: 100 * 1024 * 1024, maxBodyLength: 100 * 1024 * 1024,
                headers: { 'User-Agent': UA }
            });
            const tmp = `${local}.tmp`;
            fs.writeFileSync(tmp, Buffer.from(res.data));
            fs.chmodSync(tmp, 0o755);
            fs.renameSync(tmp, local);
            const { stdout } = await run(local, ['--version'], 30000);
            console.log('[YT-DLP] installed', stdout.trim(), 'at', local);
            return local;
        } catch (e) {
            console.warn('[YT-DLP] binary download failed:', e?.message || e);
        }
        for (const py of ['python3', 'python']) {
            try {
                await run(py, ['-m', 'pip', 'install', '--user', '-q', 'yt-dlp'], 300000);
                await run('yt-dlp', ['--version'], 15000);
                return 'yt-dlp';
            } catch (_) {}
        }
        throw new Error('yt-dlp unavailable (auto-install failed)');
    })();
    ytdlpBinPromise.catch(() => { ytdlpBinPromise = null; });
    return ytdlpBinPromise;
}

async function ytdlpDownload(url, { audio = false, maxMb = 60, timeout = 180000, ladders: ladderOpt, signal, format } = {}) {
    await assertPublicUrl(url);
    const bin = await ensureYtdlp();
    // Default clients verified fastest; forced android/ios broke extraction
    // in live tests, so they are a later rung only.
    const ladders = Array.isArray(ladderOpt) && ladderOpt.length ? ladderOpt : [null, 'tv,web_safari', 'mweb', 'android,ios,web', 'nocert'];
    let lastErr;
    for (const clients of ladders) {
        const base = tmpPath('x').replace(/\.x$/, '');
        const args = ['--no-playlist', '--no-warnings', '--socket-timeout', '15', '--retries', '2', '--fragment-retries', '2', '--concurrent-fragments', '4',
            '--max-filesize', `${maxMb}M`, '-o', `${base}.%(ext)s`, '--print', 'title', '--no-simulate'];
        if (clients === 'nocert') args.push('--no-check-certificates');
        else if (clients) args.push('--extractor-args', `youtube:player_client=${clients}`);
        if (audio) args.push('-f', 'ba[ext=m4a]/ba/b');
        else args.push('-f', format || '18/b[height<=360][vcodec^=avc1]/bv*[height<=360][vcodec^=avc1]+ba[ext=m4a]', '--merge-output-format', 'mp4'); // 360p muxed default: small + fast on slow panels
        args.push(url);
        try {
            const { stdout } = await run(bin, args, timeout, signal);
            const title = stdout.split('\n')[0].trim() || 'media';
            const prefix = path.basename(base);
            const file = fs.readdirSync(TMP_DIR).find((f) => f.startsWith(prefix));
            if (!file) throw new Error('Download failed or file exceeds the size limit');
            const full = path.join(TMP_DIR, file);
            try {
                return { buffer: fs.readFileSync(full), ext: file.split('.').pop(), title };
            } finally { rm(full); }
        } catch (e) {
            lastErr = e;
            console.warn(`[YT-DLP] clients=${clients || 'default'} failed:`, String(e?.message || e).slice(-160));
        }
    }
    throw lastErr || new Error('yt-dlp failed');
}

// ------------------------------------------------------------ sending
async function sendMedia(sock, chatId, message, { buffer, mime, fileName, caption }) {
    const m = mime || mimeFromName(fileName);
    const opts = { quoted: message };
    if (m.startsWith('video/')) return sock.sendMessage(chatId, { video: buffer, mimetype: m, caption, fileName }, opts);
    if (m.startsWith('image/')) return sock.sendMessage(chatId, { image: buffer, caption }, opts);
    if (m.startsWith('audio/')) return sock.sendMessage(chatId, { audio: buffer, mimetype: m, fileName }, opts);
    return sock.sendMessage(chatId, { document: buffer, mimetype: m, fileName, caption }, opts);
}

module.exports = {
    UA, tmpPath, rm, run, ffmpegConvert, extFromMime, mimeFromName, isPrivateIp, isUrl, assertPublicUrl,
    getBuffer, getJson, decodeHtml, fetchOg, uploadCatbox, uploadTemp, ytdlpDownload, ensureYtdlp, sendMedia
};
