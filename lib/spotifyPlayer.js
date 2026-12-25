/* ============================================================================
 * TRESFOR-XD | lib/spotifyPlayer.js
 * "Spotify Player" music delivery: embeds ID3 metadata (title, artist,
 * album, cover art) into the MP3 so WhatsApp renders its audio-player
 * card — title/artist on the player, scrub bar, duration, pause,
 * ±10s and speed controls — instead of a plain audio attachment.
 * Every step degrades gracefully: cover fetch/embed failure falls back
 * to title/artist only, and a tagging failure sends the original MP3.
 * ============================================================================ */

const axios = require('axios');

/** Fourth tappable option for every music selector, namespaced per flow. */
function spotifyPlayerOption(flow) {
    return {
        id: `${flow}:4`,
        title: '🎧 Spotify Player',
        description: 'Player card with cover'
    };
}

/** Seconds from a number, "3:45" / "1:02:03" timestamp, or milliseconds. */
function parseDurationSeconds(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        // iTunes trackTimeMillis-style values arrive already converted by
        // callers; a bare number here is seconds.
        return Math.round(value);
    }
    const text = String(value).trim();
    if (/^\d+$/.test(text)) {
        const n = Number(text);
        return n > 0 ? n : null;
    }
    const parts = text.split(':').map((p) => Number(p));
    if (parts.length >= 2 && parts.length <= 3 && parts.every((p) => Number.isFinite(p) && p >= 0)) {
        const seconds = parts.reduce((acc, p) => acc * 60 + p, 0);
        return seconds > 0 ? Math.round(seconds) : null;
    }
    return null;
}

function sanitizeFileName(name, fallback = 'song') {
    const cleaned = String(name || fallback)
        .replace(/[\\/:*?"<>|]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || fallback;
}

function isMp3Buffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
    if (buf.toString('ascii', 0, 3) === 'ID3') return true;
    return buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0;
}

function coverMime(buf) {
    if (buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
    if (buf.length > 8 && buf.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'image/png';
    return null;
}

async function resolveCoverBuffer(meta = {}) {
    if (Buffer.isBuffer(meta.coverBuffer) && meta.coverBuffer.length > 512 && coverMime(meta.coverBuffer)) {
        return meta.coverBuffer;
    }
    const url = meta.coverUrl || meta.thumbnail || '';
    if (!/^https?:\/\//i.test(url)) return null;
    try {
        const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 10000 });
        const buf = Buffer.from(res.data || '');
        if (buf.length > 512 && coverMime(buf)) return buf;
    } catch (_) {
        // Cover is decoration; never fail the send for it.
    }
    return null;
}

function writeTags(NodeID3, buffer, tags) {
    const out = NodeID3.write(tags, buffer);
    // Tagged output can be smaller than the input when bulky existing
    // tags are replaced, so only sanity-check shape, not relative size.
    if (Buffer.isBuffer(out) && out.length > 1024 && isMp3Buffer(out)) return out;
    return null;
}

/**
 * Embed player metadata into an MP3 buffer.
 * meta: { title, artist, album, coverUrl, coverBuffer, durationSeconds }
 * Returns a tagged MP3 buffer, or the original buffer if tagging is
 * impossible (non-MP3 input, missing node-id3, write failure).
 */
async function buildPlayerAudio(buffer, meta = {}) {
    if (!isMp3Buffer(buffer)) return buffer;
    let NodeID3;
    try {
        NodeID3 = require('node-id3');
    } catch (_) {
        return buffer;
    }

    const baseTags = {
        title: String(meta.title || 'Unknown Title').trim() || 'Unknown Title',
        artist: String(meta.artist || 'Unknown Artist').trim() || 'Unknown Artist'
    };
    if (meta.album) baseTags.album = String(meta.album).trim();

    const cover = await resolveCoverBuffer(meta);
    if (cover) {
        try {
            const tagged = writeTags(NodeID3, buffer, {
                ...baseTags,
                image: {
                    mime: coverMime(cover),
                    type: { id: 3, name: 'front cover' },
                    description: 'Cover',
                    imageBuffer: cover
                }
            });
            if (tagged) return tagged;
        } catch (_) {
            // Fall through to title/artist-only tagging.
        }
    }

    try {
        return writeTags(NodeID3, buffer, baseTags) || buffer;
    } catch (_) {
        return buffer;
    }
}

/** Baileys send payload that renders as WhatsApp's audio-player card. */
async function buildPlayerMessage(buffer, meta = {}) {
    const audio = await buildPlayerAudio(buffer, meta);
    const seconds = parseDurationSeconds(
        meta.durationSeconds ?? meta.duration ?? meta.timestamp
    );
    return {
        audio,
        mimetype: 'audio/mpeg',
        ptt: false,
        fileName: `${sanitizeFileName(meta.title, 'song')}.mp3`,
        ...(seconds ? { seconds } : {})
    };
}

module.exports = {
    spotifyPlayerOption,
    parseDurationSeconds,
    buildPlayerAudio,
    buildPlayerMessage,
    isMp3Buffer
};
