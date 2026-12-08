/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/facebook.js
 * Description : Downloads Facebook videos using KnightBot API with retry on
 *               5xx/500 responses, fallback support, and TRESFOR-XD banner
 *               formatting.
 * ============================================================================ */

const axios = require("axios");
const fs = require("fs");
const path = require("path");
const os = require("os");
const settings = require("../settings");

const KNIGHT_BASE_URL = (settings?.knightApiBase || "https://knightbotapi.stream").replace(/\/+$/, "");
const API_TIMEOUT_MS = 120000;
const VIDEO_TIMEOUT_MS = 180000;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const RETRY_5XX_DELAY_MS = 1500;

function formatFacebookBanner(lines, headerTag = "📥 𝐅𝐀𝐂𝐄𝐁𝐎𝐎𝐊 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑") {
    const body = lines.map((line) => (line === "" ? "" : `✩ ${line}`)).join("\n");
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function cleanupTempFile(filePath) {
    if (!filePath) return;
    try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (_) {}
}

function getKnightApiKey() {
    return (
        settings?.knightApiKey ||
        settings?.apiKey ||
        process.env.KNIGHT_API_KEY ||
        "knight"
    );
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- Extract Valid Video URL From API Result ---
function extractVideoUrl(data) {
    if (typeof data === "string") {
        const trimmed = data.trim();
        return /^https?:\/\//i.test(trimmed) ? trimmed : null;
    }

    if (Array.isArray(data)) {
        for (const item of data) {
            const found = extractVideoUrl(item);
            if (found) return found;
        }
        return null;
    }

    if (data && typeof data === "object") {
        const preferredKeys = [
            "url",
            "download",
            "download_url",
            "video",
            "video_url",
            "videoUrl",
            "video_hd",
            "hd",
            "sd",
            "link",
            "media"
        ];

        for (const key of preferredKeys) {
            if (data[key] != null) {
                const found = extractVideoUrl(data[key]);
                if (found) return found;
            }
        }

        for (const value of Object.values(data)) {
            if (value && typeof value === "object") {
                const found = extractVideoUrl(value);
                if (found) return found;
            }
        }
    }

    return null;
}

// --- Query KnightBot API With 5xx Retry ---
async function requestKnightFacebook(facebookUrl) {
    const apiKey = getKnightApiKey();
    const candidates = [
        { endpoint: `${KNIGHT_BASE_URL}/api/download`, params: { apikey: apiKey, type: "mp4", url: facebookUrl } },
        { endpoint: `${KNIGHT_BASE_URL}/api/download/fb`, params: { apikey: apiKey, url: facebookUrl } },
        { endpoint: `${KNIGHT_BASE_URL}/api/facebook`, params: { apikey: apiKey, url: facebookUrl } }
    ];

    let lastError = null;

    for (const candidate of candidates) {
        const maxAttempts = 2;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                const response = await axios.get(candidate.endpoint, {
                    params: candidate.params,
                    responseType: "arraybuffer",
                    timeout: API_TIMEOUT_MS,
                    maxContentLength: MAX_VIDEO_BYTES,
                    maxBodyLength: MAX_VIDEO_BYTES,
                    headers: {
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                        "Accept": "application/json, */*"
                    }
                });

                const rawBuffer = Buffer.from(response.data);
                if (!rawBuffer.length) {
                    throw new Error("KnightBot API returned an empty response.");
                }

                const contentType = String(response.headers?.["content-type"] || "").toLowerCase();
                if (contentType.startsWith("video/") || contentType.includes("application/octet-stream")) {
                    return { directBuffer: rawBuffer, videoUrl: null };
                }

                const textBody = rawBuffer.toString("utf8").trim();
                let parsed = null;
                try {
                    parsed = JSON.parse(textBody);
                } catch (_) {
                    if (/^https?:\/\//i.test(textBody)) {
                        return { directBuffer: null, videoUrl: textBody };
                    }
                    throw new Error(`Unexpected response from ${candidate.endpoint}`);
                }

                if (parsed?.success === false || parsed?.status === false) {
                    throw new Error(
                        parsed?.message ||
                        parsed?.error ||
                        "KnightBot API could not retrieve this video."
                    );
                }

                const resultPayload = parsed?.result ?? parsed?.data ?? parsed;
                const extractedUrl = extractVideoUrl(resultPayload);

                if (extractedUrl) {
                    return { directBuffer: null, videoUrl: extractedUrl };
                }

                throw new Error(
                    parsed?.message ||
                    parsed?.error ||
                    "KnightBot API returned no valid video download URL."
                );
            } catch (err) {
                lastError = err;
                const status = err?.response?.status;
                if (status >= 500 && attempt < maxAttempts) {
                    await sleep(RETRY_5XX_DELAY_MS);
                    continue;
                }
                break;
            }
        }
    }

    throw lastError || new Error("Failed to reach KnightBot API.");
}

// --- Download Video Buffer With Fallback Headers ---
async function downloadVideoToBuffer(videoUrl) {
    const headerSets = [
        {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Accept": "*/*"
        },
        {
            "User-Agent": "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8"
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

            const buf = Buffer.from(videoResponse.data);
            if (!buf.length) {
                throw new Error("The downloaded video file is empty.");
            }

            const contentType = String(videoResponse.headers?.["content-type"] || "").toLowerCase();
            if (contentType.includes("text/html")) {
                throw new Error("The download link returned a webpage instead of a video.");
            }

            return buf;
        } catch (err) {
            lastErr = err;
        }
    }

    throw lastErr || new Error("Failed to download video from extracted URL.");
}

// --- Main Command Handler ---
async function facebookCommand(sock, chatId, message) {
    const botName = settings.botName || "𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃";
    let tempFile = null;

    try {
        if (!sock || !chatId || !message?.key) return;

        const text =
            message.message?.conversation ||
            message.message?.extendedTextMessage?.text ||
            message.message?.imageMessage?.caption ||
            "";

        const args = text.trim().split(/\s+/);
        const facebookUrl = (args[1] || "").trim();

        if (!facebookUrl) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatFacebookBanner([
                        "⚠️ 𝐋𝐢𝐧𝐤 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝",
                        "𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐯𝐢𝐝𝐞𝐨 𝐥𝐢𝐧𝐤.",
                        "𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐟𝐚𝐜𝐞𝐛𝐨𝐨𝐤 <𝐮𝐫𝐥>*"
                    ], "⚠️ 𝐅𝐁 𝐔𝐒𝐀𝐆𝐄")
                },
                { quoted: message }
            );
            return;
        }

        if (!/^https?:\/\//i.test(facebookUrl) || !/facebook\.com|fb\.watch/i.test(facebookUrl)) {
            await sock.sendMessage(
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

        await sock.sendMessage(
            chatId,
            {
                text: formatFacebookBanner([
                    "⏳ 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝𝐢𝐧𝐠...",
                    "𝐅𝐞𝐭𝐜𝐡𝐢𝐧𝐠 𝐲𝐨𝐮𝐫 𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐯𝐢𝐝𝐞𝐨 𝐯𝐢𝐚 𝐊𝐧𝐢𝐠𝐡𝐭𝐁𝐨𝐭 𝐀𝐏𝐈..."
                ], "📥 𝐅𝐀𝐂𝐄𝐁𝐎𝐎𝐊 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑")
            },
            { quoted: message }
        );

        const apiOutcome = await requestKnightFacebook(facebookUrl);
        let videoBuffer = apiOutcome.directBuffer;

        if (!videoBuffer) {
            console.log("[FACEBOOK] KnightBot Video URL:", apiOutcome.videoUrl);
            videoBuffer = await downloadVideoToBuffer(apiOutcome.videoUrl);
        }

        tempFile = path.join(
            os.tmpdir(),
            `tresfor_fb_${Date.now()}_${Math.random().toString(36).slice(2)}.mp4`
        );
        fs.writeFileSync(tempFile, videoBuffer);

        await sock.sendMessage(
            chatId,
            {
                video: fs.readFileSync(tempFile),
                mimetype: "video/mp4",
                fileName: "TRESFOR-XD_Facebook_Video.mp4",
                caption: formatFacebookBanner([
                    "📥 𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐕𝐢𝐝𝐞𝐨",
                    `𝐁𝐲 : ${botName}`
                ], "📥 𝐅𝐀𝐂𝐄𝐁𝐎𝐎𝐊 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑")
            },
            { quoted: message }
        );
    } catch (error) {
        const status = error?.response?.status;
        console.error("[FACEBOOK] Download error:", error?.message || error, "Status:", status || "N/A");
        try {
            const detailLine = status === 500
                ? "𝐊𝐧𝐢𝐠𝐡𝐭𝐁𝐨𝐭 𝐀𝐏𝐈 𝐫𝐞𝐭𝐮𝐫𝐧𝐞𝐝 𝐚𝐧 𝐢𝐧𝐭𝐞𝐫𝐧𝐚𝐥 𝐬𝐞𝐫𝐯𝐞𝐫 𝐞𝐫𝐫𝐨𝐫 (𝟓𝟎𝟎)."
                : (error?.message || "𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐧𝐨𝐭𝐡𝐞𝐫 𝐯𝐢𝐝𝐞𝐨 𝐥𝐢𝐧𝐤.");

            await sock.sendMessage(
                chatId,
                {
                    text: formatFacebookBanner([
                        "❌ 𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐅𝐚𝐢𝐥𝐞𝐝",
                        detailLine
                    ], "⚠️ 𝐅𝐁 𝐄𝐑𝐑𝐎𝐑")
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error("[FACEBOOK] Error reply failed:", sendErr?.message || sendErr);
        }
    } finally {
        cleanupTempFile(tempFile);
    }
}

module.exports = facebookCommand;
