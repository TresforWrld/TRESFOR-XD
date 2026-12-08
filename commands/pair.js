/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/pair.js
 * Description : Validates WhatsApp numbers and generates pairing codes via
 *               Baileys socket (with fallback API) in TRESFOR-XD banner style.
 * ============================================================================ */

const axios = require('axios');
const { sleep } = require('../lib/myfunc');
const settings = require('../settings');

function buildNewsletterContext() {
    const jid = String(settings?.newsletterJid || '').trim();
    const name = String(settings?.newsletterName || '').trim();
    if (!jid || !name) return undefined;
    return {
        forwardingScore: 1,
        isForwarded: true,
        forwardedNewsletterMessageInfo: {
            newsletterJid: jid,
            newsletterName: name,
            serverMessageId: -1
        }
    };
}

function formatPairBanner(lines, headerTag = '🔗 𝐖𝐇𝐀𝐓𝐒𝐀𝐏𝐏 𝐏𝐀𝐈𝐑𝐈𝐍𝐆') {
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function sendPairMessage(sock, chatId, lines, headerTag, quoted) {
    const contextInfo = buildNewsletterContext();
    const payload = { text: formatPairBanner(lines, headerTag) };
    if (contextInfo) payload.contextInfo = contextInfo;
    return sock.sendMessage(chatId, payload, quoted ? { quoted } : undefined);
}

function normalizeQueryString(q) {
    if (Array.isArray(q)) return q.join(' ').trim();
    if (typeof q === 'string') return q.trim();
    return '';
}

function parseTargetNumbers(rawQuery) {
    return rawQuery
        .split(/[,\s]+/)
        .map((v) => v.replace(/[^0-9]/g, ''))
        .filter((v) => v.length >= 6 && v.length <= 15);
}

function normalizePairingCode(rawCode) {
    if (!rawCode || typeof rawCode !== 'string') return '';
    return rawCode.replace(/[^A-Za-z0-9-]/g, '').trim().toUpperCase();
}

async function requestPairCodeForNumber(sock, number) {
    // 1) Direct Baileys socket pairing code request (works on unregistered sockets)
    if (typeof sock?.requestPairingCode === 'function' && !sock?.authState?.creds?.registered) {
        const customCode = settings?.customPairingCode
            ? String(settings.customPairingCode).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase()
            : undefined;

        const code = customCode
            ? await sock.requestPairingCode(number, customCode)
            : await sock.requestPairingCode(number);

        const cleanCode = normalizePairingCode(code);
        if (cleanCode) return cleanCode;
    }

    // 2) Fallback API if configured in settings.pairApiUrl
    const fallbackBase = typeof settings?.pairApiUrl === 'string' ? settings.pairApiUrl.trim() : '';
    if (fallbackBase) {
        const sep = fallbackBase.includes('?') ? '&' : '?';
        const url = `${fallbackBase}${sep}number=${encodeURIComponent(number)}`;
        const response = await axios.get(url, {
            timeout: 30000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });

        const rawCode = response?.data?.code || response?.data?.pairingCode || response?.data?.result?.code || '';
        if (rawCode === 'Service Unavailable') {
            throw new Error('Service Unavailable');
        }

        const cleanCode = normalizePairingCode(rawCode);
        if (cleanCode) return cleanCode;
    }

    throw new Error('Pairing requires an unregistered socket or a configured settings.pairApiUrl');
}

async function pairCommand(sock, chatId, message, q) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        const queryStr = normalizeQueryString(q);
        if (!queryStr) {
            await sendPairMessage(
                sock,
                chatId,
                [
                    '⚠️ 𝐌𝐢𝐬𝐬𝐢𝐧𝐠 𝐍𝐮𝐦𝐛𝐞𝐫',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐯𝐚𝐥𝐢𝐝 𝐖𝐡𝐚𝐭𝐬𝐀𝐩𝐩 𝐧𝐮𝐦𝐛𝐞𝐫 𝐰𝐢𝐭𝐡 𝐜𝐨𝐮𝐧𝐭𝐫𝐲 𝐜𝐨𝐝𝐞.',
                    '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐩𝐚𝐢𝐫 26097XXXXXXX*'
                ],
                '⚠️ 𝐏𝐀𝐈𝐑 𝐔𝐒𝐀𝐆𝐄',
                message
            );
            return;
        }

        const numbers = [...new Set(parseTargetNumbers(queryStr))];
        if (numbers.length === 0) {
            await sendPairMessage(
                sock,
                chatId,
                [
                    '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐍𝐮𝐦𝐛𝐞𝐫',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐮𝐬𝐞 𝐚 𝐯𝐚𝐥𝐢𝐝 𝐢𝐧𝐭𝐞𝐫𝐧𝐚𝐭𝐢𝐨𝐧𝐚𝐥 𝐧𝐮𝐦𝐛𝐞𝐫 𝐟𝐨𝐫𝐦𝐚𝐭.',
                    '𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐩𝐚𝐢𝐫 26097XXXXXXX*'
                ],
                '⚠️ 𝐏𝐀𝐈𝐑 𝐄𝐑𝐑𝐎𝐑',
                message
            );
            return;
        }

        for (const number of numbers) {
            const whatsappID = `${number}@s.whatsapp.net`;
            const waCheck = await sock.onWhatsApp(whatsappID);
            const exists = Array.isArray(waCheck) && waCheck[0]?.exists;

            if (!exists) {
                await sendPairMessage(
                    sock,
                    chatId,
                    [
                        '❌ 𝐍𝐨𝐭 𝐎𝐧 𝐖𝐡𝐚𝐭𝐬𝐀𝐩𝐩',
                        `𝐍𝐮𝐦𝐛𝐞𝐫 : +${number}`,
                        '𝐓𝐡𝐢𝐬 𝐧𝐮𝐦𝐛𝐞𝐫 𝐢𝐬 𝐧𝐨𝐭 𝐫𝐞𝐠𝐢𝐬𝐭𝐞𝐫𝐞𝐝 𝐨𝐧 𝐖𝐡𝐚𝐭𝐬𝐀𝐩𝐩.'
                    ],
                    '⚠️ 𝐏𝐀𝐈𝐑 𝐂𝐇𝐄𝐂𝐊',
                    message
                );
                continue;
            }

            await sendPairMessage(
                sock,
                chatId,
                [
                    '⏳ 𝐆𝐞𝐧𝐞𝐫𝐚𝐭𝐢𝐧𝐠 𝐂𝐨𝐝𝐞...',
                    `𝐓𝐚𝐫𝐠𝐞𝐭 : +${number}`,
                    '𝐖𝐚𝐢𝐭 𝐚 𝐦𝐨𝐦𝐞𝐧𝐭 𝐟𝐨𝐫 𝐲𝐨𝐮𝐫 𝐩𝐚𝐢𝐫𝐢𝐧𝐠 𝐜𝐨𝐝𝐞.'
                ],
                '🔗 𝐖𝐇𝐀𝐓𝐒𝐀𝐏𝐏 𝐏𝐀𝐈𝐑𝐈𝐍𝐆',
                message
            );

            try {
                const code = await requestPairCodeForNumber(sock, number);
                await sleep(3000);

                await sendPairMessage(
                    sock,
                    chatId,
                    [
                        '✅ 𝐏𝐚𝐢𝐫𝐢𝐧𝐠 𝐂𝐨𝐝𝐞 𝐑𝐞𝐚𝐝𝐲',
                        `𝐍𝐮𝐦𝐛𝐞𝐫 : +${number}`,
                        `𝐂𝐨𝐝𝐞   : *${code}*`,
                        '𝐒𝐭𝐞𝐩𝐬 : 𝐖𝐡𝐚𝐭𝐬𝐀𝐩𝐩 > 𝐋𝐢𝐧𝐤𝐞𝐝 𝐃𝐞𝐯𝐢𝐜𝐞𝐬 > 𝐋𝐢𝐧𝐤 𝐰𝐢𝐭𝐡 𝐏𝐡𝐨𝐧𝐞 𝐍𝐮𝐦𝐛𝐞𝐫',
                        `𝐁𝐲     : ${botName}`
                    ],
                    '🔐 𝐏𝐀𝐈𝐑𝐈𝐍𝐆 𝐂𝐎𝐃𝐄',
                    message
                );
            } catch (apiError) {
                console.error('[PAIR] Pairing error:', apiError?.message || apiError);
                const isUnavailable = apiError?.message === 'Service Unavailable';
                await sendPairMessage(
                    sock,
                    chatId,
                    [
                        '❌ 𝐏𝐚𝐢𝐫𝐢𝐧𝐠 𝐅𝐚𝐢𝐥𝐞𝐝',
                        `𝐍𝐮𝐦𝐛𝐞𝐫 : +${number}`,
                        isUnavailable
                            ? '𝐒𝐞𝐫𝐯𝐢𝐜𝐞 𝐢𝐬 𝐜𝐮𝐫𝐫𝐞𝐧𝐭𝐥𝐲 𝐮𝐧𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞. 𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                            : '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐧𝐞𝐫𝐚𝐭𝐞 𝐩𝐚𝐢𝐫𝐢𝐧𝐠 𝐜𝐨𝐝𝐞. 𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                    ],
                    '⚠️ 𝐏𝐀𝐈𝐑 𝐄𝐑𝐑𝐎𝐑',
                    message
                );
            }
        }
    } catch (error) {
        console.error('[PAIR] Command error:', error?.message || error);
        try {
            await sendPairMessage(
                sock,
                chatId,
                [
                    '❌ 𝐔𝐧𝐞𝐱𝐩𝐞𝐜𝐭𝐞𝐝 𝐄𝐫𝐫𝐨𝐫',
                    '𝐀𝐧 𝐞𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                ],
                '⚠️ 𝐏𝐀𝐈𝐑 𝐄𝐑𝐑𝐎𝐑',
                message
            );
        } catch (sendErr) {
            console.error('[PAIR] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = pairCommand;
