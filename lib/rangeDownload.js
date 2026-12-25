// Chunked Range downloader.
// googlevideo (YouTube) throttles plain full-file GETs to ~30KB/s, so a
// 4MB song times out. Range requests are served fast; fetch 1MB chunks
// (4 in parallel) and reassemble. Falls back to a plain GET when the
// server ignores Range.
const axios = require('axios');

const CHUNK = 2 * 1024 * 1024;
const PARALLEL = 6;

async function rangeDownload(url, opts = {}) {
    try {
        return await rangeDownloadInner(url, opts);
    } catch (e) {
        // Some signed links are single-use / reject parallel Range (404).
        // Retry once as a plain sequential GET.
        const { timeout = 120000, maxBytes = 100 * 1024 * 1024, headers = {} } = opts;
        if (opts.signal?.aborted) throw e;
        const res = await axios.get(url, {
            responseType: 'arraybuffer', timeout, signal: opts.signal, maxContentLength: maxBytes, maxBodyLength: maxBytes,
            validateStatus: (st) => st >= 200 && st < 400,
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', Accept: '*/*', ...headers }
        });
        const buffer = Buffer.from(res.data);
        if (!buffer.length) throw e;
        return { buffer, contentType: String(res.headers?.['content-type'] || '').toLowerCase() };
    }
}
async function rangeDownloadInner(url, { timeout = 120000, maxBytes = 100 * 1024 * 1024, headers = {}, signal } = {}) {
    const baseHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': '*/*',
        'Accept-Encoding': 'identity',
        ...headers
    };
    const deadline = Date.now() + timeout;
    const remaining = () => Math.max(5000, deadline - Date.now());

    const first = await axios.get(url, {
        responseType: 'arraybuffer',
        signal,
        timeout: remaining(),
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        decompress: true,
        validateStatus: (s) => s >= 200 && s < 400,
        headers: { ...baseHeaders, Range: `bytes=0-${CHUNK - 1}` }
    });
    const contentType = String(first.headers?.['content-type'] || '').toLowerCase();
    const firstBuf = Buffer.from(first.data);

    // Server ignored Range (200) -> whole body already here.
    if (first.status !== 206) return { buffer: firstBuf, contentType };

    const m = String(first.headers?.['content-range'] || '').match(/bytes\s+\d+-\d+\/(\d+)/i);
    const total = m ? Number(m[1]) : 0;
    if (!total || total <= firstBuf.length) return { buffer: firstBuf, contentType };
    if (total > maxBytes) throw new Error(`file too large (${Math.round(total / 1048576)}MB)`);

    const chunks = [firstBuf];
    const starts = [];
    for (let s = CHUNK; s < total; s += CHUNK) starts.push(s);

    for (let i = 0; i < starts.length; i += PARALLEL) {
        const batch = starts.slice(i, i + PARALLEL);
        const parts = await Promise.all(batch.map(async (start) => {
            const end = Math.min(total - 1, start + CHUNK - 1);
            let lastErr;
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    const res = await axios.get(url, {
                        responseType: 'arraybuffer',
                        signal,
                        timeout: remaining(),
                        maxContentLength: CHUNK + 65536,
                        maxBodyLength: CHUNK + 65536,
                        decompress: true,
                        validateStatus: (s) => s === 206,
                        headers: { ...baseHeaders, Range: `bytes=${start}-${end}` }
                    });
                    const buf = Buffer.from(res.data);
                    if (buf.length !== end - start + 1) throw new Error(`short chunk ${buf.length}/${end - start + 1}`);
                    return buf;
                } catch (e) { lastErr = e; }
            }
            throw lastErr;
        }));
        chunks.push(...parts);
    }
    const buffer = Buffer.concat(chunks);
    if (buffer.length !== total) throw new Error(`download incomplete ${buffer.length}/${total}`);
    return { buffer, contentType };
}

module.exports = { rangeDownload };
