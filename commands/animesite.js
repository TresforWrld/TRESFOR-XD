/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/animesite.js
 * Description : Sends the Anime Anicade web app card with an anime image,
 *               stream/download details, and direct web link.
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');

const ANIME_SITE_URL = 'https://animeani.web.app';
const FALLBACK_ANIME_IMAGES = [
    'https://img.magnific.com/free-photo/anime-moon-landscape_23-2151645871.jpg?semt=ais_hybrid&w=740&q=80',
    'https://cdn.myanimelist.net/images/anime/10/47347l.jpg',
    'https://cdn.myanimelist.net/images/anime/13/33465l.jpg'
];

function getBrandTitle() {
    const raw = String(settings?.botName || 'TRESFOR-XD').trim();
    return raw.normalize('NFKD').replace(/[^\x20-\x7E]/g, '').trim() || 'TRESFOR-XD';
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

    if (imgBuffer) {
        await sock.sendMessage(
            chatId,
            {
                image: imgBuffer,
                caption
            },
            { quoted: message }
        );
        return;
    }

    await sock.sendMessage(
        chatId,
        { text: caption },
        { quoted: message }
    );
}

module.exports = animeSiteCommand;
