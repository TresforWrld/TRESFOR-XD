/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/apk.js
 * Description : Searches for an Android app across Emmy API (Play/APK &
 *               HappyMod) and Aptoide fallbacks, then sends the .apk file
 *               along with package, version, size, and MD5 details.
 * ============================================================================ */

const axios = require('axios');
const { formatCard, formatError } = require('../lib/uiFormat');

const API_TIMEOUT_MS = 20000;
const MAX_APK_BYTES = 100 * 1024 * 1024;

function parseSizeToBytes(rawSize) {
    if (typeof rawSize === 'number' && Number.isFinite(rawSize)) {
        return rawSize > 0 ? Math.round(rawSize) : 0;
    }

    if (typeof rawSize === 'string') {
        const cleaned = rawSize.trim();
        if (!cleaned) return 0;

        const match = cleaned.match(/^([\d.]+)\s*(b|kb|mb|gb)?$/i);
        if (match) {
            const val = parseFloat(match[1]);
            const unit = (match[2] || 'b').toLowerCase();
            if (!Number.isFinite(val)) return 0;
            if (unit === 'gb') return Math.round(val * 1024 * 1024 * 1024);
            if (unit === 'mb') return Math.round(val * 1024 * 1024);
            if (unit === 'kb') return Math.round(val * 1024);
            return Math.round(val);
        }

        const numeric = Number(cleaned);
        if (Number.isFinite(numeric) && numeric > 0) return Math.round(numeric);
    }

    return 0;
}

function findFirstStringByKeys(obj, keys, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 5) return '';

    if (Array.isArray(obj)) {
        for (const item of obj) {
            const found = findFirstStringByKeys(item, keys, depth + 1);
            if (found) return found;
        }
        return '';
    }

    for (const key of keys) {
        const val = obj[key];
        if (typeof val === 'string' && val.trim()) {
            return val.trim();
        }
    }

    for (const val of Object.values(obj)) {
        if (val && typeof val === 'object') {
            const found = findFirstStringByKeys(val, keys, depth + 1);
            if (found) return found;
        }
    }

    return '';
}

function findFirstSizeByKeys(obj, keys, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 5) return 0;

    if (Array.isArray(obj)) {
        for (const item of obj) {
            const found = findFirstSizeByKeys(item, keys, depth + 1);
            if (found > 0) return found;
        }
        return 0;
    }

    for (const key of keys) {
        if (obj[key] != null) {
            const bytes = parseSizeToBytes(obj[key]);
            if (bytes > 0) return bytes;
        }
    }

    for (const val of Object.values(obj)) {
        if (val && typeof val === 'object') {
            const found = findFirstSizeByKeys(val, keys, depth + 1);
            if (found > 0) return found;
        }
    }

    return 0;
}

function normalizeEmmyPayload(rawData, fallbackQuery, sourceLabel) {
    if (!rawData || typeof rawData !== 'object') return null;
    if (rawData.success === false || rawData.status === false) return null;

    const payload = rawData.result ?? rawData.data ?? rawData;
    const target = Array.isArray(payload) ? payload[0] : payload;
    if (!target || typeof target !== 'object') return null;

    const downloadUrl = findFirstStringByKeys(target, [
        'download_url',
        'downloadUrl',
        'dl_url',
        'apk_url',
        'apkUrl',
        'download',
        'file_url',
        'link',
        'url'
    ]);

    if (!downloadUrl || !/^https?:\/\//i.test(downloadUrl)) return null;

    const name = findFirstStringByKeys(target, [
        'name',
        'app_name',
        'appName',
        'title'
    ]) || fallbackQuery;

    const pkg = findFirstStringByKeys(target, [
        'package',
        'package_name',
        'packageName',
        'pkg',
        'id'
    ]) || 'N/A';

    const version = findFirstStringByKeys(target, [
        'version',
        'version_name',
        'versionName',
        'vername',
        'ver'
    ]) || 'Latest';

    const md5 = findFirstStringByKeys(target, [
        'md5',
        'hash',
        'sha256'
    ]);

    const icon = findFirstStringByKeys(target, [
        'icon',
        'icon_url',
        'iconUrl',
        'image',
        'thumbnail',
        'thumb'
    ]);

    const rating = findFirstStringByKeys(target, [
        'rating',
        'score'
    ]) || 'N/A';

    const sizeBytes = findFirstSizeByKeys(target, [
        'size_bytes',
        'sizeBytes',
        'filesize',
        'file_size',
        'size'
    ]);

    return {
        name,
        package: pkg,
        version,
        sizeBytes,
        md5,
        icon,
        rating,
        downloadUrl,
        source: sourceLabel
    };
}

async function fetchFromEmmyApkDownloader(query) {
    const endpoint = `https://apis.emmyhenztech.name.ng/api/apk-downloader?input=${encodeURIComponent(query)}`;
    const { data } = await axios.get(endpoint, { timeout: API_TIMEOUT_MS });
    return normalizeEmmyPayload(data, query, 'Google Play / APK Downloader');
}

async function fetchFromEmmyHappyMod(query) {
    const endpoint = `https://apis.emmyhenztech.name.ng/api/happymod-download?url=${encodeURIComponent(query)}`;
    const { data } = await axios.get(endpoint, { timeout: API_TIMEOUT_MS });
    return normalizeEmmyPayload(data, query, 'HappyMod Downloader');
}

async function fetchFromAptoide(query) {
    const { data } = await axios.get(
        `https://ws75.aptoide.com/api/7/apps/search?query=${encodeURIComponent(query)}&limit=1`,
        { timeout: 15000 }
    );

    const app = data?.datalist?.list?.[0];
    if (!app || !app.file?.path) return null;

    return {
        name: app.name || query,
        package: app.package || 'N/A',
        version: app.file.vername || 'Latest',
        sizeBytes: parseSizeToBytes(app.file.filesize || 0),
        md5: app.file.md5sum || '',
        icon: app.icon || '',
        rating: app.stats?.rating?.avg ?? 'N/A',
        downloadUrl: app.file.path,
        source: 'Aptoide'
    };
}

async function resolveApkApp(query) {
    const providers = [
        () => fetchFromEmmyApkDownloader(query),
        () => fetchFromEmmyHappyMod(query),
        () => fetchFromAptoide(query)
    ];

    for (const provider of providers) {
        try {
            const result = await provider();
            if (result && result.downloadUrl) {
                return result;
            }
        } catch (err) {
            console.warn('[APK] Provider fallback triggered:', err?.message || err);
        }
    }

    return null;
}

async function apkCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const query = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
        if (!query) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('📲 𝐀𝐏𝐊 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑', [
                        '*.apk <app name | package | url>*',
                        'Example: *.apk WhatsApp*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        const app = await resolveApkApp(query);
        if (!app || !app.downloadUrl) {
            await sock.sendMessage(
                chatId,
                { text: formatError('🔍 𝐀𝐏𝐏 𝐍𝐎𝐓 𝐅𝐎𝐔𝐍𝐃', `No APK found for "${query}".`) },
                { quoted: message }
            );
            return;
        }

        const sizeMb = app.sizeBytes > 0 ? (app.sizeBytes / (1024 * 1024)).toFixed(2) : null;

        if (app.sizeBytes > MAX_APK_BYTES) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatError(
                        '📦 𝐅𝐈𝐋𝐄 𝐓𝐎𝐎 𝐋𝐀𝐑𝐆𝐄',
                        `${app.name} is ${sizeMb} MB (exceeds 100 MB bot upload limit).\nDirect URL: ${app.downloadUrl}`
                    )
                },
                { quoted: message }
            );
            return;
        }

        const cardLines = [
            `Name     : ${app.name}`,
            `Package  : ${app.package}`,
            `Version  : ${app.version}`,
            `Size     : ${sizeMb ? `${sizeMb} MB` : 'Unknown'}`,
            `Rating   : ${app.rating}`,
            `Source   : ${app.source}`
        ];

        if (app.md5) {
            cardLines.push(`MD5      : ${app.md5}`);
        }

        const infoText = formatCard('📲 𝐀𝐏𝐏 𝐃𝐄𝐓𝐀𝐈𝐋𝐒', cardLines, { includeFooterEmoji: false });

        if (app.icon) {
            try {
                await sock.sendMessage(chatId, { image: { url: app.icon }, caption: infoText }, { quoted: message });
            } catch (_) {
                await sock.sendMessage(chatId, { text: infoText }, { quoted: message });
            }
        } else {
            await sock.sendMessage(chatId, { text: infoText }, { quoted: message });
        }

        const safeName = String(app.name || 'App').replace(/[\\/:*?"<>|]/g, '').trim() || 'App';
        const safeVer = String(app.version || '1.0').replace(/[\\/:*?"<>|]/g, '').trim() || '1.0';

        await sock.sendMessage(
            chatId,
            {
                document: { url: app.downloadUrl },
                mimetype: 'application/vnd.android.package-archive',
                fileName: `${safeName}_v${safeVer}.apk`
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[APK] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐀𝐏𝐊 𝐄𝐑𝐑𝐎𝐑', err?.message || 'Failed to download APK.') },
            { quoted: message }
        );
    }
}

module.exports = apkCommand;
