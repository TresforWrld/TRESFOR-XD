const axios = require('axios');
const settings = require('../settings');

function formatSpotifyBanner(lines) {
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

function sanitizeFileName(name, fallback = 'track') {
    const cleaned = String(name || fallback)
        .replace(/[\\/:*?"<>|]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || fallback;
}

async function spotifyCommand(sock, chatId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message) return;

        const rawText = extractMessageText(message);
        const used = rawText ? rawText.split(/\s+/)[0] : '.spotify';
        const query = rawText.slice(used.length).trim();

        if (!query) {
            await sock.sendMessage(chatId, {
                text: formatSpotifyBanner([
                    '⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐬𝐩𝐨𝐭𝐢𝐟𝐲 <𝐬𝐨𝐧𝐠/𝐚𝐫𝐭𝐢𝐬𝐭/𝐤𝐞𝐲𝐰𝐨𝐫𝐝𝐬>*',
                    '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐬𝐩𝐨𝐭𝐢𝐟𝐲 𝐜𝐨𝐧 𝐜𝐚𝐥𝐦𝐚*'
                ])
            }, { quoted: message });
            return;
        }

        const apiUrl = `https://okatsu-rolezapiiz.vercel.app/search/spotify?q=${encodeURIComponent(query)}`;
        const { data } = await axios.get(apiUrl, {
            timeout: 30000,
            headers: { 'user-agent': 'Mozilla/5.0' }
        });

        const r = data?.result;
        if (!data?.status || !r || typeof r !== 'object') {
            throw new Error(`Invalid API response: ${JSON.stringify(data)?.slice(0, 200)}`);
        }

        const audioUrl = String(r.audio || r.url || r.download || '').trim();
        if (!audioUrl || !audioUrl.startsWith('http')) {
            await sock.sendMessage(chatId, {
                text: formatSpotifyBanner([
                    '❌ 𝐍𝐨 𝐀𝐮𝐝𝐢𝐨 𝐅𝐨𝐮𝐧𝐝',
                    `𝐐𝐮𝐞𝐫𝐲 : ${query}`,
                    '𝐍𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝𝐚𝐛𝐥𝐞 𝐚𝐮𝐝𝐢𝐨 𝐟𝐨𝐮𝐧𝐝 𝐟𝐨𝐫 𝐭𝐡𝐢𝐬 𝐪𝐮𝐞𝐫𝐲.'
                ])
            }, { quoted: message });
            return;
        }

        const audioRes = await axios.get(audioUrl, {
            responseType: 'arraybuffer',
            timeout: 45000,
            headers: {
                'user-agent': 'Mozilla/5.0',
                'referer': 'https://open.spotify.com/'
            }
        });

        const audioBuffer = Buffer.from(audioRes.data);
        const contentType = String(audioRes.headers['content-type'] || '').toLowerCase();
        if (!audioBuffer.length || contentType.includes('text/html')) {
            throw new Error(`Audio download returned invalid content-type: ${contentType || 'unknown'}`);
        }

        const title = r.title || r.name || 'Unknown Title';
        const artist = r.artist || 'Unknown Artist';
        const duration = r.duration || 'N/A';
        const trackUrl = r.url || 'N/A';

        const infoBanner = formatSpotifyBanner([
            '🎵 𝐒𝐩𝐨𝐭𝐢𝐟𝐲 𝐓𝐫𝐚𝐜𝐤',
            `𝐓𝐢𝐭𝐥𝐞   : ${title}`,
            `𝐀𝐫𝐭𝐢𝐬𝐭 : ${artist}`,
            `𝐃𝐮𝐫𝐚𝐭𝐢𝐨𝐧 : ${duration}`,
            `𝐋𝐢𝐧𝐤   : ${trackUrl}`
        ]);

        const thumbUrl = typeof r.thumbnails === 'string' && r.thumbnails.trim()
            ? r.thumbnails.trim()
            : (Array.isArray(r.thumbnails) && r.thumbnails[0] ? String(r.thumbnails[0]).trim() : '');

        if (thumbUrl) {
            try {
                await sock.sendMessage(chatId, {
                    image: { url: thumbUrl },
                    caption: infoBanner
                }, { quoted: message });
            } catch (thumbErr) {
                console.warn('[SPOTIFY] thumbnail send failed, falling back to text:', thumbErr?.message || thumbErr);
                await sock.sendMessage(chatId, { text: infoBanner }, { quoted: message });
            }
        } else {
            await sock.sendMessage(chatId, { text: infoBanner }, { quoted: message });
        }

        const safeName = sanitizeFileName(title, 'spotify_track');
        await sock.sendMessage(chatId, {
            audio: audioBuffer,
            mimetype: contentType.includes('audio/') ? contentType.split(';')[0] : 'audio/mpeg',
            fileName: `${safeName}.mp3`,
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
    } catch (error) {
        console.error('[SPOTIFY] error:', error?.response?.status || '', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatSpotifyBanner([
                    '❌ 𝐒𝐩𝐨𝐭𝐢𝐟𝐲 𝐄𝐫𝐫𝐨𝐫',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐟𝐞𝐭𝐜𝐡 𝐒𝐩𝐨𝐭𝐢𝐟𝐲 𝐚𝐮𝐝𝐢𝐨.',
                    '𝐓𝐫𝐲 𝐚𝐧𝐨𝐭𝐡𝐞𝐫 𝐪𝐮𝐞𝐫𝐲 𝐥𝐚𝐭𝐞𝐫.'
                ])
            }, { quoted: message });
        } catch (sendErr) {
            console.error('[SPOTIFY] error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = spotifyCommand;
