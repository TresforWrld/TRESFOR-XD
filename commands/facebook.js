/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/facebook.js
 * Description : Downloads Facebook videos and reels using primary and
 *               fallback endpoints (including All-in-One downloader),
 *               validates real video data, sends to WhatsApp cleanly, and
 *               formats output in TRESFOR-XD banner style.
 * ============================================================================ */

const axios = require("axios");
const { extractUrl } = require("../lib/downloadOptions");
const fs = require("fs");
const path = require("path");
const os = require("os");
const settings = require("../settings");

const SERVICE_BASE_URL = (settings?.knightApiBase || "https://knightbotapi.stream").replace(/\/+$/, "");
const EMMY_AIO_API_URL = (
    process.env.EMMY_AIO_API_URL ||
    settings?.emmyAioApiUrl ||
    "https://apis.emmyhenztech.name.ng/api/aio-rapidapi"
).replace(/\/+$/, "");
const API_TIMEOUT_MS = 25000;
const VIDEO_TIMEOUT_MS = 45000;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const RETRY_5XX_DELAY_MS = 1000;

function getBrandTitle() {
    return settings?.botName || "𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃";
}

function formatFacebookBanner(lines, headerTag = "📥 𝐅𝐀𝐂𝐄𝐁𝐎𝐎𝐊 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑") {
    const brand = getBrandTitle();
    const body = lines.map((line) => (line === "" ? "" : `✩ ${line}`)).join("\n");
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function cleanupTempFile(filePath) {
    if (!filePath || typeof filePath !== "string") return;
    try {
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
    } catch (_) {}
}

function scheduleTempCleanup(filePath, delayMs = 20000) {
    if (!filePath || typeof filePath !== "string") return;
    const timer = setTimeout(() => cleanupTempFile(filePath), delayMs);
    if (typeof timer.unref === "function") timer.unref();
}

function getServiceApiKey() {
    return (
        settings?.knightApiKey ||
        settings?.apiKey ||
        process.env.KNIGHT_API_KEY ||
        ""
    );
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isLikelyFacebookPageUrl(url) {
    return /^https?:\/\/(?:www\.|m\.|web\.|mbasic\.)?(?:facebook\.com|fb\.watch)\b/i.test(String(url || ""));
}

// --- Verify Buffer Is Actual Video / Binary Media (Not HTML, JSON, or Text) ---
function isValidVideoBuffer(buf) {
    if (!buf || !Buffer.isBuffer(buf) || buf.length < 4096) return false;

    let headText = "";
    try {
        headText = buf.subarray(0, Math.min(128, buf.length)).toString("utf8").trim().toLowerCase();
    } catch (_) {
        return false;
    }

    if (
        headText.startsWith("<!doctype") ||
        headText.startsWith("<html") ||
        headText.startsWith("<?xml") ||
        headText.startsWith("{") ||
        headText.startsWith("[") ||
        headText.includes("error") ||
        headText.includes("not found") ||
        headText.includes("access denied")
    ) {
        return false;
    }

    const hasFtyp = buf.length >= 12 && buf.subarray(4, 12).toString("ascii").includes("ftyp");
    const isWebm = buf.length >= 4 && buf[0] === 0x1A && buf[1] === 0x45 && buf[2] === 0xDF && buf[3] === 0xA3;
    const isFlv = buf.length >= 3 && buf[0] === 0x46 && buf[1] === 0x4C && buf[2] === 0x56;

    return hasFtyp || isWebm || isFlv || buf.length > 65536;
}

// --- Extract Downloadable Video Link From Response Result ---
function extractDownloadUrl(data, depth = 0) {
    if (data == null || depth > 6) return null;

    if (typeof data === "string") {
        const trimmed = data.trim().replace(/\\u002F/gi, "/").replace(/\\\//g, "/");
        if (!/^https?:\/\//i.test(trimmed)) return null;
        if (isLikelyFacebookPageUrl(trimmed)) return null;
        return trimmed;
    }

    if (Array.isArray(data)) {
        for (const item of data) {
            const found = extractDownloadUrl(item, depth + 1);
            if (found) return found;
        }
        return null;
    }

    if (typeof data === "object") {
        const preferredKeys = [
            "hd",
            "video_hd",
            "downloadUrl",
            "sd",
            "video_sd",
            "download",
            "dl_url",
            "dl",
            "download_url",
            "video_url",
            "videoUrl",
            "video",
            "link",
            "media",
            "url"
        ];

        for (const key of preferredKeys) {
            if (data[key] != null) {
                const found = extractDownloadUrl(data[key], depth + 1);
                if (found) return found;
            }
        }

        for (const value of Object.values(data)) {
            if (value && typeof value === "object") {
                const found = extractDownloadUrl(value, depth + 1);
                if (found) return found;
            }
        }
    }

    return null;
}

function extractAioMediaUrl(payload) {
    const direct = extractDownloadUrl(payload);
    if (direct) return direct;

    const containers = [
        payload,
        payload?.data,
        payload?.result,
        payload?.data?.result,
        payload?.result?.data
    ].filter((x) => x && typeof x === "object");

    for (const box of containers) {
        const lists = [box.medias, box.formats, box.links, box.videos, box.items, box.download].filter(Array.isArray);
        for (const list of lists) {
            const videoItem = list.find((item) => {
                if (!item || typeof item !== "object") return false;
                const candidate = item.url || item.downloadUrl || item.download_url || item.link || "";
                if (!/^https?:\/\//i.test(String(candidate)) || isLikelyFacebookPageUrl(candidate)) return false;
                const meta = String(item.type || item.ext || item.extension || item.mimeType || item.quality || "").toLowerCase();
                return !meta.includes("audio") || meta.includes("mp4") || meta.includes("video");
            });
            if (videoItem) {
                return extractDownloadUrl(videoItem);
            }
        }
    }

    return null;
}

// Collect every distinct candidate (HD first, then SD) so a dead HD link
// falls through to SD instead of failing the whole download.
function extractCandidateUrls(payload) {
    const urls = [];
    const seen = new Set();
    const push = (u) => {
        const found = extractDownloadUrl(u);
        if (!found || seen.has(found)) return;
        // Skip thumbnails / audio-only tracks some resolvers mix into medias[]
        if (/\.(?:jpe?g|png|webp|gif|mp3|m4a|aac)(?:\?|$)/i.test(found)) return;
        seen.add(found); urls.push(found);
    };
    const boxes = [payload?.result, payload?.data, payload].filter((x) => x && typeof x === "object");
    for (const box of boxes) {
        for (const key of ["hd", "video_hd", "sd", "video_sd", "downloadUrl", "download_url", "video_url", "videoUrl"]) {
            if (box[key] != null) push(box[key]);
        }
        const lists = [box.medias, box.formats, box.links, box.videos].filter(Array.isArray);
        for (const list of lists) for (const item of list) push(item);
    }
    if (!urls.length) push(extractAioMediaUrl(payload));
    return urls;
}

function buildRequestEndpoints(facebookUrl) {
    const encUrl = encodeURIComponent(facebookUrl);
    const apiKey = getServiceApiKey();
    const keyParam = apiKey ? `apikey=${encodeURIComponent(apiKey)}&` : "";

    const endpoints = [
        `https://apis.emmyhenztech.name.ng/api/fbdown?url=${encUrl}`,
        `${EMMY_AIO_API_URL}?url=${encUrl}`,
        `https://api.giftedtech.my.id/api/download/fbdl?apikey=gifted&url=${encUrl}`,
        `https://api.siputzx.my.id/api/d/fbdl?url=${encUrl}`,
        `https://api.ryzendesu.vip/api/downloader/fbdl?url=${encUrl}`
    ];
    // KnightBot returns 401 without a key; only try it when one is configured
    if (apiKey) {
        endpoints.splice(2, 0, `${SERVICE_BASE_URL}/api/download/facebook?${keyParam}url=${encUrl}`);
    }
    return endpoints;
}

// --- Resolve share / fb.watch links to their canonical video URL ---
async function resolveFacebookVariants(facebookUrl) {
    const variants = [facebookUrl];
    try {
        const res = await axios.get(facebookUrl, {
            timeout: 15000,
            maxRedirects: 5,
            validateStatus: () => true,
            responseType: "text",
            headers: { "User-Agent": "facebookexternalhit/1.1" }
        });
        const finalUrl = res?.request?.res?.responseUrl || res?.request?.responseURL;
        if (finalUrl && isLikelyFacebookPageUrl(finalUrl)) {
            const clean = new URL(finalUrl);
            for (const k of ["rdid", "share_url", "idorvanity", "mibextid"]) clean.searchParams.delete(k);
            if (!variants.includes(clean.toString())) variants.push(clean.toString());
            const idMatch = clean.pathname.match(/\/(?:videos|reel|watch)\/(\d+)/) || clean.searchParams.get("v");
            const vid = Array.isArray(idMatch) ? idMatch[1] : idMatch;
            if (vid) {
                const watch = `https://www.facebook.com/watch/?v=${vid}`;
                if (!variants.includes(watch)) variants.push(watch);
            }
        }
    } catch (_) {}
    return variants;
}

async function fetchResolverCandidates(requestUrl, epTimeout) {
    const response = await axios.get(requestUrl, {
        responseType: "arraybuffer",
        timeout: epTimeout,
        maxContentLength: MAX_VIDEO_BYTES,
        maxBodyLength: MAX_VIDEO_BYTES,
        headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Accept": "application/json, text/plain, */*"
        }
    });
    if (!response || response.data == null) throw new Error("Empty response payload.");
    const rawBuffer = Buffer.isBuffer(response.data) ? response.data : Buffer.from(response.data);
    if (!rawBuffer.length) throw new Error("Empty response received.");
    const contentType = String(response.headers?.["content-type"] || "").toLowerCase();
    if ((contentType.startsWith("video/") || contentType.includes("application/octet-stream")) && isValidVideoBuffer(rawBuffer)) {
        return { directBuffer: rawBuffer, candidates: [] };
    }
    const textBody = rawBuffer.toString("utf8").trim();
    let parsed = null;
    try { parsed = JSON.parse(textBody); } catch (_) {
        const plainUrl = extractDownloadUrl(textBody);
        if (plainUrl) return { directBuffer: null, candidates: [plainUrl] };
        throw new Error("Invalid response format.");
    }
    if (parsed?.success === false || parsed?.status === false) {
        throw new Error(parsed?.message || "Could not retrieve this video.");
    }
    const candidates = extractCandidateUrls(parsed);
    if (!candidates.length) throw new Error("No downloadable video found.");
    return { directBuffer: null, candidates };
}

// --- Try every URL variant x every resolver until a candidate actually
// downloads as a valid video. Previously the first resolver's candidates
// were the only ones tried, so one dead HD link failed the whole command
// even when the next resolver had a working link. ---
async function downloadFacebookVideo(facebookUrl) {
    const variants = await resolveFacebookVariants(facebookUrl);
    let lastError = null;
    const triedCandidates = new Set();
    for (const variant of variants) {
        const endpoints = buildRequestEndpoints(variant);
        for (let epIndex = 0; epIndex < endpoints.length; epIndex++) {
            const epTimeout = epIndex < 2 ? API_TIMEOUT_MS : 12000;
            const maxAttempts = epIndex < 2 ? 2 : 1;
            for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                try {
                    const { directBuffer, candidates } = await fetchResolverCandidates(endpoints[epIndex], epTimeout);
                    if (directBuffer) return directBuffer;
                    for (const candidate of candidates) {
                        if (triedCandidates.has(candidate)) continue;
                        triedCandidates.add(candidate);
                        try {
                            return await downloadVideoToBuffer(candidate);
                        } catch (dlErr) {
                            lastError = dlErr;
                        }
                    }
                    throw lastError || new Error("No downloadable video found.");
                } catch (err) {
                    lastError = err;
                    const status = err?.response?.status;
                    if (status >= 500 && attempt < maxAttempts) { await sleep(RETRY_5XX_DELAY_MS); continue; }
                    break;
                }
            }
        }
    }
    throw lastError || new Error("Failed to fetch video.");
}

// --- Download Video Buffer With Fallback Headers ---
async function downloadVideoToBuffer(videoUrl) {
    if (!videoUrl || typeof videoUrl !== "string") {
        throw new Error("Missing video download URL.");
    }

    const headerSets = [
        {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Referer": "https://www.facebook.com/",
            "Accept": "*/*"
        },
        {
            "User-Agent": "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
            "Accept": "*/*"
        }
    ];

    let lastErr = null;
    for (const headers of headerSets) {
        try {
            const videoResponse = await axios.get(videoUrl, {
                responseType: "arraybuffer",
                timeout: VIDEO_TIMEOUT_MS,
                maxContentLength: MAX_VIDEO_BYTES,
                maxBodyLength: MAX_VIDEO_BYTES,
                headers
            });

            if (!videoResponse || videoResponse.data == null) {
                throw new Error("Empty video response.");
            }

            const contentType = String(videoResponse.headers?.["content-type"] || "").toLowerCase();
            if (contentType.includes("text/html") || contentType.includes("application/json")) {
                throw new Error(`Download target returned ${contentType} instead of video.`);
            }

            const buf = Buffer.isBuffer(videoResponse.data) ? videoResponse.data : Buffer.from(videoResponse.data);
            if (!isValidVideoBuffer(buf)) {
                throw new Error("Downloaded payload is empty or not a valid video.");
            }

            return buf;
        } catch (err) {
            lastErr = err;
        }
    }

    throw lastErr || new Error("Failed to download video.");
}

function extractFacebookUrlFromMessage(message) {
    // ".fb <link>" and replying ".fb" to a link both work
    return extractUrl(message, /(?:facebook\.com|fb\.watch)/i);
}

async function safeSendMessage(sock, chatId, content, options) {
    try {
        if (!sock || typeof sock.sendMessage !== "function") return null;
        return await sock.sendMessage(chatId, content, options);
    } catch (_) {
        return null;
    }
}

// --- Main Command Handler ---
async function facebookCommand(sock, chatId, message) {
    const botName = getBrandTitle();
    let tempFile = null;

    try {
        if (!sock || !chatId || !message?.key) return;

        const facebookUrl = extractFacebookUrlFromMessage(message);

        if (!facebookUrl) {
            await safeSendMessage(
                sock,
                chatId,
                {
                    text: formatFacebookBanner([
                        "⚠️ 𝐋𝐢𝐧𝐤 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝",
                        "𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐯𝐢𝐝𝐞𝐨 𝐥𝐢𝐧𝐤.",
                        "𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐟𝐛 <𝐮𝐫𝐥>*"
                    ], "⚠️ 𝐅𝐁 𝐔𝐒𝐀𝐆𝐄")
                },
                { quoted: message }
            );
            return;
        }

        if (!/^https?:\/\//i.test(facebookUrl) || !isLikelyFacebookPageUrl(facebookUrl)) {
            await safeSendMessage(
                sock,
                chatId,
                {
                    text: formatFacebookBanner([
                        "❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐔𝐑𝐋",
                        "𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐯𝐚𝐥𝐢𝐝 𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐯𝐢𝐝𝐞𝐨 𝐔𝐑𝐋."
                    ], "⚠️ 𝐅𝐁 𝐔𝐒𝐀𝐆𝐄")
                },
                { quoted: message }
            );
            return;
        }

        try { await sock.sendMessage(chatId, { react: { text: '⏳', key: message.key } }); } catch (_) {}

        const videoBuffer = await downloadFacebookVideo(facebookUrl);

        if (!isValidVideoBuffer(videoBuffer)) {
            throw new Error("Received invalid or corrupted video buffer.");
        }

        const tempDir = os.tmpdir() || "/tmp";
        fs.mkdirSync(tempDir, { recursive: true });
        tempFile = path.join(
            tempDir,
            `tresfor_fb_${Date.now()}_${Math.random().toString(36).slice(2)}.mp4`
        );
        fs.writeFileSync(tempFile, videoBuffer);

        await sock.sendMessage(
            chatId,
            {
                video: videoBuffer,
                mimetype: "video/mp4",
                fileName: "TRESFOR-XD_Facebook_Video.mp4",
                caption: '📥 Facebook Video'
            },
            { quoted: message }
        );

        scheduleTempCleanup(tempFile, 15000);
        tempFile = null;
    } catch (error) {
        cleanupTempFile(tempFile);
        tempFile = null;

        const status = error?.response?.status;
        console.error("[FACEBOOK] Error:", status || "N/A", error?.message || error);

        const detailLine = status === 500
            ? "𝐒𝐞𝐫𝐯𝐞𝐫 𝐞𝐫𝐫𝐨𝐫 (𝟓𝟎𝟎) 𝐰𝐡𝐢𝐥𝐞 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐭𝐡𝐢𝐬 𝐯𝐢𝐝𝐞𝐨."
            : "𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐯𝐢𝐝𝐞𝐨. 𝐓𝐫𝐲 𝐚𝐧𝐨𝐭𝐡𝐞𝐫 𝐥𝐢𝐧𝐤.";

        await safeSendMessage(
            sock,
            chatId,
            {
                text: formatFacebookBanner([
                    "❌ 𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐅𝐚𝐢𝐥𝐞𝐝",
                    detailLine
                ], "⚠️ 𝐅𝐁 𝐄𝐑𝐑𝐎𝐑")
            },
            { quoted: message }
        );
    }
}

module.exports = facebookCommand;
