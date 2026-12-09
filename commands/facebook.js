/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/facebook.js
 * Description : Downloads Facebook videos and sends them to WhatsApp in
 *               TRESFOR-XD banner style without exposing third-party sources.
 * ============================================================================ */

const axios = require("axios");
const fs = require("fs");
const path = require("path");
const os = require("os");
const settings = require("../settings");

const SERVICE_BASE_URL = (settings?.knightApiBase || "https://knightbotapi.stream").replace(/\/+$/, "");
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

function getServiceApiKey() {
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

// --- Extract Downloadable MP4 Link From Response Result ---
function extractDownloadUrl(data) {
    if (typeof data === "string") {
        const trimmed = data.trim();
        if (!/^https?:\/\//i.test(trimmed)) return null;
        if (/^https?:\/\/(?:www\.|m\.|web\.)?facebook\.com\//i.test(trimmed)) return null;
        return trimmed;
    }

    if (Array.isArray(data)) {
        for (const item of data) {
            const found = extractDownloadUrl(item);
            if (found) return found;
        }
        return null;
    }

    if (data && typeof data === "object") {
        const preferredKeys = [
            "download",
            "dl_url",
            "dl",
            "download_url",
            "video_url",
            "videoUrl",
            "video_hd",
            "hd",
            "sd",
            "video",
            "link",
            "media",
            "url"
        ];

        for (const key of preferredKeys) {
            if (data[key] != null) {
                const found = extractDownloadUrl(data[key]);
                if (found) return found;
            }
        }

        for (const value of Object.values(data)) {
            if (value && typeof value === "object") {
                const found = extractDownloadUrl(value);
                if (found) return found;
            }
        }
    }

    return null;
}

// --- Request Facebook Media With Endpoint Fallback on 5xx ---
async function requestFacebookMedia(facebookUrl) {
    const apiKey = getServiceApiKey();
    const encKey = encodeURIComponent(apiKey);
    const encUrl = encodeURIComponent(facebookUrl);

    const endpoints = [
        `${SERVICE_BASE_URL}/api/download/facebook?apikey=${encKey}&url=${encUrl}`,
        `${SERVICE_BASE_URL}/api/download?apikey=${encKey}&type=mp4&url=${encUrl}`
    ];

    let lastError = null;

    for (const requestUrl of endpoints) {
        const maxAttempts = 2;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                const response = await axios.get(requestUrl, {
                    responseType: "arraybuffer",
                    timeout: API_TIMEOUT_MS,
                    maxContentLength: MAX_VIDEO_BYTES,
                    maxBodyLength: MAX_VIDEO_BYTES,
                    headers: {
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
                        "Accept": "application/json, text/plain, */*"
                    }
                });

                const rawBuffer = Buffer.from(response.data);
                if (!rawBuffer.length) {
                    throw new Error("Empty response received.");
                }

                const contentType = String(response.headers?.["content-type"] || "").toLowerCase();
                if (contentType.startsWith("video/") || contentType.includes("application/octet-stream")) {
                    return { directBuffer: rawBuffer, downloadUrl: null };
                }

                const textBody = rawBuffer.toString("utf8").trim();
                let parsed = null;
                try {
                    parsed = JSON.parse(textBody);
                } catch (_) {
                    const plainUrl = extractDownloadUrl(textBody);
                    if (plainUrl) {
                        return { directBuffer: null, downloadUrl: plainUrl };
                    }
                    throw new Error("Invalid response format.");
                }

                if (parsed?.success === false || parsed?.status === false) {
                    throw new Error("Could not retrieve this video.");
                }

                const resultPayload = parsed?.result ?? parsed?.data ?? parsed;
                const extractedUrl = extractDownloadUrl(resultPayload);

                if (extractedUrl) {
                    return { directBuffer: null, downloadUrl: extractedUrl };
                }

                throw new Error("No downloadable video found.");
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

    throw lastError || new Error("Failed to fetch video.");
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
                throw new Error("Downloaded video file is empty.");
            }

            const contentType = String(videoResponse.headers?.["content-type"] || "").toLowerCase();
            if (contentType.includes("text/html")) {
                throw new Error("Download target returned HTML instead of video.");
            }

            return buf;
        } catch (err) {
            lastErr = err;
        }
    }

    throw lastErr || new Error("Failed to download video.");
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
                    "𝐅𝐞𝐭𝐜𝐡𝐢𝐧𝐠 𝐲𝐨𝐮𝐫 𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐯𝐢𝐝𝐞𝐨, 𝐩𝐥𝐞𝐚𝐬𝐞 𝐰𝐚𝐢𝐭."
                ], "📥 𝐅𝐀𝐂𝐄𝐁𝐎𝐎𝐊 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑")
            },
            { quoted: message }
        );

        const mediaOutcome = await requestFacebookMedia(facebookUrl);
        let videoBuffer = mediaOutcome.directBuffer;

        if (!videoBuffer) {
            videoBuffer = await downloadVideoToBuffer(mediaOutcome.downloadUrl);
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
        console.error("[FACEBOOK] Error status:", status || "N/A");
        try {
            const detailLine = status === 500
                ? "𝐒𝐞𝐫𝐯𝐞𝐫 𝐞𝐫𝐫𝐨𝐫 (𝟓𝟎𝟎) 𝐰𝐡𝐢𝐥𝐞 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐭𝐡𝐢𝐬 𝐯𝐢𝐝𝐞𝐨."
                : "𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐯𝐢𝐝𝐞𝐨. 𝐓𝐫𝐲 𝐚𝐧𝐨𝐭𝐡𝐞𝐫 𝐥𝐢𝐧𝐤.";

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
            console.error("[FACEBOOK] Reply error status:", sendErr?.response?.status || "N/A");
        }
    } finally {
        cleanupTempFile(tempFile);
    }
}

module.exports = facebookCommand;
