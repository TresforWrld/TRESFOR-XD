const axios = require('axios');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { uploadImage } = require('../lib/uploadImage');

const API_BASE = 'https://api.some-random-api.com';
const DEFAULT_AVATAR = 'https://i.imgur.com/2wzGhpF.png';

function formatMiscBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

async function streamToBuffer(stream) {
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

async function getQuotedOrOwnImageUrl(sock, message) {
    // 1) Quoted image (highest priority)
    const quoted = message?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (quoted?.imageMessage) {
        const stream = await downloadContentFromMessage(quoted.imageMessage, 'image');
        const buffer = await streamToBuffer(stream);
        return await uploadImage(buffer);
    }

    // 2) Image in the current message
    if (message?.message?.imageMessage) {
        const stream = await downloadContentFromMessage(message.message.imageMessage, 'image');
        const buffer = await streamToBuffer(stream);
        return await uploadImage(buffer);
    }

    // 3) Mentioned or replied participant avatar
    const ctx = message?.message?.extendedTextMessage?.contextInfo;
    let targetJid;
    if (Array.isArray(ctx?.mentionedJid) && ctx.mentionedJid.length > 0) {
        targetJid = ctx.mentionedJid[0];
    } else if (ctx?.participant) {
        targetJid = ctx.participant;
    } else {
        targetJid = message?.key?.participant || message?.key?.remoteJid;
    }

    if (!targetJid) {
        return DEFAULT_AVATAR;
    }

    try {
        const url = await sock.profilePictureUrl(targetJid, 'image');
        return url || DEFAULT_AVATAR;
    } catch {
        return DEFAULT_AVATAR;
    }
}

async function fetchCanvasBuffer(apiUrl) {
    const response = await axios.get(apiUrl, {
        responseType: 'arraybuffer',
        timeout: 20000,
        headers: {
            'Accept': 'image/*,*/*',
            'User-Agent': 'TRESFOR-XD/1.0'
        }
    });
    return Buffer.from(response.data);
}

async function sendMiscImage(sock, chatId, message, buffer, label) {
    await sock.sendMessage(chatId, {
        image: buffer,
        caption: formatMiscBanner([
            '🎨 𝐌𝐈𝐒𝐂 𝐂𝐀𝐍𝐕𝐀𝐒',
            `✨ 𝐄𝐟𝐟𝐞𝐜𝐭 : ${label}`
        ])
    }, { quoted: message });
}

async function handleHeart(sock, chatId, message) {
    try {
        const avatarUrl = await getQuotedOrOwnImageUrl(sock, message);
        const url = `${API_BASE}/canvas/misc/heart?avatar=${encodeURIComponent(avatarUrl)}`;
        const buffer = await fetchCanvasBuffer(url);
        await sendMiscImage(sock, chatId, message, buffer, 'heart');
    } catch (error) {
        console.error('[MISC] Error in misc heart:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatMiscBanner([
                '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐜𝐫𝐞𝐚𝐭𝐞 𝐡𝐞𝐚𝐫𝐭 𝐢𝐦𝐚𝐠𝐞.',
                '𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
            ])
        }, { quoted: message });
    }
}

async function miscCommand(sock, chatId, message, args = []) {
    const safeArgs = Array.isArray(args) ? args : [];
    const sub = String(safeArgs[0] || '').toLowerCase();
    const rest = safeArgs.slice(1);

    async function simpleAvatarOnly(endpoint) {
        const avatarUrl = await getQuotedOrOwnImageUrl(sock, message);
        const url = `${API_BASE}/canvas/misc/${endpoint}?avatar=${encodeURIComponent(avatarUrl)}`;
        const buffer = await fetchCanvasBuffer(url);
        await sendMiscImage(sock, chatId, message, buffer, endpoint);
    }

    async function simpleOverlayOnly(overlay) {
        const avatarUrl = await getQuotedOrOwnImageUrl(sock, message);
        const url = `${API_BASE}/canvas/overlay/${overlay}?avatar=${encodeURIComponent(avatarUrl)}`;
        const buffer = await fetchCanvasBuffer(url);
        await sendMiscImage(sock, chatId, message, buffer, overlay);
    }

    try {
        switch (sub) {
            case 'heart':
            case 'horny':
            case 'circle':
            case 'lgbt':
            case 'lesbian':
            case 'nonbinary':
            case 'pansexual':
            case 'transgender':
            case 'lied':
            case 'lolice':
            case 'simpcard':
            case 'tonikawa':
                await simpleAvatarOnly(sub);
                break;

            case 'nobitches': {
                const text = rest.join(' ').trim() || 'no bitches?';
                const avatarUrl = await getQuotedOrOwnImageUrl(sock, message);
                const url = `${API_BASE}/canvas/misc/nobitches?no=${encodeURIComponent(text)}&avatar=${encodeURIComponent(avatarUrl)}`;
                const buffer = await fetchCanvasBuffer(url);
                await sendMiscImage(sock, chatId, message, buffer, 'nobitches');
                break;
            }

            case 'its-so-stupid': {
                const dog = rest.join(' ').trim();
                if (!dog) {
                    await sock.sendMessage(chatId, {
                        text: formatMiscBanner([
                            '⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐦𝐢𝐬𝐜 𝐢𝐭𝐬-𝐬𝐨-𝐬𝐭𝐮𝐩𝐢𝐝 <𝐭𝐞𝐱𝐭>*'
                        ])
                    }, { quoted: message });
                    return;
                }
                const avatarUrl = await getQuotedOrOwnImageUrl(sock, message);
                const url = `${API_BASE}/canvas/misc/its-so-stupid?dog=${encodeURIComponent(dog)}&avatar=${encodeURIComponent(avatarUrl)}`;
                const buffer = await fetchCanvasBuffer(url);
                await sendMiscImage(sock, chatId, message, buffer, 'its-so-stupid');
                break;
            }

            case 'namecard': {
                const joined = rest.join(' ');
                const [username, birthday, description] = joined.split('|').map((s) => (s || '').trim());
                if (!username || !birthday) {
                    await sock.sendMessage(chatId, {
                        text: formatMiscBanner([
                            '⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐦𝐢𝐬𝐜 𝐧𝐚𝐦𝐞𝐜𝐚𝐫𝐝 𝐮𝐬𝐞𝐫𝐧𝐚𝐦𝐞|𝐛𝐢𝐫𝐭𝐡𝐝𝐚𝐲|𝐝𝐞𝐬𝐜𝐫𝐢𝐩𝐭𝐢𝐨𝐧(𝐨𝐩𝐭)*'
                        ])
                    }, { quoted: message });
                    return;
                }
                const avatarUrl = await getQuotedOrOwnImageUrl(sock, message);
                const params = new URLSearchParams({ username, birthday, avatar: avatarUrl });
                if (description) params.append('description', description);
                const url = `${API_BASE}/canvas/misc/namecard?${params.toString()}`;
                const buffer = await fetchCanvasBuffer(url);
                await sendMiscImage(sock, chatId, message, buffer, 'namecard');
                break;
            }

            case 'oogway':
            case 'oogway2': {
                const quote = rest.join(' ').trim();
                if (!quote) {
                    await sock.sendMessage(chatId, {
                        text: formatMiscBanner([
                            `⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐦𝐢𝐬𝐜 ${sub} <𝐪𝐮𝐨𝐭𝐞>*`
                        ])
                    }, { quoted: message });
                    return;
                }
                const avatarUrl = await getQuotedOrOwnImageUrl(sock, message);
                const url = `${API_BASE}/canvas/misc/${sub}?quote=${encodeURIComponent(quote)}&avatar=${encodeURIComponent(avatarUrl)}`;
                const buffer = await fetchCanvasBuffer(url);
                await sendMiscImage(sock, chatId, message, buffer, sub);
                break;
            }

            case 'tweet': {
                const joined = rest.join(' ');
                const [displayname, username, comment, theme] = joined.split('|').map((s) => (s || '').trim());
                if (!displayname || !username || !comment) {
                    await sock.sendMessage(chatId, {
                        text: formatMiscBanner([
                            '⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐦𝐢𝐬𝐜 𝐭𝐰𝐞𝐞𝐭 𝐝𝐢𝐬𝐩𝐥𝐚𝐲𝐧𝐚𝐦𝐞|𝐮𝐬𝐞𝐫𝐧𝐚𝐦𝐞|𝐜𝐨𝐦𝐦𝐞𝐧𝐭|𝐭𝐡𝐞𝐦𝐞(𝐨𝐩𝐭)*'
                        ])
                    }, { quoted: message });
                    return;
                }
                const avatarUrl = await getQuotedOrOwnImageUrl(sock, message);
                const params = new URLSearchParams({ displayname, username, comment, avatar: avatarUrl });
                if (theme) params.append('theme', theme);
                const url = `${API_BASE}/canvas/misc/tweet?${params.toString()}`;
                const buffer = await fetchCanvasBuffer(url);
                await sendMiscImage(sock, chatId, message, buffer, 'tweet');
                break;
            }

            case 'youtube-comment': {
                const joined = rest.join(' ');
                const [username, comment] = joined.split('|').map((s) => (s || '').trim());
                if (!username || !comment) {
                    await sock.sendMessage(chatId, {
                        text: formatMiscBanner([
                            '⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐦𝐢𝐬𝐜 𝐲𝐨𝐮𝐭𝐮𝐛𝐞-𝐜𝐨𝐦𝐦𝐞𝐧𝐭 𝐮𝐬𝐞𝐫𝐧𝐚𝐦𝐞|𝐜𝐨𝐦𝐦𝐞𝐧𝐭*'
                        ])
                    }, { quoted: message });
                    return;
                }
                const avatarUrl = await getQuotedOrOwnImageUrl(sock, message);
                const params = new URLSearchParams({ username, comment, avatar: avatarUrl });
                const url = `${API_BASE}/canvas/misc/youtube-comment?${params.toString()}`;
                const buffer = await fetchCanvasBuffer(url);
                await sendMiscImage(sock, chatId, message, buffer, 'youtube-comment');
                break;
            }

            case 'comrade':
            case 'gay':
            case 'glass':
            case 'jail':
            case 'passed':
            case 'triggered':
                await simpleOverlayOnly(sub);
                break;

            default:
                await sock.sendMessage(chatId, {
                    text: formatMiscBanner([
                        '🎨 𝐌𝐈𝐒𝐂 𝐂𝐀𝐍𝐕𝐀𝐒 𝐌𝐄𝐍𝐔',
                        '𝐀𝐯𝐚𝐭𝐚𝐫 : 𝐡𝐞𝐚𝐫𝐭, 𝐡𝐨𝐫𝐧𝐲, 𝐜𝐢𝐫𝐜𝐥𝐞, 𝐥𝐠𝐛𝐭, 𝐥𝐞𝐬𝐛𝐢𝐚𝐧,',
                        '𝐧𝐨𝐧𝐛𝐢𝐭𝐜𝐡𝐞𝐬, 𝐩𝐚𝐧𝐬𝐞𝐱𝐮𝐚𝐥, 𝐭𝐫𝐚𝐧𝐬𝐠𝐞𝐧𝐝𝐞𝐫, 𝐥𝐢𝐞𝐝,',
                        '𝐥𝐨𝐥𝐢𝐜𝐞, 𝐬𝐢𝐦𝐩𝐜𝐚𝐫𝐝, 𝐭𝐨𝐧𝐢𝐤𝐚𝐰𝐚, 𝐧𝐨𝐛𝐢𝐭𝐜𝐡𝐞𝐬',
                        '𝐎𝐯𝐞𝐫𝐥𝐚𝐲: 𝐜𝐨𝐦𝐫𝐚𝐝𝐞, 𝐠𝐚𝐲, 𝐠𝐥𝐚𝐬𝐬, 𝐣𝐚𝐢𝐥, 𝐩𝐚𝐬𝐬𝐞𝐝, 𝐭𝐫𝐢𝐠𝐠𝐞𝐫𝐞𝐝',
                        '𝐓𝐞𝐱𝐭   : 𝐢𝐭𝐬-𝐬𝐨-𝐬𝐭𝐮𝐩𝐢𝐝, 𝐧𝐚𝐦𝐞𝐜𝐚𝐫𝐝, 𝐨𝐨𝐠𝐰𝐚𝐲,',
                        '𝐨𝐨𝐠𝐰𝐚𝐲𝟐, 𝐭𝐰𝐞𝐞𝐭, 𝐲𝐨𝐮𝐭𝐮𝐛𝐞-𝐜𝐨𝐦𝐦𝐞𝐧𝐭'
                    ])
                }, { quoted: message });
                break;
        }
    } catch (error) {
        console.error('[MISC] Error in misc command:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatMiscBanner([
                '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐧𝐞𝐫𝐚𝐭𝐞 𝐢𝐦𝐚𝐠𝐞.',
                '𝐂𝐡𝐞𝐜𝐤 𝐲𝐨𝐮𝐫 𝐩𝐚𝐫𝐚𝐦𝐞𝐭𝐞𝐫𝐬 𝐚𝐧𝐝 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧.'
            ])
        }, { quoted: message });
    }
}

module.exports = { miscCommand, handleHeart };
