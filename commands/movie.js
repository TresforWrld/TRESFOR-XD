/* TRESFOR-XD | .movie — movie details + full movie video file.
   Full movies come from the Internet Archive's public-domain /
   freely-licensed collection, sent as an MP4 document the user can
   download and watch. Details/poster from iTunes. */
const axios = require('axios');
const { formatCard, formatError } = require('../lib/uiFormat');
const { sendOptionMenu } = require('../lib/downloadOptions');

const moviePending = new Map(); // chatId:sender -> {results, expires}
const MAX_FILE_BYTES = 400 * 1024 * 1024; // panel-friendly cap

function senderOf(message) {
    return message?.key?.participant || message?.key?.remoteJid || '';
}

async function searchItunesMovie(query) {
    const res = await axios.get('https://itunes.apple.com/search', {
        params: { term: query, media: 'movie', entity: 'movie', limit: 1 },
        timeout: 12000
    });
    const item = res?.data?.results?.[0];
    if (!item) return null;
    const mins = item.trackTimeMillis ? Math.round(item.trackTimeMillis / 60000) : 0;
    return {
        title: item.trackName || query,
        year: item.releaseDate ? String(item.releaseDate).slice(0, 4) : 'N/A',
        rating: item.contentAdvisoryRating || 'PG-13',
        runtime: mins ? `${mins} min` : 'N/A',
        genre: item.primaryGenreName || 'Movie',
        synopsis: item.longDescription || item.shortDescription || 'No synopsis available.',
        poster: item.artworkUrl100 ? item.artworkUrl100.replace(/100x100bb/i, '600x600bb') : null
    };
}

async function searchArchiveMovies(query) {
    const res = await axios.get('https://archive.org/advancedsearch.php', {
        params: {
            q: `title:(${query}) AND mediatype:(movies)`,
            'fl[]': ['identifier', 'title', 'year', 'downloads'],
            rows: 8,
            sort: ['downloads desc'],
            output: 'json'
        },
        timeout: 15000
    });
    const docs = res?.data?.response?.docs || [];
    const results = [];
    for (const doc of docs) {
        if (results.length >= 3) break;
        try {
            const meta = await axios.get(`https://archive.org/metadata/${doc.identifier}`, { timeout: 12000 });
            const files = (meta?.data?.files || [])
                .filter((f) => /\.mp4$/i.test(f.name || '') && Number(f.size || 0) > 5 * 1024 * 1024
                    && Number(f.size || 0) <= MAX_FILE_BYTES)
                .sort((a, b) => Number(a.size) - Number(b.size));
            if (!files.length) continue;
            const file = files[0];
            results.push({
                title: doc.title || query,
                year: doc.year || '',
                identifier: doc.identifier,
                fileName: file.name,
                sizeMB: Math.round(Number(file.size) / 1024 / 1024),
                url: `https://archive.org/download/${doc.identifier}/${encodeURIComponent(file.name)}`
            });
        } catch (_) {}
    }
    return results;
}

async function movieCommand(sock, chatId, message, args = []) {
    try {
        const query = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
        if (!query) {
            await sock.sendMessage(chatId, {
                text: formatCard('🎬 MOVIE', [
                    'Usage: *.movie <title>*',
                    'Example: *.movie Night of the Living Dead*',
                    'Sends details + full movie file when available.'
                ], { includeFooterEmoji: false })
            }, { quoted: message });
            return;
        }

        const [details, archive] = await Promise.all([
            searchItunesMovie(query).catch(() => null),
            searchArchiveMovies(query).catch(() => [])
        ]);

        if (!details && !archive.length) {
            await sock.sendMessage(chatId, {
                text: formatError('🔍 NOT FOUND', `No movie found for "${query}".`)
            }, { quoted: message });
            return;
        }

        if (details) {
            const plot = details.synopsis.length > 300
                ? `${details.synopsis.slice(0, 300).trim()}...` : details.synopsis;
            const caption = [
                formatCard('🎬 MOVIE DETAILS', [
                    `Title: ${details.title}`,
                    `Year: ${details.year}`,
                    `Rated: ${details.rating}`,
                    `Runtime: ${details.runtime}`,
                    `Genre: ${details.genre}`
                ], { includeFooterEmoji: false }),
                '',
                `📝 ${plot}`
            ].join('\n');
            if (details.poster) {
                await sock.sendMessage(chatId, { image: { url: details.poster }, caption }, { quoted: message });
            } else {
                await sock.sendMessage(chatId, { text: caption }, { quoted: message });
            }
        }

        if (archive.length) {
            moviePending.set(`${chatId}:${senderOf(message)}`, {
                results: archive,
                expires: Date.now() + 10 * 60 * 1000
            });
            await sendOptionMenu(sock, chatId, {
                text: '🍿 *Full movie available!* Tap to download the video file:',
                options: archive.map((r, i) => ({
                    id: `movie:${i + 1}`,
                    title: `🎬 ${String(r.title).slice(0, 24)}`,
                    description: `${r.year ? `${r.year} • ` : ''}MP4 • ${r.sizeMB} MB`
                })),
                buttonText: '🍿 Get full movie'
            });
        } else {
            await sock.sendMessage(chatId, {
                text: '🍿 No free full-movie file found for this title in the public archive. Try a classic/public-domain title.'
            }, { quoted: message });
        }
    } catch (err) {
        console.error('[MOVIE] Error:', err?.message || err);
        await sock.sendMessage(chatId, {
            text: formatError('❌ MOVIE ERROR', 'Failed to fetch the movie right now.')
        }, { quoted: message });
    }
}

async function handleMovieSelection(sock, chatId, message, choiceId) {
    const match = String(choiceId || '').match(/^movie:([1-3])$/);
    if (!match) return false;
    const key = `${chatId}:${senderOf(message)}`;
    const pending = moviePending.get(key);
    if (!pending || pending.expires < Date.now()) return false;
    const movie = pending.results[Number(match[1]) - 1];
    if (!movie) return false;
    moviePending.delete(key);
    await sock.sendMessage(chatId, {
        text: `🍿 Sending *${movie.title}* (${movie.sizeMB} MB) as a video file...`
    }, { quoted: message });
    await sock.sendMessage(chatId, {
        document: { url: movie.url },
        mimetype: 'video/mp4',
        fileName: `${String(movie.title).replace(/[\\/:*?"<>|]/g, '')}${movie.year ? ` (${movie.year})` : ''}.mp4`,
        caption: `🎬 *${movie.title}*${movie.year ? ` (${movie.year})` : ''} — full movie 🍿`
    }, { quoted: message });
    return true;
}

module.exports = movieCommand;
module.exports.handleMovieSelection = handleMovieSelection;
