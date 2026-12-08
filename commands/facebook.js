/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/facebook.js
 * Description : Downloads Facebook videos via API and sends them to WhatsApp
 *               in TRESFOR-XD banner style with safe temp cleanup.
 * ============================================================================ */

const axios = require("axios");
const fs = require("fs");
const path = require("path");
const os = require("os");
const settings = require("../settings");

const DOWNLOAD_API_URL = "https://knightbotapi.stream/api/download";
const API_TIMEOUT_MS = 120000;
const VIDEO_TIMEOUT_MS = 180000;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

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
            "link"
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

        const response = await axios.get(DOWNLOAD_API_URL, {
            params: {
                apikey: "knight",
                type: "mp4",
                url: facebookUrl
            },
            timeout: API_TIMEOUT_MS
        });

        const payload = response?.data || {};
        const success = payload.success !== false;
        const result = payload.result ?? payload.data ?? payload;

        if (!success || !result) {
            throw new Error(
                payload.message ||
                payload.error ||
                "The API could not retrieve this video."
            );
        }

        const videoUrl = extractVideoUrl(result);
        if (!videoUrl) {
            console.log("[FACEBOOK] Unrecognized API result structure");
            throw new Error("The API returned no valid video download URL.");
        }

        console.log("[FACEBOOK] Video URL:", videoUrl);

        const videoResponse = await axios.get(videoUrl, {
            responseType: "arraybuffer",
            timeout: VIDEO_TIMEOUT_MS,
            maxContentLength: MAX_VIDEO_BYTES,
            maxBodyLength: MAX_VIDEO_BYTES,
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Accept": "*/*"
            }
        });

        const videoBuffer = Buffer.from(videoResponse.data);
        if (!videoBuffer.length) {
            throw new Error("The downloaded video file is empty.");
        }

        const contentType = String(videoResponse.headers?.["content-type"] || "").toLowerCase();
        if (contentType.includes("text/html")) {
            throw new Error("The download link returned a webpage instead of a video.");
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
        console.error("[FACEBOOK] Download error:", error?.message || error, "Status:", error?.response?.status || "N/A");
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatFacebookBanner([
                        "❌ 𝐅𝐚𝐜𝐞𝐛𝐨𝐨𝐤 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐅𝐚𝐢𝐥𝐞𝐝",
                        error?.message || "𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐧𝐨𝐭𝐡𝐞𝐫 𝐯𝐢𝐝𝐞𝐨 𝐥𝐢𝐧𝐤."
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
