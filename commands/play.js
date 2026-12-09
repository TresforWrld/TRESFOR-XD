/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/play.js
 * Description : Searches YouTube tracks, renders a bold 🎶 NOW QUEUED card
 *               with song details and music emojis, downloads/validates
 *               audio with multi-source fallback, sends the download-complete
 *               banner, and delivers playable audio/voice notes below it.
 * ============================================================================ */

const yts = require('yt-search');
const axios = require('axios');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const settings = require('../settings');

const API_TIMEOUT_MS = 60000;
const AUDIO_DOWNLOAD_TIMEOUT_MS = 90000;
const MAX_AUDIO_BYTES = 64 * 1024 * 1024;
const MIN_VALID_AUDIO_BYTES = 2048;

const KNIGHTBOT_API_BASE = process.env.KNIGHTBOT_API_URL || 'https://knightbot-api.vercel.app';
const KNIGHTBOT_API_KEY = process.env.KNIGHTBOT_API_KEY || settings?.knightbotApiKey || '';

const HUNTAPI_BASE_URL = process.env.HUNTAPI_BASE_URL || 'https://api.huntapi.com/v1';
const HUNTAPI_KEY = process.env.HUNTAPI_KEY || settings?.huntApiKey || '';

const ZYLA_AUDIO_API_URL =
    process.env.ZYLA_AUDIO_API_URL ||
    'https://zylalabs.com/api/381/youtube-to-audio-api/22174/download-audio'; //
const ZYLA_AUDIO_API_KEY = process.env.ZYLA_AUDIO_API_KEY || settings?.zylaAudioApiKey || '';

const BACKUP_AUDIO_API_URL = process.env.BACKUP_AUDIO_API_URL || settings?.backupAudioApiUrl || '';
const BACKUP_AUDIO_API_KEY = process.env.BACKUP_AUDIO_API_KEY || settings?.backupAudioApiKey || '';

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatPlayBanner(lines, headerTag = '🎵 𝐏𝐋𝐀𝐘 𝐀𝐔𝐃𝐈𝐎') {
    const brand = getBrandTitle();
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function formatQueuedSongCard(video, fallbackTitle) {
    const brand = getBrandTitle();
    const title = video?.title || fallbackTitle || 'Unknown Title';
    const artist = video?.author?.name || 'YouTube Artist';
    const duration = video?.timestamp || 'N/A';

    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🎶 𝐍𝐎𝐖 𝐐𝐔𝐄𝐔𝐄𝐃 🎵
┗━━━━━━━━━━━━━❥❥❥

🎼 *${title}* 🎶
🎤 *${artist}* 🎵
⏱ *${duration}* 🎼

🎧 *𝐀𝐮𝐭𝐨-𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝𝐢𝐧𝐠 𝐩𝐥𝐚𝐲𝐚𝐛𝐥𝐞 𝐚𝐮𝐝𝐢𝐨...* 🎶
🎵 *𝐔𝐬𝐞 *.𝐬𝐨𝐧𝐠* 𝐭𝐨 𝐩𝐢𝐜𝐤 𝐚 𝐟𝐨𝐫𝐦𝐚𝐭* 🎼

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}
