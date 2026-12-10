/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/apk.js
 * Description : Searches for an Android app and sends the .apk file along
 *               with package and version details.
 * ============================================================================ */

const axios = require('axios');
const { formatCard, formatError } = require('../lib/uiFormat');

async function apkCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const query = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
        if (!query) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('📲 𝐀𝐏𝐊 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐄𝐑', [
                        '*.apk <app name>*',
                        'Example: *.apk WhatsApp*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        const { data } = await axios.get(
            `https://ws75.aptoide.com/api/7/apps/search?query=${encodeURIComponent(query)}&limit=1`,
            { timeout: 15000 }
        );

        const app = data?.datalist?.list?.[0];
        if (!app || !app.file?.path) {
            await sock.sendMessage(
                chatId,
                { text: formatError('🔍 𝐀𝐏𝐏 𝐍𝐎𝐓 𝐅𝐎𝐔𝐍𝐃', `No APK found for "${query}".`) },
                { quoted: message }
            );
            return;
        }

        const sizeBytes = Number(app.file.filesize || 0);
        const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(2);

        if (parseFloat(sizeMb) > 100) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatError(
                        '📦 𝐅𝐈𝐋𝐄 𝐓𝐎𝐎 𝐋𝐀𝐑𝐆𝐄',
                        `${app.name} is ${sizeMb} MB (exceeds 100 MB bot upload limit).\nDirect URL: ${app.file.path}`
                    )
                },
                { quoted: message }
            );
            return;
        }

        const infoText = formatCard('📲 𝐀𝐏𝐏 𝐃𝐄𝐓𝐀𝐈𝐋𝐒', [
            `Name     : ${app.name}`,
            `Package  : ${app.package}`,
            `Version  : ${app.file.vername || 'Latest'}`,
            `Size     : ${sizeMb} MB`,
            `Rating   : ${app.stats?.rating?.avg ?? 'N/A'}`
        ], { includeFooterEmoji: false });

        if (app.icon) {
            await sock.sendMessage(chatId, { image: { url: app.icon }, caption: infoText }, { quoted: message });
        } else {
            await sock.sendMessage(chatId, { text: infoText }, { quoted: message });
        }

        await sock.sendMessage(
            chatId,
            {
                document: { url: app.file.path },
                mimetype: 'application/vnd.android.package-archive',
                fileName: `${app.name.replace(/[\\/:*?"<>|]/g, '')}_v${app.file.vername || '1.0'}.apk`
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
