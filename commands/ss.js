const fetch = require('node-fetch');

function formatSsBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function normalizeTargetUrl(rawInput = '') {
    let cleaned = String(rawInput).trim();
    if (!cleaned) return '';

    // Take first token if extra text was typed
    cleaned = cleaned.split(/\s+/)[0];

    if (!/^https?:\/\//i.test(cleaned)) {
        cleaned = `https://${cleaned}`;
    }

    try {
        const parsed = new URL(cleaned);
        if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || !parsed.hostname.includes('.')) {
            return '';
        }
        return parsed.toString();
    } catch (_) {
        return '';
    }
}

function isLikelyImageBuffer(buffer, contentType = '') {
    if (!Buffer.isBuffer(buffer) || buffer.length < 100) return false;
    if (String(contentType).toLowerCase().startsWith('image/')) return true;

    // Check PNG signature (89 50 4E 47) or JPEG signature (FF D8 FF) or WebP (RIFF ... WEBP)
    const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isWebp =
        buffer.length >= 12 &&
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP';

    return isPng || isJpeg || isWebp;
}

async function fetchScreenshotBuffer(targetUrl) {
    const encoded = encodeURIComponent(targetUrl);
    const endpoints = [
        `https://api.siputzx.my.id/api/tools/ssweb?url=${encoded}&theme=light&device=desktop`,
        `https://image.thum.io/get/width/1280/crop/800/noanimate/${targetUrl}`,
        `https://api.microlink.io/?url=${encoded}&screenshot=true&meta=false&embed=screenshot.url`
    ];

    let lastError = new Error('All screenshot providers failed');

    for (const endpoint of endpoints) {
        try {
            const response = await fetch(endpoint, {
                method: 'GET',
                headers: {
                    'Accept': 'image/*,application/json,*/*',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            });

            if (!response.ok) {
                lastError = new Error(`Endpoint returned HTTP ${response.status}`);
                continue;
            }

            const contentType = response.headers.get('content-type') || '';

            if (contentType.toLowerCase().includes('application/json')) {
                const json = await response.json().catch(() => null);
                const shotUrl =
                    json?.data?.screenshot?.url ||
                    json?.screenshot?.url ||
                    json?.url ||
                    json?.result ||
                    '';

                if (shotUrl && /^https?:\/\//i.test(shotUrl)) {
                    const shotRes = await fetch(shotUrl);
                    if (shotRes.ok) {
                        const shotBuf = await shotRes.buffer();
                        const shotType = shotRes.headers.get('content-type') || '';
                        if (isLikelyImageBuffer(shotBuf, shotType)) {
                            return shotBuf;
                        }
                    }
                }

                lastError = new Error(json?.message || json?.error || 'JSON response did not contain a valid image');
                continue;
            }

            const buf = await response.buffer();
            if (isLikelyImageBuffer(buf, contentType)) {
                return buf;
            }

            lastError = new Error('Response body is not a valid image');
        } catch (err) {
            lastError = err;
        }
    }

    throw lastError;
}

async function handleSsCommand(sock, chatId, message, match) {
    const rawMatch = match ||
        message?.message?.conversation ||
        message?.message?.extendedTextMessage?.text ||
        '';

    const trimmed = String(rawMatch).trim();
    const afterCmd = match
        ? trimmed
        : trimmed.replace(/^\S+\s*/, '').trim();

    if (!afterCmd) {
        await sock.sendMessage(chatId, {
            text: formatSsBanner([
                '📸 𝐒𝐂𝐑𝐄𝐄𝐍𝐒𝐇𝐎𝐓 𝐓𝐎𝐎𝐋',
                '𝐔𝐬𝐚𝐠𝐞 : *.𝐬𝐬 <𝐮𝐫𝐥>*',
                '𝐀𝐥𝐢𝐚𝐬 : *.𝐬𝐬𝐰𝐞𝐛* / *.𝐬𝐜𝐫𝐞𝐞𝐧𝐬𝐡𝐨𝐭*',
                '𝐄𝐱.   : .𝐬𝐬 𝐡𝐭𝐭𝐩𝐬://𝐠𝐨𝐨𝐠𝐥𝐞.𝐜𝐨𝐦'
            ])
        }, { quoted: message });
        return;
    }

    try {
        if (typeof sock.presenceSubscribe === 'function') {
            await sock.presenceSubscribe(chatId).catch(() => {});
        }
        if (typeof sock.sendPresenceUpdate === 'function') {
            await sock.sendPresenceUpdate('composing', chatId).catch(() => {});
        }

        const targetUrl = normalizeTargetUrl(afterCmd);
        if (!targetUrl) {
            await sock.sendMessage(chatId, {
                text: formatSsBanner([
                    '❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐯𝐚𝐥𝐢𝐝 𝐔𝐑𝐋.',
                    '𝐄𝐱𝐚𝐦𝐩𝐥𝐞: .𝐬𝐬 𝐡𝐭𝐭𝐩𝐬://𝐠𝐨𝐨𝐠𝐥𝐞.𝐜𝐨𝐦'
                ])
            }, { quoted: message });
            return;
        }

        const imageBuffer = await fetchScreenshotBuffer(targetUrl);

        await sock.sendMessage(chatId, {
            image: imageBuffer,
            caption: formatSsBanner([
                '📸 𝐖𝐞𝐛 𝐒𝐜𝐫𝐞𝐞𝐧𝐬𝐡𝐨𝐭',
                `🔗 𝐔𝐑𝐋 : ${targetUrl}`
            ])
        }, { quoted: message });
    } catch (error) {
        console.error('[SS] Error in ss command:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatSsBanner([
                '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐭𝐚𝐤𝐞 𝐬𝐜𝐫𝐞𝐞𝐧𝐬𝐡𝐨𝐭.',
                '𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐢𝐧 𝐚 𝐟𝐞𝐰 𝐦𝐢𝐧𝐮𝐭𝐞𝐬.'
            ])
        }, { quoted: message });
    } finally {
        if (typeof sock.sendPresenceUpdate === 'function') {
            await sock.sendPresenceUpdate('paused', chatId).catch(() => {});
        }
    }
}

module.exports = {
    handleSsCommand
};
