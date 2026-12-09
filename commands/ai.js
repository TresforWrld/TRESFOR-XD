/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/ai.js
 * Description : Handles .gpt and .gemini AI queries across fallback APIs with
 *               request timeouts, safe response parsing, and TRESFOR-XD
 *               banner formatting.
 * ============================================================================ */

const fetch = require('node-fetch');
const settings = require('../settings');

const REQUEST_TIMEOUT_MS = 15000;

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatAiBanner(lines, headerTag = '🤖 𝐀𝐈 𝐀𝐒𝐒𝐈𝐒𝐓𝐀𝐍𝐓') {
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

function extractMessageText(message) {
    const m = message?.message || {};
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
}

function extractTextFromPayload(payload) {
    if (!payload || typeof payload !== 'object') return '';
    const candidates = [payload.result, payload.answer, payload.data, payload.message];

    for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.trim()) {
            return candidate.trim();
        }
        if (candidate && typeof candidate === 'object') {
            const nested =
                candidate.text ||
                candidate.content ||
                candidate.response ||
                candidate.message ||
                '';
            if (typeof nested === 'string' && nested.trim()) {
                return nested.trim();
            }
        }
    }

    return '';
}

async function fetchJsonWithTimeout(url, timeoutMs = REQUEST_TIMEOUT_MS) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
        const res = await fetch(url, {
            signal: controller ? controller.signal : undefined,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        return await res.json();
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function queryGpt(query) {
    const endpoint = `https://zellapi.autos/ai/chatbot?text=${encodeURIComponent(query)}`;
    const data = await fetchJsonWithTimeout(endpoint);
    const answer = extractTextFromPayload(data);
    if (!answer) {
        throw new Error('Invalid GPT API response');
    }
    return answer;
}

async function queryGemini(query) {
    const apis = [
        `https://vapis.my.id/api/gemini?q=${encodeURIComponent(query)}`,
        `https://api.siputzx.my.id/api/ai/gemini-pro?content=${encodeURIComponent(query)}`,
        `https://api.ryzendesu.vip/api/ai/gemini?text=${encodeURIComponent(query)}`,
        `https://zellapi.autos/ai/chatbot?text=${encodeURIComponent(query)}`,
        `https://api.giftedtech.my.id/api/ai/geminiai?apikey=gifted&q=${encodeURIComponent(query)}`,
        `https://api.giftedtech.my.id/api/ai/geminiaipro?apikey=gifted&q=${encodeURIComponent(query)}`
    ];

    for (const api of apis) {
        try {
            const data = await fetchJsonWithTimeout(api);
            const answer = extractTextFromPayload(data);
            if (answer) {
                return answer;
            }
        } catch (_) {
            // Try next fallback endpoint
        }
    }

    throw new Error('All Gemini APIs failed');
}

// --- Main AI Command Handler ---
async function aiCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const prefix = settings?.prefix || '.';
        const text = extractMessageText(message);

        if (!text) {
            return await sock.sendMessage(
                chatId,
                {
                    text: formatAiBanner([
                        `𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐪𝐮𝐞𝐬𝐭𝐢𝐨𝐧 𝐚𝐟𝐭𝐞𝐫 *${prefix}gpt* 𝐨𝐫 *${prefix}gemini*`,
                        '',
                        `𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *${prefix}gpt write a basic html code*`
                    ], '⚠️ 𝐀𝐈 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
        }

        const parts = text.split(/\s+/).filter(Boolean);
        const rawCmd = (parts[0] || '').toLowerCase();
        const command = rawCmd.startsWith(prefix) ? rawCmd.slice(prefix.length) : rawCmd.replace(/^[.!#/\\]/, '');
        const query = parts.slice(1).join(' ').trim();

        if (!query) {
            return await sock.sendMessage(
                chatId,
                {
                    text: formatAiBanner([
                        `𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐪𝐮𝐞𝐬𝐭𝐢𝐨𝐧 𝐚𝐟𝐭𝐞𝐫 *${prefix}gpt* 𝐨𝐫 *${prefix}gemini*`
                    ], '⚠️ 𝐀𝐈 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
        }

        if (command !== 'gpt' && command !== 'gemini') {
            return await sock.sendMessage(
                chatId,
                {
                    text: formatAiBanner([
                        `𝐔𝐧𝐬𝐮𝐩𝐩𝐨𝐫𝐭𝐞𝐝 𝐀𝐈 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 : *${parts[0]}*`,
                        `𝐔𝐬𝐞 *${prefix}gpt <prompt>* 𝐨𝐫 *${prefix}gemini <prompt>*`
                    ], '⚠️ 𝐀𝐈 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
        }

        try {
            if (typeof sock.sendMessage === 'function') {
                await sock.sendMessage(chatId, {
                    react: { text: '🤖', key: message.key }
                }).catch(() => {});
            }

            const answer = command === 'gpt'
                ? await queryGpt(query)
                : await queryGemini(query);

            await sock.sendMessage(
                chatId,
                {
                    text: formatAiBanner([
                        `𝐌𝐨𝐝𝐞𝐥 : ${command.toUpperCase()}`,
                        '',
                        answer,
                        '',
                        `𝐁𝐲    : ${getBrandTitle()}`
                    ], `🤖 ${command.toUpperCase()} 𝐑𝐄𝐏𝐋𝐘`)
                },
                { quoted: message }
            );
        } catch (error) {
            console.error('[AI] API Error:', error?.message || error);
            const targetJid = message.key.participant || message.key.remoteJid;
            await sock.sendMessage(
                chatId,
                {
                    text: formatAiBanner([
                        '❌ 𝐑𝐞𝐬𝐩𝐨𝐧𝐬𝐞 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐭 𝐫𝐞𝐬𝐩𝐨𝐧𝐬𝐞. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                    ], '⚠️ 𝐀𝐈 𝐄𝐑𝐑𝐎𝐑'),
                    ...(targetJid ? { contextInfo: { mentionedJid: [targetJid] } } : {})
                },
                { quoted: message }
            );
        }
    } catch (error) {
        console.error('[AI] Command Error:', error?.message || error);
        try {
            const targetJid = message?.key?.participant || message?.key?.remoteJid;
            await sock.sendMessage(
                chatId,
                {
                    text: formatAiBanner([
                        '❌ 𝐀𝐈 𝐂𝐨𝐦𝐦𝐚𝐧𝐝 𝐄𝐫𝐫𝐨𝐫',
                        '𝐀𝐧 𝐞𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                    ], '⚠️ 𝐀𝐈 𝐄𝐑𝐑𝐎𝐑'),
                    ...(targetJid ? { contextInfo: { mentionedJid: [targetJid] } } : {})
                },
                { quoted: message }
            );
        } catch (_) {}
    }
}

module.exports = aiCommand;
