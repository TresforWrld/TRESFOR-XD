/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/movie.js
 * Description : Fetches movie metadata and sends the movie file as a
 *               downloadable document along with its details card.
 * ============================================================================ */

const axios = require('axios');
const { formatCard, formatError } = require('../lib/uiFormat');

async function movieCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const query = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
        if (!query) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('🎬 𝐌𝐎𝐕𝐈𝐄 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑', [
                        '*.movie <movie title>*',
                        'Example: *.movie Inception*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        const { data } = await axios.get(
            `https://yts.mx/api/v2/list_movies.json?query_term=${encodeURIComponent(query)}&limit=1`,
            { timeout: 15000 }
        );

        const movie = data?.data?.movies?.[0];
        if (!movie) {
            await sock.sendMessage(
                chatId,
                { text: formatError('🔍 𝐌𝐎𝐕𝐈𝐄 𝐍𝐎𝐓 𝐅𝐎𝐔𝐍𝐃', `No movie found for "${query}".`) },
                { quoted: message }
            );
            return;
        }

        const torrents = Array.isArray(movie.torrents) ? movie.torrents : [];
        const chosen = torrents.find((t) => t.quality === '720p') || torrents[0] || null;
        const synopsis = movie.summary
            ? movie.summary.length > 320
                ? `${movie.summary.slice(0, 320).trim()}...`
                : movie.summary
            : 'No synopsis available.';

        const detailsText = [
            formatCard('🎬 𝐌𝐎𝐕𝐈𝐄 𝐃𝐄𝐓𝐀𝐈𝐋𝐒', [
                `Title    : ${movie.title_long || movie.title}`,
                `Rating   : ${movie.rating ?? 'N/A'}/10`,
                `Runtime  : ${movie.runtime || 0} min`,
                `Genres   : ${(movie.genres || []).join(', ') || 'N/A'}`,
                `Quality  : ${chosen ? `${chosen.quality} (${chosen.size})` : 'Standard'}`
            ], { includeFooterEmoji: false }),
            '',
            `📝 ${synopsis}`
        ].join('\n');

        const coverUrl = movie.large_cover_image || movie.medium_cover_image;
        if (coverUrl) {
            await sock.sendMessage(chatId, { image: { url: coverUrl }, caption: detailsText }, { quoted: message });
        } else {
            await sock.sendMessage(chatId, { text: detailsText }, { quoted: message });
        }

        if (chosen?.url) {
            const safeTitle = String(movie.title || 'movie').replace(/[\\/:*?"<>|]/g, '');
            await sock.sendMessage(
                chatId,
                {
                    document: { url: chosen.url },
                    mimetype: 'application/x-bittorrent',
                    fileName: `${safeTitle} (${movie.year || ''}) [${chosen.quality}].torrent`,
                    caption: formatCard('📁 𝐌𝐎𝐕𝐈𝐄 𝐅𝐈𝐋𝐄', [
                        `File    : ${safeTitle} [${chosen.quality}]`,
                        `Size    : ${chosen.size || 'N/A'}`,
                        'Note    : Open with your download/torrent client'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
        }
    } catch (err) {
        console.error('[MOVIE] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐌𝐎𝐕𝐈𝐄 𝐄𝐑𝐑𝐎𝐑', err?.message || 'Failed to fetch movie details.') },
            { quoted: message }
        );
    }
}

module.exports = movieCommand;
