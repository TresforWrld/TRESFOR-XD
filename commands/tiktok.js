const { ttdl } = require("ruhend-scraper");
const axios = require("axios");
const {
    getMessageText: getText,
    extractUrl,
    getChoice,
    sendOptionMenu
} = require("../lib/downloadOptions");

const processedMessages = new Set();
const pendingTikTokSelections = new Map();

const SELECTION_TTL_MS = 3 * 60 * 1000;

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

function getMessageText(message) {
    return getText(message);
}

function getSenderId(message) {
    return message?.key?.participant || message?.participant || message?.key?.remoteJid || "";
}

function getQuotedStanzaId(message) {
    const m = message?.message || {};
    return (
        m?.extendedTextMessage?.contextInfo?.stanzaId ||
        m?.imageMessage?.contextInfo?.stanzaId ||
        m?.videoMessage?.contextInfo?.stanzaId ||
        m?.documentMessage?.contextInfo?.stanzaId ||
        m?.buttonsResponseMessage?.contextInfo?.stanzaId ||
        m?.templateButtonReplyMessage?.contextInfo?.stanzaId ||
        null
    );
}

function detectVideoFormat(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 1024) {
        return null;
    }

    const headText = buffer.toString("utf8", 0, Math.min(256, buffer.length)).toLowerCase();
    if (
        headText.includes("<!doctype html") ||
        headText.includes("<html") ||
        headText.includes('"error"') ||
        headText.includes("access denied")
    ) {
        return null;
    }

    // MP4 / ISO Base Media File Format has 'ftyp' at bytes 4..8
    const hasFtyp = buffer.length >= 8 && buffer.toString("ascii", 4, 8) === "ftyp";
    if (hasFtyp) {
        return { mimetype: "video/mp4", ext: "mp4" };
    }

    // WebM EBML header
    const hexStart = buffer.toString("hex", 0, 4);
    if (hexStart === "1a45dfa3") {
        return { mimetype: "video/webm", ext: "webm" };
    }

    return null;
}

function extractFromTikWM(data) {
    const d = data?.data;
    if (!d) return null;

    const videoUrl = d.play || d.hdplay || d.wmplay || null;
    if (!videoUrl) return null;

    return {
        videoUrl,
        audioUrl: d.music || d.music_info?.play || null,
        coverUrl: d.cover || d.origin_cover || d.ai_dynamic_cover || null,
        title: d.title || "TikTok Video",
        source: "𝐓𝐢𝐤𝐖𝐌"
    };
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
        coverUrl: d.cover || d.thumbnail || d.metadata?.cover || null,
        title: d.metadata?.title || d.title || "TikTok Video",
        source: "𝐒𝐢𝐩𝐮𝐭𝐳𝐱"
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
        coverUrl: result.cover || result.thumbnail || result.video?.cover || null,
        title: result.title || "TikTok Video",
        source: "𝐓𝐢𝐤𝐥𝐲𝐃𝐨𝐰𝐧"
    };
}

function extractFromEmmyAio(data) {
    const result = data?.result || data?.data || null;
    const medias = Array.isArray(result?.medias) ? result.medias : [];
    if (!medias.length) return null;

    const isAudio = (m) => /audio|mp3|m4a/i.test(String(m?.type || m?.ext || m?.extension || m?.mimeType || ""));
    const video = medias
        .filter((m) => m?.url && !isAudio(m))
        .sort((a, b) => (b.data_size || 0) - (a.data_size || 0))[0];
    if (!video?.url) return null;
    const audio = medias.find((m) => m?.url && isAudio(m));

    return {
        videoUrl: video.url,
        audioUrl: audio?.url || null,
        coverUrl: result.thumbnail || result.cover || null,
        title: result.title || "TikTok Video",
        source: "𝐄𝐦𝐦𝐲𝐀𝐈𝐎"
    };
}

async function resolveTikTokMedia(url) {
    // 1. TikWM API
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
        if (parsed?.videoUrl) return parsed;
    } catch (err) {
        console.error(`[TIKTOK] TikWM failed: ${err.message}`);
    }

    // 2. Emmy AIO API (verified working 2026-12-28; Siputzx/TiklyDown were down)
    try {
        const res = await axios.get(
            `https://apis.emmyhenztech.name.ng/api/aio-rapidapi?url=${encodeURIComponent(url)}`,
            AXIOS_DEFAULTS
        );
        const parsed = extractFromEmmyAio(res.data);
        if (parsed?.videoUrl) return parsed;
    } catch (err) {
        console.error(`[TIKTOK] EmmyAIO failed: ${err.message}`);
    }

    // 3. Siputzx API
    try {
        const res = await axios.get(
            `https://api.siputzx.my.id/api/d/tiktok?url=${encodeURIComponent(url)}`,
            AXIOS_DEFAULTS
        );
        const parsed = extractFromSiputzx(res.data);
        if (parsed?.videoUrl) return parsed;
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
        if (parsed?.videoUrl) return parsed;
    } catch (err) {
        console.error(`[TIKTOK] TiklyDown failed: ${err.message}`);
    }

    // 4. ruhend-scraper fallback
    try {
        const downloadData = await ttdl(url);
        const items = downloadData?.data || [];
        if (Array.isArray(items) && items.length > 0) {
            const firstVideo = items.find(
                (item) => item?.url && (/\.(mp4|mov|avi|mkv|webm)$/i.test(item.url) || item.type === "video")
            );
            const firstImage = items.find((item) => item?.url);
            if (firstVideo?.url) {
                return {
                    videoUrl: firstVideo.url,
                    audioUrl: null,
                    coverUrl: firstImage?.url || null,
                    title: downloadData?.title || "TikTok Video",
                    source: "𝐓𝐓𝐃𝐋"
                };
            }
        }
    } catch (err) {
        console.error(`[TIKTOK] ttdl failed: ${err.message}`);
    }

    return null;
}

async function downloadBuffer(url, timeout = 60000, maxBytes = 100 * 1024 * 1024) {
    const response = await axios.get(url, {
        responseType: "arraybuffer",
        timeout,
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        headers: {
            "User-Agent": AXIOS_DEFAULTS.headers["User-Agent"],
            "Accept": "*/*",
            "Referer": "https://www.tiktok.com/"
        }
    });
    return Buffer.from(response.data);
}

function getSelectionKey(chatId, senderId) {
    return `${chatId}::${senderId || "default"}`;
}

function pruneExpiredSelections() {
    const now = Date.now();
    for (const [key, entry] of pendingTikTokSelections.entries()) {
        if (now - entry.createdAt > SELECTION_TTL_MS) {
            pendingTikTokSelections.delete(key);
        }
    }
}

async function handleTikTokReply(sock, chatId, message) {
    pruneExpiredSelections();

    const body = getChoice(message, "tt");
    if (!["1", "2", "3"].includes(body)) {
        return false;
    }

    const senderId = getSenderId(message);
    const quotedStanzaId = getQuotedStanzaId(message);

    const exactKey = getSelectionKey(chatId, senderId);
    let matchedKey = null;
    let selection = null;

    // 1. Exact chat + sender match
    if (pendingTikTokSelections.has(exactKey)) {
        matchedKey = exactKey;
        selection = pendingTikTokSelections.get(exactKey);
    }

    // 2. Quoted menu message ID match in the same chat
    if (!selection && quotedStanzaId) {
        for (const [entryKey, entryVal] of pendingTikTokSelections.entries()) {
            if (entryKey.startsWith(`${chatId}::`) && entryVal.menuMessageId === quotedStanzaId) {
                matchedKey = entryKey;
                selection = entryVal;
                break;
            }
        }
    }

    // 3. Direct chat override: latest active TikTok menu in this chat (handles LID/JID changes or unquoted replies)
    if (!selection) {
        let latestEntry = null;
        for (const [entryKey, entryVal] of pendingTikTokSelections.entries()) {
            if (entryKey.startsWith(`${chatId}::`)) {
                if (!latestEntry || entryVal.createdAt > latestEntry.entryVal.createdAt) {
                    latestEntry = { entryKey, entryVal };
                }
            }
        }
        if (latestEntry) {
            matchedKey = latestEntry.entryKey;
            selection = latestEntry.entryVal;
        }
    }

    if (!selection) {
        return false;
    }

    if (matchedKey) {
        pendingTikTokSelections.delete(matchedKey);
    }

    const { mediaInfo } = selection;
    const caption = formatTikTokBanner([
        `𝐓𝐢𝐭𝐥𝐞   : ${mediaInfo.title || "𝐓𝐢𝐤𝐓𝐨𝐤 𝐕𝐢𝐝𝐞𝐨"}`,
        `𝐒𝐨𝐮𝐫𝐜𝐞 : ${mediaInfo.source}`,
        "𝐁𝐲     : 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃"
    ]);

    if (message?.key) {
        await sock.sendMessage(chatId, {
            react: { text: "⏳", key: message.key }
        });
    }

    try {
        if (body === "1") {
            const videoBuffer = await downloadBuffer(mediaInfo.videoUrl, 60000);
            const formatInfo = detectVideoFormat(videoBuffer);
            if (!formatInfo) {
                throw new Error("Downloaded video is not a valid MP4 or WebM container");
            }

            await sock.sendMessage(chatId, {
                video: videoBuffer,
                mimetype: formatInfo.mimetype,
                fileName: `tiktok.${formatInfo.ext}`,
                caption
            }, { quoted: message });

            return true;
        }

        if (body === "2") {
            if (!mediaInfo.audioUrl) {
                await sock.sendMessage(chatId, {
                    text: formatTikTokBanner([
                        "❌ 𝐍𝐨 𝐚𝐮𝐝𝐢𝐨 𝐭𝐫𝐚𝐜𝐤 𝐟𝐨𝐮𝐧𝐝 𝐟𝐨𝐫 𝐭𝐡𝐢𝐬 𝐓𝐢𝐤𝐓𝐨𝐤."
                    ])
                }, { quoted: message });
                return true;
            }

            const audioBuffer = await downloadBuffer(mediaInfo.audioUrl, 30000, 30 * 1024 * 1024);
            if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length < 1024) {
                throw new Error("Downloaded audio buffer is empty or invalid");
            }

            await sock.sendMessage(chatId, {
                audio: audioBuffer,
                mimetype: "audio/mpeg",
                fileName: "tiktok-audio.mp3"
            }, { quoted: message });

            return true;
        }

        if (body === "3") {
            const videoBuffer = await downloadBuffer(mediaInfo.videoUrl, 60000);
            const formatInfo = detectVideoFormat(videoBuffer);
            if (!formatInfo) {
                throw new Error("Downloaded file is not a valid MP4 or WebM container");
            }

            await sock.sendMessage(chatId, {
                document: videoBuffer,
                mimetype: formatInfo.mimetype,
                fileName: `tiktok.${formatInfo.ext}`,
                caption
            }, { quoted: message });

            return true;
        }
    } catch (err) {
        console.error(`[TIKTOK] Selection ${body} failed: ${err.message}`);
        await sock.sendMessage(chatId, {
            text: formatTikTokBanner([
                "❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐬𝐞𝐧𝐝 𝐬𝐞𝐥𝐞𝐜𝐭𝐞𝐝 𝐓𝐢𝐤𝐓𝐨𝐤 𝐦𝐞𝐝𝐢𝐚.",
                "𝐓𝐫𝐲 𝐫𝐮𝐧𝐧𝐢𝐧𝐠 𝐭𝐡𝐞 𝐓𝐢𝐤𝐓𝐨𝐤 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐚𝐠𝐚𝐢𝐧."
            ])
        }, { quoted: message });
        return true;
    }

    return false;
}

async function tiktokCommand(sock, chatId, message) {
    try {
        const msgId = message?.key?.id;
        if (msgId) {
            if (processedMessages.has(msgId)) return;
            processedMessages.add(msgId);
            setTimeout(() => processedMessages.delete(msgId), 5 * 60 * 1000);
        }

        // Tapped option or typed 1/2/3 for an active TikTok menu
        if (["1", "2", "3"].includes(getChoice(message, "tt"))) {
            const handled = await handleTikTokReply(sock, chatId, message);
            if (handled) return;
        }

        // ".tt <link>" and replying ".tt" to a link both work
        const url = extractUrl(message, /tiktok\.com/i);

        if (!url) {
            return await sock.sendMessage(chatId, {
                text: formatTikTokBanner([
                    "𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐓𝐢𝐤𝐓𝐨𝐤 𝐥𝐢𝐧𝐤.",
                    "𝐄𝐱𝐚𝐦𝐩𝐥𝐞: .𝐭𝐭 <𝐥𝐢𝐧𝐤>",
                    "𝐎𝐫 𝐫𝐞𝐩𝐥𝐲 .𝐭𝐭 𝐭𝐨 𝐚 𝐥𝐢𝐧𝐤."
                ])
            }, { quoted: message });
        }

        if (!/^https?:\/\/(?:[a-z0-9-]+\.)?tiktok\.com\//i.test(url)) {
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
        if (!mediaInfo?.videoUrl) {
            return await sock.sendMessage(chatId, {
                text: formatTikTokBanner([
                    "❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐟𝐞𝐭𝐜𝐡 𝐓𝐢𝐤𝐓𝐨𝐤 𝐦𝐞𝐝𝐢𝐚.",
                    "𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐰𝐢𝐭𝐡 𝐚 𝐝𝐢𝐟𝐟𝐞𝐫𝐞𝐧𝐭 𝐥𝐢𝐧𝐤."
                ])
            }, { quoted: message });
        }

        let coverBuffer = null;
        if (mediaInfo.coverUrl) {
            try {
                const buf = await downloadBuffer(mediaInfo.coverUrl, 20000, 10 * 1024 * 1024);
                if (Buffer.isBuffer(buf) && buf.length > 512) coverBuffer = buf;
            } catch (_) {}
        }

        const sentMenu = await sendOptionMenu(sock, chatId, {
            image: coverBuffer,
            text: [
                "🎬 TikTok Download",
                `Title : ${mediaInfo.title || "TikTok Video"}`,
                "Tap an option below:"
            ].join("\n"),
            options: [
                { id: "tt:1", title: "🎬 Video MP4" },
                { id: "tt:2", title: "🎵 Audio MP3" },
                { id: "tt:3", title: "📁 MP4 Document" }
            ],
            quoted: message
        });

        const senderId = getSenderId(message);
        const key = getSelectionKey(chatId, senderId);
        pendingTikTokSelections.set(key, {
            mediaInfo,
            menuMessageId: sentMenu?.key?.id || null,
            createdAt: Date.now()
        });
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
module.exports.handleTikTokReply = handleTikTokReply;
