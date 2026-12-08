const axios = require('axios');
const settings = require('../settings');

function formatSoraBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function extractMessageText(message) {
    const msg = message?.message || {};
    return String(
        msg.conversation ||
        msg.extendedTextMessage?.text ||
        msg.imageMessage?.caption ||
        msg.videoMessage?.caption ||
        ''
    ).trim();
}

function extractQuotedText(message) {
    const msg = message?.message || {};
    const contexts = [
        msg.extendedTextMessage?.contextInfo,
        msg.imageMessage?.contextInfo,
        msg.videoMessage?.contextInfo,
        msg.documentMessage?.contextInfo
    ].filter(Boolean);

    for (const ctx of contexts) {
        const q = ctx?.quotedMessage;
        if (!q) continue;
        const text =
            q.conversation ||
            q.extendedTextMessage?.text ||
            q.imageMessage?.caption ||
            q.videoMessage?.caption ||
            '';
        if (String(text).trim()) {
            return String(text).trim();
        }
    }

    return '';
}

function resolveVideoUrl(data) {
    if (!data) return '';
    if (typeof data === 'string') return data.trim();
    const candidate =
        data.videoUrl ||
        data.video_url ||
        data.video ||
        data.url ||
        data.download ||
        data.result?.videoUrl ||
        data.result?.video_url ||
        data.result?.video ||
        data.result?.url ||
        data.result?.download ||
        (typeof data.result === 'string' ? data.result : '') ||
        data.data?.videoUrl ||
        data.data?.video_url ||
        data.data?.video ||
        data.data?.url ||
        data.data?.download ||
        '';
    return String(candidate || '').trim();
}

async function soraCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message) return;

        const rawText = extractMessageText(message);
        const used = rawText ? rawText.split(/\s+/)[0] : '.sora';
        const args = rawText.slice(used.length).trim();
        const quotedText = extractQuotedText(message);
        const input = (args || quotedText).trim();

        if (!input) {
            await sock.sendMessage(chatId, {
                text: formatSoraBanner([
                    '⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐬𝐨𝐫𝐚 <𝐩𝐫𝐨𝐦𝐩𝐭>*',
                    '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐬𝐨𝐫𝐚 𝐚𝐧𝐢𝐦𝐞 𝐠𝐢𝐫𝐥 𝐰𝐢𝐭𝐡 𝐬𝐡𝐨𝐫𝐭 𝐛𝐥𝐮𝐞 𝐡𝐚𝐢𝐫*',
                    '𝐎𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐭𝐞𝐱𝐭 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐰𝐢𝐭𝐡 *.𝐬𝐨𝐫𝐚*'
                ])
            }, { quoted: message });
            return;
        }

        const apiUrl = `https://okatsu-rolezapiiz.vercel.app/ai/txt2video?text=${encodeURIComponent(input)}`;
        const { data } = await axios.get(apiUrl, {
            timeout: 60000,
            headers: { 'user-agent': 'Mozilla/5.0' }
        });

        const videoUrl = resolveVideoUrl(data);
        if (!videoUrl || !videoUrl.startsWith('http')) {
            throw new Error(`No valid videoUrl in API response: ${JSON.stringify(data)?.slice(0, 200)}`);
        }

        const captionBanner = formatSoraBanner([
            '🎬 𝐒𝐨𝐫𝐚 𝐕𝐢𝐝𝐞𝐨 𝐆𝐞𝐧𝐞𝐫𝐚𝐭𝐨𝐫',
            `𝐏𝐫𝐨𝐦𝐩𝐭 : ${input}`
        ]);

        try {
            await sock.sendMessage(chatId, {
                video: { url: videoUrl },
                mimetype: 'video/mp4',
                caption: captionBanner,
                contextInfo: {
                    forwardingScore: 1,
                    isForwarded: true,
                    forwardedNewsletterMessageInfo: {
                        newsletterJid: '',
                        newsletterName: botName,
                        serverMessageId: -1
                    }
                }
            }, { quoted: message });
        } catch (urlSendErr) {
            console.warn('[SORA] direct URL video send failed, retrying via buffer:', urlSendErr?.message || urlSendErr);
            const videoRes = await axios.get(videoUrl, {
                responseType: 'arraybuffer',
                timeout: 90000,
                headers: { 'user-agent': 'Mozilla/5.0' }
            });
            const videoBuffer = Buffer.from(videoRes.data);
            const contentType = String(videoRes.headers['content-type'] || '').toLowerCase();
            if (!videoBuffer.length || contentType.includes('text/html')) {
                throw new Error(`Downloaded video invalid (content-type: ${contentType || 'unknown'})`);
            }

            await sock.sendMessage(chatId, {
                video: videoBuffer,
                mimetype: contentType.includes('video/') ? contentType.split(';')[0] : 'video/mp4',
                caption: captionBanner,
                contextInfo: {
                    forwardingScore: 1,
                    isForwarded: true,
                    forwardedNewsletterMessageInfo: {
                        newsletterJid: '',
                        newsletterName: botName,
                        serverMessageId: -1
                    }
                }
            }, { quoted: message });
        }
    } catch (error) {
        console.error('[SORA] error:', error?.response?.status || '', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatSoraBanner([
                    '❌ 𝐕𝐢𝐝𝐞𝐨 𝐆𝐞𝐧𝐞𝐫𝐚𝐭𝐢𝐨𝐧 𝐄𝐫𝐫𝐨𝐫',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐧𝐞𝐫𝐚𝐭𝐞 𝐯𝐢𝐝𝐞𝐨.',
                    '𝐓𝐫𝐲 𝐚 𝐝𝐢𝐟𝐟𝐞𝐫𝐞𝐧𝐭 𝐩𝐫𝐨𝐦𝐩𝐭 𝐥𝐚𝐭𝐞𝐫.'
                ])
            }, { quoted: message });
        } catch (sendErr) {
            console.error('[SORA] error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = soraCommand;
