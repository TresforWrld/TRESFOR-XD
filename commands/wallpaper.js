/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/wallpaper.js
 * Description : Fetches and sends anime wallpapers on demand.
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');

function extractQuery(message) {
    const m = message?.message || {};
    const raw = (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
    const parts = raw.split(/\s+/);
    return parts.slice(1).join(' ').trim();
}

async function fetchAnimeWallpaper(query = '') {
    const searchQ = query ? `anime ${query}` : 'anime aesthetic wallpaper';
    const res = await axios.get('https://wallhaven.cc/api/v1/search', {
        params: {
            q: searchQ,
            categories: '010',
            purity: '100',
            sorting: 'random',
            atleast: '1280x720'
        },
        timeout: 25000,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
    });

    const list = Array.isArray(res?.data?.data) ? res.data.data : [];
    if (!list.length) {
        throw new Error('No anime wallpapers found');
    }

    const chosen = list[Math.floor(Math.random() * Math.min(list.length, 10))];
    const imgUrl = chosen?.path || chosen?.thumbs?.large || chosen?.thumbs?.original;
    if (!imgUrl) {
        throw new Error('Wallpaper image URL missing');
    }

    const imgRes = await axios.get(imgUrl, {
        responseType: 'arraybuffer',
        timeout: 45000,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
    });

    return {
        buffer: Buffer.from(imgRes.data),
        resolution: chosen?.resolution || 'HD',
        source: chosen?.url || imgUrl
    };
}

async function wallpaperCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const query = extractQuery(message);

        const wp = await fetchAnimeWallpaper(query);
        await sock.sendMessage(
            chatId,
            {
                image: wp.buffer,
                caption: `🖼️ *${brand} — Anime Wallpaper*\n• Query: *${query || 'Random Anime'}*\n• Resolution: *${wp.resolution}*`
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[WALLPAPER] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: '❌ Could not fetch an anime wallpaper right now. Try another keyword.' },
            { quoted: message }
        );
    }
}

module.exports = wallpaperCommand;
