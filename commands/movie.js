/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/movie.js
 * Description : Searches movie details and poster reliably with multi-source
 *               fallback and sends a formatted details card + file/link info.
 * ============================================================================ */

const axios = require('axios');
const { formatCard, formatError } = require('../lib/uiFormat');

async function searchItunesMovie(query) {
    const res = await axios.get('https://itunes.apple.com/search', {
        params: {
            term: query,
            media: 'movie',
            entity: 'movie',
            limit: 1
        },
        timeout: 12000
    });
    const item = res?.data?.results?.[0];
    if (!item) return null;

    const artwork = item.artworkUrl100
        ? item.artworkUrl100.replace(/100x100bb/i, '600x600bb')
        : null;

    const mins = item.trackTimeMillis ? Math.round(item.trackTimeMillis / 60000) : 0;
    const year = item.releaseDate ? String(item.releaseDate).slice(0, 4) : 'N/A';

    return {
        title: item.trackName || query,
        year,
        rating: item.contentAdvisoryRating || 'PG-13',
        runtime: mins ? `${mins} min` : 'N/A',
        genre: item.primaryGenreName || 'Movie',
        synopsis: item.longDescription || item.shortDescription || 'No synopsis available.',
        poster: artwork,
        url: item.trackViewUrl || item.previewUrl || ''
    };
}

async function searchYtsMovie(query) {
    const res = await axios.get('https://yts.mx/api/v2/list_movies.json', {
        params: { query_term: query, limit: 1 },
        timeout: 10000
    });
    const movie = res?.data?.data?.movies?.[0];
    if (!movie) return null;

    const torrent = Array.isArray(movie.torrents)
        ? (movie.torrents.find((t) => t.quality === '720p') || movie.torrents[0])
        : null;

    return {
        title: movie.title_long || movie.title || query,
        year: movie.year || 'N/A',
        rating: movie.rating ? `${movie.rating}/10` : 'N/A',
        runtime: movie.runtime ? `${movie.runtime} min` : 'N/A',
        genre: Array.isArray(movie.genres) && movie.genres.length ? movie.genres.join(', ') : 'Movie',
        synopsis: movie.summary || 'No synopsis available.',
        poster: movie.large_cover_image || movie.medium_cover_image || null,
        url: torrent?.url || movie.url || '',
        fileName: `${String(movie.title || 'movie').replace(/[\\/:*?"<>|]/g, '')} (${movie.year || ''}) [${torrent?.quality || 'HD'}].torrent`,
        size: torrent?.size || ''
    };
}

async function movieCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const query = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
        if (!query) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('🎬 𝐌𝐎𝐕𝐈𝐄 𝐒𝐄𝐀𝐑𝐂𝐇', [
                        'Usage   : *.movie <title>*',
                        'Example : *.movie Inception*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        let movie = null;
        try {
            movie = await searchItunesMovie(query);
        } catch (_) {}

        if (!movie) {
            try {
                movie = await searchYtsMovie(query);
            } catch (_) {}
        }

        if (!movie) {
            await sock.sendMessage(
                chatId,
                { text: formatError('🔍 𝐍𝐎𝐓 𝐅𝐎𝐔𝐍𝐃', `No movie details found for "${query}".`) },
                { quoted: message }
            );
            return;
        }

        const shortPlot = movie.synopsis.length > 340
            ? `${movie.synopsis.slice(0, 340).trim()}...`
            : movie.synopsis;

        const cardLines = [
            `Title   : ${movie.title}`,
            `Year    : ${movie.year}`,
            `Rated   : ${movie.rating}`,
            `Runtime : ${movie.runtime}`,
            `Genre   : ${movie.genre}`
        ];
        if (movie.size) cardLines.push(`Size    : ${movie.size}`);
        if (movie.url) cardLines.push(`Link    : ${movie.url}`);

        const caption = [
            formatCard('🎬 𝐌𝐎𝐕𝐈𝐄 𝐃𝐄𝐓𝐀𝐈𝐋𝐒', cardLines, { includeFooterEmoji: false }),
            '',
            `📝 ${shortPlot}`
        ].join('\n');

        if (movie.poster) {
            await sock.sendMessage(chatId, { image: { url: movie.poster }, caption }, { quoted: message });
        } else {
            await sock.sendMessage(chatId, { text: caption }, { quoted: message });
        }

        // Only attach torrent document if it's a small .torrent metadata file (avoids large media OOM)
        if (movie.fileName && movie.url && movie.url.endsWith('.torrent')) {
            await sock.sendMessage(
                chatId,
                {
                    document: { url: movie.url },
                    mimetype: 'application/x-bittorrent',
                    fileName: movie.fileName
                },
                { quoted: message }
            );
        }
    } catch (err) {
        console.error('[MOVIE] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐌𝐎𝐕𝐈𝐄 𝐄𝐑𝐑𝐎𝐑', 'Failed to fetch movie details right now.') },
            { quoted: message }
        );
    }
}

module.exports = movieCommand;
