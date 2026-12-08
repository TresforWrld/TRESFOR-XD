const axios = require("axios");
const fs = require("fs");
const path = require("path");
const os = require("os");

async function facebookCommand(sock, chatId, message) {
    let tempFile = null;

    try {
        const text =
            message.message?.conversation ||
            message.message?.extendedTextMessage?.text ||
            "";

        const args = text.trim().split(/\s+/);
        const facebookUrl = args[1];

        if (!facebookUrl) {
            return await sock.sendMessage(chatId, {
                text: "❌ Please provide a Facebook video link.\n\nExample: .facebook https://facebook.com/..."
            }, { quoted: message });
        }

        if (!/facebook\.com|fb\.watch/i.test(facebookUrl)) {
            return await sock.sendMessage(chatId, {
                text: "❌ Please provide a valid Facebook video URL."
            }, { quoted: message });
        }

        await sock.sendMessage(chatId, {
            text: "⏳ Downloading Facebook video..."
        }, { quoted: message });

        // Universal downloader API
        const apiUrl = "https://knightbotapi.stream/api/download";

        const response = await axios.get(apiUrl, {
            params: {
                apikey: "knight",
                type: "mp4",
                url: facebookUrl
            },
            timeout: 120000
        });

        const { success, result } = response.data;

        if (!success || !result) {
            throw new Error(
                response.data?.message ||
                response.data?.error ||
                "The API could not retrieve this video."
            );
        }

        // Extract video URL from possible response formats
        function extractVideoUrl(data) {
            if (typeof data === "string") {
                return data;
            }

            if (Array.isArray(data)) {
                for (const item of data) {
                    const found = extractVideoUrl(item);
                    if (found) return found;
                }
            }

            if (typeof data === "object" && data !== null) {
                const possibleKeys = [
                    "url",
                    "download",
                    "download_url",
                    "video",
                    "video_url",
                    "videoUrl",
                    "video_hd",
                    "hd",
                    "link"
                ];

                for (const key of possibleKeys) {
                    if (data[key]) {
                        const found = extractVideoUrl(data[key]);
                        if (found) return found;
                    }
                }

                for (const value of Object.values(data)) {
                    if (typeof value === "object") {
                        const found = extractVideoUrl(value);
                        if (found) return found;
                    }
                }
            }

            return null;
        }

        const videoUrl = extractVideoUrl(result);

        if (!videoUrl || !/^https?:\/\//i.test(videoUrl)) {
            console.log("[FACEBOOK] API RESULT:", JSON.stringify(result, null, 2));
            throw new Error("The API returned no valid video download URL.");
        }

        console.log("[FACEBOOK] Video URL:", videoUrl);

        // Download video
        const videoResponse = await axios.get(videoUrl, {
            responseType: "arraybuffer",
            timeout: 180000,
            maxContentLength: 200 * 1024 * 1024,
            headers: {
                "User-Agent": "Mozilla/5.0",
                "Accept": "*/*"
            }
        });

        const videoBuffer = Buffer.from(videoResponse.data);

        if (!videoBuffer.length) {
            throw new Error("The downloaded video file is empty.");
        }

        const contentType = videoResponse.headers["content-type"] || "";

        if (contentType.includes("text/html")) {
            throw new Error("The download link returned a webpage instead of a video.");
        }

        // Save temporary video
        tempFile = path.join(
            os.tmpdir(),
            `facebook_${Date.now()}.mp4`
        );

        fs.writeFileSync(tempFile, videoBuffer);

        // Send video to WhatsApp
        await sock.sendMessage(chatId, {
            video: fs.readFileSync(tempFile),
            mimetype: "video/mp4",
            fileName: "TRESFOR-XD_Facebook_Video.mp4",
            caption: "╭━━〔 *TRESFOR-XD* 〕━━╮\n┃\n┃  📥 Facebook Video\n┃  ⚡ Powered by ANICADE™ Tech\n┃\n╰━━━━━━━━━━━━━━━━━━╯"
        }, { quoted: message });

    } catch (error) {
        console.error("[FACEBOOK DOWNLOADER ERROR]", {
            message: error.message,
            status: error.response?.status,
            response: error.response?.data
        });

        await sock.sendMessage(chatId, {
            text: `❌ *Facebook Download Failed*\n\n${error.message}\n\nPlease try another video link.`
        }, { quoted: message });

    } finally {
        if (tempFile && fs.existsSync(tempFile)) {
            fs.unlinkSync(tempFile);
        }
    }
}

module.exports = facebookCommand;