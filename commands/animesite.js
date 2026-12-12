/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/animesite.js
 * Description : Sends the Anime Anicade web app card with local guide.jpg or
 *               fallback anime image, stream/download details, and direct web link.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const settings = require('../settings');

const ANIME_SITE_URL = 'https://animeani.web.app';
const CANDIDATE_MEDIA_DIRS = [
    path.join(process.cwd(), 'assests', 'anicademedia'),
    path.join(__dirname, '..', 'assests', 'anicademedia'),
    path.join(process.cwd(), 'assets', 'anicademedia'),
    path.join(__dirname, '..', 'assets', 'anicademedia')
];
const MEDIA_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

const FALLBACK_ANIME_IMAGES = [
    'https://img.magnific.com/free-photo/anime-moon-landscape_23-2151645871.jpg?semt=ais_hybrid&w=740&q=80',
    'https://cdn.myanimelist.net/images/anime/10/47347l.jpg',
    'https://cdn.myanimelist.net/images/anime/13/33465l.jpg'
];

function getBrandTitle() {
    const raw = String(settings?.botName || 'TRESFOR-XD').trim();
    return raw.normalize('NFKD').replace(/[^\x20-\x7E]/g, '').trim() || 'TRESFOR-XD';
}

function resolveSilentMentionJid(message) {
    const raw = message?.key?.participant || message?.key?.remoteJid || '';
    const trimmed = String(raw).trim();
    if (!trimmed) return '';
    return trimmed.includes('@') ? trimmed : `${trimmed}@s.whatsapp.net`;
}

function buildSilentMentionOptions(message, extraMentions = []) {
    const mentionJid = resolveSilentMentionJid(message);
    const merged = [...extraMentions.filter(Boolean), ...(mentionJid ? [mentionJid] : [])];
    const uniqueMentions = Array.from(new Set(merged));
    return uniqueMentions.length > 0 ? { mentions: uniqueMentions } : {};
}

function readFileIfValid(filePath) {
    try {
        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
            const buf = fs.readFileSync(filePath);
            if (buf && buf.length > 0) return buf;
        }
    } catch (_) {}
    return null;
}

function getGuideMediaBuffer() {
    const baseVariants = ['guide', 'GUIDE'];
    for (const dir of CANDIDATE_MEDIA_DIRS) {
        for (const base of baseVariants) {
            for (const ext of MEDIA_EXTENSIONS) {
                const buf = readFileIfValid(path.join(dir, `${base}${ext}`));
                if (buf) return buf;
            }
            const exactBuf = readFileIfValid(path.join(dir, base));
            if (exactBuf) return exactBuf;
        }
    }
    return null;
}

function formatAnimeSiteCard() {
    const brand = getBrandTitle();
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        '┃ 🌸㊂ ANIME ANICADE㊂🌸',
        '┗━━━━━━━━━━━━━❥❥❥',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '⊙ Genres     : ⚔️ #Action,  🧭 #Adventure,  🪄 #Fantasy',
        '⊙ Status     : ONLINE',
        '⊙ Source     : ANIME ANICADE',
        '⊙ Access     : Stream & Download',
        '⊙ Audio      : Japanese',
        '⊙ Subtitle   : English',
        '⊙ Codec      : HEVC | AAC',
        '⊙ Resolution : 1080p',
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Web App    : ${ANIME_SITE_URL}`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        `⌬ Bot By     : ${brand}`,
        '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
        '━━━━━━━━━━━━━━━━━━━━',
        '#anime #stream #download #animeani',
        '✩ Powered by ANIME ANICADE'
    ].join('\n');
}

async function fetchAnimeBannerBuffer() {
    const localGuide = getGuideMediaBuffer();
    if (localGuide) return localGuide;

    for (const url of FALLBACK_ANIME_IMAGES) {
        try {
            const res = await axios.get(url, {
                responseType: 'arraybuffer',
                timeout: 8000,
                headers: { 'User-Agent': 'Mozilla/5.0' }
            });
            if (res?.data) {
                return Buffer.from(res.data);
            }
        } catch (_) {}
    }
    return null;
}

async function animeSiteCommand(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return;

    const caption = formatAnimeSiteCard();
    const imgBuffer = await fetchAnimeBannerBuffer();
    const mentionOpts = buildSilentMentionOptions(message);

    if (imgBuffer) {
        await sock.sendMessage(chatId, {
            image: imgBuffer,
            caption,
            ...mentionOpts
        });
        return;
    }

    await sock.sendMessage(chatId, {
        text: caption,
        ...mentionOpts
    });
}

module.exports = animeSiteCommand;
