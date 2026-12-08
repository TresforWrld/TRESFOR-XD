const { ttdl } = require("ruhend-scraper");
const axios = require("axios");

const processedMessages = new Set();

const AXIOS_DEFAULTS = {
    timeout: 20000,
    maxRedirects: 5,
    headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*"
    }
};

function formatTikTokBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join("\n");
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function detectVideoFormat(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 1024) {
        return null;
    }

    // Reject HTML or JSON error payloads disguised as binaries
    const headText = buffer.toString("utf8", 0, Math.min(256, buffer.length)).toLowerCase();
    if (
        headText.includes("<!doctype html") ||
        headText.includes("<html") ||
        headText.includes('"error"') ||
        headText.includes("access denied")
    ) {
        return null;
    }

    // ISO Base Media File Format (MP4 / M4V / MOV) has 'ftyp' at bytes 4..8
    const hasFtyp = buffer.length >= 8 && buffer.toString("ascii", 4, 8) === "ftyp";
    if (hasFtyp) {
        return { mimetype: "video/mp4", ext: "mp4" };
    }

    // Matroska / WebM EBML header
    const hexStart = buffer.toString("hex", 0, 4);
    if (hexStart === "1a45dfa3") {
        return { mimetype: "video/webm", ext: "webm" };
    }

    return null;
}

function extractFromSiputzx(data) {
    if (!data?.status || !data?.data) return null;
    const d = data.data;
    const videoUrl =
        (Array.isArray(d.urls) && d.urls.find((u) => typeof u === "string" && /^https?:\/\//i.test(u))) ||
        d.video_url ||
        d.url ||
        d.download_url ||
        null;

    if (!videoUrl) return null;

    return {
        videoUrl,
        audioUrl: d.music_url || d.audio_url || d.music || null,
        title: d.metadata?.title || d.title || "TikTok Video"
    };
}

function extractFromTikWM(data) {
    const d = data?.data;
    if (!d) return null;

    // Prefer standard play URL first (most compatible with WhatsApp H.264/AAC)
    const videoUrl = d.play || d.hdplay || d.wmplay || null;
    if (!videoUrl) return null;

    return {
        videoUrl,
        audioUrl: d.music || d.music_info?.play || null,
        title: d.title || "TikTok Video"
    };
}

function extractFromTiklyDown(data) {
    const result = data?.result || data?.data || data;
    if (!result || typeof result !== "object") return null;

    const videoUrl =
        result.video?.noWatermark ||
        result.video?.watermark ||
        result.play ||
        result.url ||
        null;

    if (!videoUrl) return null;

    return {
        videoUrl,
        audioUrl: result.music?.play_url || result.audio || null,
        title: result.title || "TikTok Video"
    };
}

async function resolveTikTokMedia(url) {
    // 1. TikWM API (usually serves clean MP4 streams)
    try {
        const res = await axios.post(
            "https://www.tikwm.com/api/",
            new URLSearchParams({ url, hd: "0" }).toString(),
            {
                ...AXIOS_DEFAULTS,
                headers: {
                    ...AXIOS_DEFAULTS.headers,
                    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"
                }
            }
        );
        const parsed = extractFromTikWM(res.data);
        if (parsed?.videoUrl) return { ...parsed, source: "𝐓𝐢𝐤𝐖𝐌" };
    } catch (err) {
        console.error(`[TIKTOK] TikWM failed: ${err.message}`);
    }

    // 2. Siputzx API
    try {
        const res = await axios.get(
            `https://api.siputzx.my.id/api/d/tiktok?url=${encodeURIComponent(url)}`,
            AXIOS_DEFAULTS
        );
        const parsed = extractFromSiputzx(res.data);
        if (parsed?.videoUrl) return { ...parsed, source: "𝐒𝐢𝐩𝐮𝐭𝐳𝐱" };
    } catch (err) {
        console.error(`[TIKTOK] Siputzx failed: ${err.message}`);
    }

    // 3. TiklyDown API
    try {
        const res = await axios.get(
            `https://api.tiklydown.eu.org/api/download?url=${encodeURIComponent(url)}`,
            AXIOS_DEFAULTS
        );
        const parsed = extractFromTiklyDown(res.data);
        if (parsed?.videoUrl) return { ...parsed, source: "𝐓𝐢𝐤𝐥𝐲𝐃𝐨𝐰𝐧" };
    } catch (err) {
        console.error(`[TIKTOK] TiklyDown failed: ${err.message}`);
    }

    return null;
}

async function sendVideoWithWhatsAppFallback(sock, chatId, message, videoBuffer, formatInfo, caption) {
    // Attempt 1: Standard WhatsApp video message
    try {
        await sock.sendMessage(chatId, {
            video: videoBuffer,
            mimetype: formatInfo.mimetype,
            fileName: `tiktok.${formatInfo.ext}`
        }, { quoted: message });

        await sock.sendMessage(chatId, { text: caption }, { quoted: message });
        return true;
    } catch (videoSendErr) {
        console.error(`[TIKTOK] Standard video send failed: ${videoSendErr.message}`);
    }

    // Attempt 2: Send as document so WhatsApp doesn't reject unusual MP4 atoms/codecs
    try {
        await sock.sendMessage(chatId, {
            document: videoBuffer,
            mimetype: formatInfo.mimetype,
            fileName: `tiktok.${formatInfo.ext}`,
            caption
        }, { quoted: message });
        return true;
    } catch (docSendErr) {
        console.error(`[TIKTOK] Document video fallback failed: ${docSendErr.message}`);
        return false;
    }
}

async function tiktokCommand(sock, chatId, message) {
    try {
        const msgId = message?.key?.id;
        if (msgId) {
            if (processedMessages.has(msgId)) return;
            processedMessages.add(msgId);
            setTimeout(() => processedMessages.delete(msgId), 5 * 60 * 1000);
        }

        const text =
            message.message?.conversation ||
            message.message?.extendedTextMessage?.text ||
            message.message?.imageMessage?.caption ||
            message.message?.videoMessage?.caption ||
            "";

        const url = text.trim().split(/\s+/).slice(1).join(" ").trim();

        if (!url) {
            return await sock.sendMessage(chatId, {
                text: formatTikTokBanner([
                    "𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐓𝐢𝐤𝐓𝐨𝐤 𝐥𝐢𝐧𝐤.",
                    "𝐄𝐱𝐚𝐦𝐩𝐥𝐞: .𝐭𝐭 𝐡𝐭𝐭𝐩𝐬://𝐯𝐦.𝐭𝐢𝐤𝐭𝐨𝐤.𝐜𝐨𝐦/..."
                ])
            }, { quoted: message });
        }

        const tiktokPatterns = [
            /^https?:\/\/(?:www\.)?tiktok\.com\//i,
            /^https?:\/\/(?:vm\.)?tiktok\.com\//i,
            /^https?:\/\/(?:vt\.)?tiktok\.com\//i,
            /^https?:\/\/(?:m\.)?tiktok\.com\//i
        ];

        if (!tiktokPatterns.some((pattern) => pattern.test(url))) {
            return await sock.sendMessage(chatId, {
                text: formatTikTokBanner([
                    "❌ 𝐓𝐡𝐚𝐭 𝐢𝐬 𝐧𝐨𝐭 𝐚 𝐯𝐚𝐥𝐢𝐝 𝐓𝐢𝐤𝐓𝐨𝐤 𝐥𝐢𝐧𝐤.",
                    "𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐯𝐚𝐥𝐢𝐝 𝐓𝐢𝐤𝐓𝐨𝐤 𝐯𝐢𝐝𝐞𝐨 𝐥𝐢𝐧𝐤."
                ])
            }, { quoted: message });
        }

        if (message?.key) {
            await sock.sendMessage(chatId, {
                react: { text: "🔄", key: message.key }
            });
        }

        const mediaInfo = await resolveTikTokMedia(url);

        if (mediaInfo?.videoUrl) {
            try {
                const videoResponse = await axios.get(mediaInfo.videoUrl, {
                    responseType: "arraybuffer",
                    timeout: 60000,
                    maxContentLength: 100 * 1024 * 1024,
                    maxBodyLength: 100 * 1024 * 1024,
                    headers: {
                        "User-Agent": AXIOS_DEFAULTS.headers["User-Agent"],
                        "Accept": "video/mp4,video/*,*/*;q=0.9",
                        "Referer": "https://www.tiktok.com/"
                    }
                });

                const videoBuffer = Buffer.from(videoResponse.data);
                const formatInfo = detectVideoFormat(videoBuffer);

                if (!formatInfo) {
                    throw new Error("Downloaded file is not a valid MP4 or WebM container");
                }

                const caption = formatTikTokBanner([
                    `𝐓𝐢𝐭𝐥𝐞   : ${mediaInfo.title || "𝐓𝐢𝐤𝐓𝐨𝐤 𝐕𝐢𝐝𝐞𝐨"}`,
                    `𝐒𝐨𝐮𝐫𝐜𝐞 : ${mediaInfo.source}`,
                    "𝐁𝐲     : 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃"
                ]);

                const sent = await sendVideoWithWhatsAppFallback(
                    sock,
                    chatId,
                    message,
                    videoBuffer,
                    formatInfo,
                    caption
                );

                if (!sent) {
                    throw new Error("WhatsApp rejected video delivery");
                }

                if (mediaInfo.audioUrl) {
                    try {
                        const audioResponse = await axios.get(mediaInfo.audioUrl, {
                            responseType: "arraybuffer",
                            timeout: 30000,
                            headers: {
                                "User-Agent": AXIOS_DEFAULTS.headers["User-Agent"],
                                "Referer": "https://www.tiktok.com/"
                            }
                        });
                        const audioBuffer = Buffer.from(audioResponse.data);
                        if (audioBuffer.length > 1024) {
                            await sock.sendMessage(chatId, {
                                audio: audioBuffer,
                                mimetype: "audio/mpeg",
                                fileName: "tiktok-audio.mp3"
                            }, { quoted: message });
                        }
                    } catch (audioError) {
                        console.error(`[TIKTOK] Audio download failed: ${audioError.message}`);
                    }
                }

                return;
            } catch (downloadError) {
                console.error(`[TIKTOK] Buffer delivery failed: ${downloadError.message}`);
            }
        }

        // Fallback to ruhend-scraper ttdl
        try {
            const downloadData = await ttdl(url);
            const items = downloadData?.data || [];
            if (Array.isArray(items) && items.length > 0) {
                for (let i = 0; i < Math.min(20, items.length); i++) {
                    const media = items[i];
                    if (!media?.url) continue;
                    const isVideo = /\.(mp4|mov|avi|mkv|webm)$/i.test(media.url) || media.type === "video";
                    if (isVideo) {
                        await sock.sendMessage(chatId, {
                            video: { url: media.url },
                            mimetype: "video/mp4",
                            caption: formatTikTokBanner([
                                "𝐓𝐢𝐭𝐥𝐞 : 𝐓𝐢𝐤𝐓𝐨𝐤 𝐕𝐢𝐝𝐞𝐨",
                                "𝐁𝐲    : 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃"
                            ])
                        }, { quoted: message });
                    } else {
                        await sock.sendMessage(chatId, {
                            image: { url: media.url },
                            caption: formatTikTokBanner([
                                "𝐓𝐢𝐭𝐥𝐞 : 𝐓𝐢𝐤𝐓𝐨𝐤 𝐌𝐞𝐝𝐢𝐚",
                                "𝐁𝐲    : 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃"
                            ])
                        }, { quoted: message });
                    }
                }
                return;
            }
        } catch (ttdlError) {
            console.error(`[TIKTOK] ttdl fallback failed: ${ttdlError.message}`);
        }

        return await sock.sendMessage(chatId, {
            text: formatTikTokBanner([
                "❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐓𝐢𝐤𝐓𝐨𝐤 𝐯𝐢𝐝𝐞𝐨.",
                "𝐀𝐥𝐥 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐦𝐞𝐭𝐡𝐨𝐝𝐬 𝐟𝐚𝐢𝐥𝐞𝐝."
            ])
        }, { quoted: message });
    } catch (error) {
        console.error("[TIKTOK] Command Error:", error);
        await sock.sendMessage(chatId, {
            text: formatTikTokBanner([
                "❌ 𝐀𝐧 𝐞𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝 𝐰𝐡𝐢𝐥𝐞 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐭𝐡𝐞 𝐓𝐢𝐤𝐓𝐨𝐤 𝐥𝐢𝐧𝐤."
            ])
        }, { quoted: message });
    }
}

module.exports = tiktokCommand;
