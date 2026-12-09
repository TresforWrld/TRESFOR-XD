/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/tools.js
 * Description : Useful utility commands (.calc, .qr, .shorten) for everyday
 *               chat calculations, QR codes, and short links.
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

function safeEvalMath(expr) {
    const cleaned = String(expr || '').replace(/\s+/g, '');
    if (!cleaned || !/^[0-9+\-*/().%^]+$/.test(cleaned)) {
        throw new Error('Invalid characters in math expression');
    }
    const jsExpr = cleaned.replace(/\^/g, '**');
    // eslint-disable-next-line no-new-func
    const val = Function(`"use strict"; return (${jsExpr});`)();
    if (typeof val !== 'number' || !Number.isFinite(val)) {
        throw new Error('Result is not a finite number');
    }
    return val;
}

async function calcCommand(sock, chatId, message, expr) {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const prefix = settings?.prefix || '.';

    if (!expr) {
        await sock.sendMessage(chatId, { text: `⚠️ Usage: *${prefix}calc (25 + 15) * 3*` }, { quoted: message });
        return;
    }

    try {
        const result = safeEvalMath(expr);
        const text = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🧮 𝐂𝐀𝐋𝐂𝐔𝐋𝐀𝐓𝐎𝐑
┗━━━━━━━━━━━━━❥❥❥

✩ Input  : ${expr}
✩ Result : *${result}*
✩ Time   : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim();
        await sock.sendMessage(chatId, { text }, { quoted: message });
    } catch (_) {
        await sock.sendMessage(chatId, { text: '❌ Invalid math expression. Use numbers and +, -, *, /, %, ^, ( ).' }, { quoted: message });
    }
}

async function qrCommand(sock, chatId, message, qrText) {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const prefix = settings?.prefix || '.';

    if (!qrText) {
        await sock.sendMessage(chatId, { text: `⚠️ Usage: *${prefix}qr <text or link>*` }, { quoted: message });
        return;
    }

    try {
        const url = `https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(qrText)}`;
        const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 12000 });
        const buf = Buffer.from(res.data);

        await sock.sendMessage(
            chatId,
            {
                image: buf,
                caption: `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🔳 𝐐𝐑 𝐂𝐎𝐃𝐄
┗━━━━━━━━━━━━━❥❥❥

✩ Data : ${qrText}
✩ Time : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim()
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[QR] Error generating QR code:', err?.message || err);
        await sock.sendMessage(chatId, { text: '❌ Failed to generate QR code.' }, { quoted: message });
    }
}

async function shortenCommand(sock, chatId, message, targetUrl) {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const prefix = settings?.prefix || '.';

    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
        await sock.sendMessage(chatId, { text: `⚠️ Usage: *${prefix}shorten https://example.com*` }, { quoted: message });
        return;
    }

    try {
        const res = await axios.get(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(targetUrl)}`, {
            timeout: 12000
        });
        const shortUrl = String(res?.data || '').trim();
        if (!/^https?:\/\//i.test(shortUrl)) {
            throw new Error('Invalid short URL response');
        }

        const text = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🔗 𝐔𝐑𝐋 𝐒𝐇𝐎𝐑𝐓𝐄𝐍𝐄𝐑
┗━━━━━━━━━━━━━❥❥❥

✩ Short : ${shortUrl}
✩ Time  : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim();
        await sock.sendMessage(chatId, { text }, { quoted: message });
    } catch (err) {
        console.error('[SHORTEN] Error shortening URL:', err?.message || err);
        await sock.sendMessage(chatId, { text: '❌ Failed to shorten link.' }, { quoted: message });
    }
}

module.exports = { calcCommand, qrCommand, shortenCommand };
