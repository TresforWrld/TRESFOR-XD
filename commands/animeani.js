/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/animeani.js
 * Description : Fetches anime details and cover image, formats them in the
 *               requested layout, and links directly to animeani.web.app.
 * ============================================================================ */

const axios = require('axios');
const { getBrandName, formatCard, formatError } = require('../lib/uiFormat');

const GENRE_ICONS = {
    Action: '⚔️',
    Adventure: '🪂',
    Comedy: '😂',
    Drama: '🎭',
    Fantasy: '🪄',
    Horror: '☠',
    Mystery: '🕵️',
    Psychological: '♟',
    Romance: '💖',
    'Sci-Fi': '🚀',
    'Slice of Life': '🍃',
    Sports: '⚽',
    Supernatural: '🫧',
    Thriller: '🔪'
};

function formatGenreList(genres = []) {
    if (!Array.isArray(genres) || !genres.length) return '#Anime';
    return genres
        .map((g) => `${GENRE_ICONS[g] || '✨'} #${String(g).replace(/[^a-zA-Z0-9]/g, '')}`)
        .join(',  ');
}

async function animeAniCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const query = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
        if (!query) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('🍥 𝐀𝐍𝐈𝐌𝐄𝐀𝐍𝐈 𝐆𝐔𝐈𝐃𝐄', [
                        '*.anime <title>* or *.animeani <title>*',
                        'Example: *.anime Huo Wang*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        const gql = `
            query ($search: String) {
                Media(search: $search, type: ANIME) {
                    title { romaji english }
                    genres
                    status
                    episodes
                    nextAiringEpisode { episode }
                    coverImage { extraLarge large }
                }
            }
        `;

        const { data } = await axios.post(
            'https://graphql.anilist.co',
            { query: gql, variables: { search: query } },
            { timeout: 12000 }
        );

        const media = data?.data?.Media;
        if (!media) {
            await sock.sendMessage(
                chatId,
                { text: formatError('🔍 𝐍𝐎𝐓 𝐅𝐎𝐔𝐍𝐃', `No anime found for "${query}".`) },
                { quoted: message }
            );
            return;
        }

        const title = media.title?.english || media.title?.romaji || query;
        const slug = encodeURIComponent(title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
        const animeLink = `https://animeani.web.app/anime/${slug}`;
        const coverUrl = media.coverImage?.extraLarge || media.coverImage?.large;

        const epNum = media.nextAiringEpisode?.episode
            ? String(Math.max(1, media.nextAiringEpisode.episode - 1)).padStart(2, '0')
            : media.episodes
                ? String(media.episodes).padStart(2, '0')
                : '01';

        const statusStr = media.status || 'RELEASING';
        const statusHashtags = statusStr === 'RELEASING' ? '#ongoing #ongoing_anime' : '#completed #anime';
        const brand = getBrandName();

        const caption = [
            `㊂ ${title}`,
            '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            `⊙ Genres: ${formatGenreList(media.genres)}`,
            `⊙ Status: ${statusStr}`,
            `⊙ Source: ${brand}`,
            `⊙ Episode: ${epNum}`,
            '⊙ Audio: Japanese',
            '⊙ Subtitle: English',
            '⊙ Codec: HEVC | AAC',
            '⊙ Resolution: 1080p',
            '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            `⌬  Link: ${animeLink}`,
            '⌬  For More visit ~ animeani.web.app',
            '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            `${statusHashtags} #subbed #animeani`
        ].join('\n');

        if (coverUrl) {
            await sock.sendMessage(
                chatId,
                {
                    image: { url: coverUrl },
                    caption,
                    contextInfo: {
                        externalAdReply: {
                            title,
                            body: 'Watch & Browse on animeani.web.app',
                            thumbnailUrl: coverUrl,
                            sourceUrl: animeLink,
                            mediaType: 1,
                            renderLargerThumbnail: true
                        }
                    }
                },
                { quoted: message }
            );
        } else {
            await sock.sendMessage(chatId, { text: caption }, { quoted: message });
        }
    } catch (err) {
        console.error('[ANIMEANI] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐀𝐍𝐈𝐌𝐄𝐀𝐍𝐈 𝐄𝐑𝐑𝐎𝐑', err?.message || 'Failed to fetch anime info.') },
            { quoted: message }
        );
    }
}

module.exports = animeAniCommand;
