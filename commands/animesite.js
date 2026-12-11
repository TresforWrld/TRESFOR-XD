/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/animesite.js
 * Description : Sends the Anime Anicade web app link with an anime image
 *               and short description to watch and download anime for free.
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

function formatSiteCard(lines, headerTag = 'ANIME SITE') {
    const brand = getBrandTitle();
    const cleanHeader = String(headerTag || 'ANIME SITE').trim().toUpperCase();
    const formattedRows = lines
        .map((line) => {
            if (line === '') return '';
            const sepIndex = line.indexOf(' : ');
            if (sepIndex !== -1) {
                const key = line.slice(0, sepIndex).trim().padEnd(9, ' ');
                const val = line.slice(sepIndex + 3).trim();
                return `  ${key} : ${val}`;
            }
            return `  ${line}`;
        })
        .join('\n');

    return [
        '+------------------------------------------+',
        `| ${brand.padEnd(12, ' ')} | ${cleanHeader.padEnd(23, ' ')} |`,
        '+------------------------------------------+',
        formattedRows,
        '+------------------------------------------+'
    ]
        .filter((part, idx, arr) => !(part === '' && arr[idx - 1] === ''))
        .join('\n');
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

    const caption = formatSiteCard([
        `Site    : ${ANIME_SITE_URL}`,
        `Info    : Watch and download anime for free.`,
        `Access  : Stream or save episodes anytime`,
        `By      : ${getBrandTitle()}`
    ], 'ANIME ANICADE');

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
