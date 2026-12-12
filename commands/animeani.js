/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/animeani.js
 * Description : Fetches anime details and cover image, formats them in an
 *               anime-styled card with Source: ANIME ANICADE and links to
 *               animeani.web.app.
 * ============================================================================ */

const axios = require('axios');
const { formatError } = require('../lib/uiFormat');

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

function formatGenreList(genres = []) {
    if (!Array.isArray(genres) || !genres.length) return '✨ #Anime';
    return genres
        .map((g) => `${GENRE_ICONS[g] || '✨'} #${String(g).replace(/[^a-zA-Z0-9]/g, '')}`)
        .join(',  ');
}

async function fetchAniListMedia(searchTerm) {
    const gql = `
        query ($search: String) {
            Media(search: $search, type: ANIME) {
                id
                title { romaji english }
                genres
                status
                episodes
                nextAiringEpisode { episode }
                coverImage { extraLarge large medium }
            }
        }
    `;

    const res = await axios.post(
        'https://graphql.anilist.co',
        { query: gql, variables: { search: searchTerm } },
        {
            timeout: 12000,
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'User-Agent': 'TRESFOR-XD-AnimeAnicade/2.0'
            }
        }
    );

    return res?.data?.data?.Media || null;
}

async function animeAniCommand(sock, chatId, message, args = []) {
    const mentionOpts = buildSilentMentionOptions(message);

    try {
        if (!sock || !chatId || !message?.key) return;

        const query = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
        if (!query) {
            await sock.sendMessage(chatId, {
                text: [
                    '┏━━━━━━━━━━━━━❥❥❥',
                    '┃ 🌸 𝐀𝐍𝐈𝐌𝐄 𝐀𝐍𝐈𝐂𝐀𝐃𝐄',
                    '┗━━━━━━━━━━━━━❥❥❥',
                    '✩ Usage   : *.anime <title>*',
                    '✩ Alias   : *.animeani <title>*',
                    '✩ Example : *.anime Jujutsu Kaisen*',
                    '━━━━━━━━━━━━━━━━━━━━',
                    '✩ Powered by ANIME ANICADE'
                ].join('\n'),
                ...mentionOpts
            });
            return;
        }

        let media = null;
        try {
            media = await fetchAniListMedia(query);
        } catch (primaryErr) {
            const cleaned = query.replace(/[^a-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
            if (cleaned && cleaned.toLowerCase() !== query.toLowerCase()) {
                media = await fetchAniListMedia(cleaned);
            } else if (primaryErr?.response?.status === 404) {
                media = null;
            } else {
                throw primaryErr;
            }
        }

        if (!media) {
            await sock.sendMessage(chatId, {
                text: `${formatError('🔍 𝐍𝐎𝐓 𝐅𝐎𝐔𝐍𝐃', `No anime found for "${query}" on AniList / Anime Anicade.`)}\n✩ Powered by ANIME ANICADE`,
                ...mentionOpts
            });
            return;
        }

        const title = media.title?.english || media.title?.romaji || query;
        const slug = encodeURIComponent(
            title
                .toLowerCase()
                .trim()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '')
        );
        const animeLink = `https://animeani.web.app/anime/${slug}`;
        const coverUrl = media.coverImage?.extraLarge || media.coverImage?.large || media.coverImage?.medium;

        const epNum = media.nextAiringEpisode?.episode
            ? String(Math.max(1, media.nextAiringEpisode.episode - 1)).padStart(2, '0')
            : media.episodes
                ? String(media.episodes).padStart(2, '0')
                : '01';

        const statusStr = media.status || 'RELEASING';
        const statusHashtags = statusStr === 'RELEASING' ? '#ongoing #ongoing_anime' : '#completed #anime';

        const caption = [
            '┏━━━━━━━━━━━━━❥❥❥',
            `┃ 🌸㊂ ${title}㊂🌸`,
            '┗━━━━━━━━━━━━━❥❥❥',
            '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            `⊙ Genres     : ${formatGenreList(media.genres)}`,
            `⊙ Status     : ${statusStr}`,
            '⊙ Source     : ANIME ANICADE',
            `⊙ Episode    : ${epNum}`,
            '⊙ Audio      : Japanese',
            '⊙ Subtitle   : English',
            '⊙ Codec      : HEVC | AAC',
            '⊙ Resolution : 1080p',
            '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            '╭┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            `⌬ Link       : ${animeLink}`,
            '⌬ Watch More ~ https://animeani.web.app',
            '╰┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅┅',
            '━━━━━━━━━━━━━━━━━━━━',
            `${statusHashtags} #subbed #animeani`,
            '✩ Powered by ANIME ANICADE'
        ].join('\n');

        if (coverUrl) {
            await sock.sendMessage(chatId, {
                image: { url: coverUrl },
                caption,
                ...mentionOpts
            });
        } else {
            await sock.sendMessage(chatId, {
                text: caption,
                ...mentionOpts
            });
        }
    } catch (err) {
        console.error('[ANIMEANI] Error:', err?.response?.status || '', err?.message || err);
        await sock.sendMessage(chatId, {
            text: `${formatError('❌ 𝐀𝐍𝐈𝐌𝐄𝐀𝐍𝐈 𝐄𝐑𝐑𝐎𝐑', 'Could not fetch anime info right now. Please try again.')}\n✩ Powered by ANIME ANICADE`,
            ...mentionOpts
        });
    }
}

module.exports = animeAniCommand;
