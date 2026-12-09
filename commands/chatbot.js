/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/chatbot.js
 * Description : Manages per-chat chatbot toggle state, tracks lightweight user
 *               memory, generates natural English replies, and formats status
 *               banners in TRESFOR-XD style.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const fetch = require('node-fetch');
const settings = require('../settings');

const USER_GROUP_DATA = path.join(__dirname, '../data/userGroupData.json');
const AI_ENDPOINT = 'https://zellapi.autos/ai/chatbot';
const REQUEST_TIMEOUT_MS = 15000;

// In-memory storage for chat history and user info
const chatMemory = {
    messages: new Map(), // Stores recent messages per user
    userInfo: new Map()  // Stores user information
};

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatChatbotBanner(statusText, headerTag = '🤖 𝐂𝐇𝐀𝐓𝐁𝐎𝐓') {
    const brand = getBrandTitle();
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐅𝐞𝐚𝐭𝐮𝐫𝐞 : 𝐂𝐡𝐚𝐭𝐛𝐨𝐭
✩ 𝐒𝐭𝐚𝐭𝐮𝐬   : ${statusText}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function formatSetupBanner(prefix = '.') {
    const brand = getBrandTitle();
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🤖 𝐂𝐇𝐀𝐓𝐁𝐎𝐓 𝐒𝐄𝐓𝐔𝐏
┗━━━━━━━━━━━━━❥❥❥

✩ *${prefix}chatbot on*  : 𝐄𝐧𝐚𝐛𝐥𝐞 𝐜𝐡𝐚𝐭𝐛𝐨𝐭
✩ *${prefix}chatbot off* : 𝐃𝐢𝐬𝐚𝐛𝐥𝐞 𝐜𝐡𝐚𝐭𝐛𝐨𝐭

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

// --- Load User Group Data ---
function loadUserGroupData() {
    try {
        if (!fs.existsSync(USER_GROUP_DATA)) {
            return { groups: [], chatbot: {} };
        }
        const parsed = JSON.parse(fs.readFileSync(USER_GROUP_DATA, 'utf8'));
        return {
            groups: Array.isArray(parsed?.groups) ? parsed.groups : [],
            chatbot: parsed?.chatbot && typeof parsed.chatbot === 'object' ? parsed.chatbot : {}
        };
    } catch (error) {
        console.error('[CHATBOT] Error loading user group data:', error?.message || error);
        return { groups: [], chatbot: {} };
    }
}

// --- Save User Group Data ---
function saveUserGroupData(data) {
    try {
        const dirPath = path.dirname(USER_GROUP_DATA);
        if (!fs.existsSync(dirPath)) {
            fs.mkdirSync(dirPath, { recursive: true });
        }
        fs.writeFileSync(USER_GROUP_DATA, JSON.stringify(data, null, 2), 'utf8');
    } catch (error) {
        console.error('[CHATBOT] Error saving user group data:', error?.message || error);
    }
}

// Add random delay between 2-5 seconds
function getRandomDelay() {
    return Math.floor(Math.random() * 3000) + 2000;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// Add typing indicator
async function showTyping(sock, chatId) {
    try {
        if (!sock || !chatId) return;
        if (typeof sock.presenceSubscribe === 'function') {
            await sock.presenceSubscribe(chatId);
        }
        if (typeof sock.sendPresenceUpdate === 'function') {
            await sock.sendPresenceUpdate('composing', chatId);
        }
        await sleep(getRandomDelay());
    } catch (error) {
        console.warn('[CHATBOT] Typing indicator error:', error?.message || error);
    }
}

function stripDevice(jid) {
    if (!jid || typeof jid !== 'string') return '';
    const trimmed = jid.trim();
    if (!trimmed.includes('@')) return trimmed.includes(':') ? trimmed.split(':')[0] : trimmed;
    const [userPart, domainPart] = trimmed.split('@');
    const cleanUser = userPart.includes(':') ? userPart.split(':')[0] : userPart;
    return `${cleanUser}@${domainPart}`.toLowerCase();
}

function extractNumberDigits(jid) {
    const clean = stripDevice(jid);
    if (!clean) return '';
    return clean.split('@')[0].replace(/\D/g, '');
}

// --- Extract User Information From Messages ---
function extractUserInfo(message) {
    const info = {};
    const raw = String(message || '');
    const lower = raw.toLowerCase();

    if (lower.includes('my name is')) {
        const match = raw.match(/my name is\s+([a-zA-Z0-9_-]+)/i);
        if (match?.[1]) info.name = match[1].trim();
    }

    if (lower.includes('i am') && lower.includes('years old')) {
        const ageMatch = raw.match(/\b(\d{1,3})\s*years?\s*old\b/i);
        if (ageMatch?.[1]) info.age = ageMatch[1];
    }

    const locMatch = raw.match(/\b(?:i live in|i am from|i'm from)\s+([a-zA-Z0-9\s-]{2,40})/i);
    if (locMatch?.[1]) {
        info.location = locMatch[1].trim().split(/[.,!?\n]/)[0].trim();
    }

    return info;
}

// --- Chatbot Setup Command Handler ---
async function handleChatbotCommand(sock, chatId, message, match) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const prefix = settings?.prefix || '.';
        const rawMatch = typeof match === 'string'
            ? match
            : (message.message?.conversation || message.message?.extendedTextMessage?.text || '')
                .replace(/^[.!#/\\]?chatbot\b/i, '');
        const normalizedMatch = String(rawMatch || '').trim().toLowerCase();

        if (!normalizedMatch) {
            await showTyping(sock, chatId);
            return sock.sendMessage(
                chatId,
                { text: formatSetupBanner(prefix) },
                { quoted: message }
            );
        }

        const data = loadUserGroupData();
        const botJid = stripDevice(sock?.user?.id || '');
        const botLid = stripDevice(sock?.user?.lid || '');
        const botDigits = extractNumberDigits(sock?.user?.id || '');

        const senderRaw = message.key.participant || message.participant || message.key.remoteJid || '';
        const senderClean = stripDevice(senderRaw);
        const senderDigits = extractNumberDigits(senderRaw);

        const isOwner = Boolean(
            message.key.fromMe ||
            (botJid && senderClean === botJid) ||
            (botLid && senderClean === botLid) ||
            (botDigits && senderDigits && botDigits === senderDigits)
        );

        let isAdmin = false;
        if (!isOwner && String(chatId).endsWith('@g.us')) {
            try {
                const groupMetadata = await sock.groupMetadata(chatId);
                const participants = Array.isArray(groupMetadata?.participants) ? groupMetadata.participants : [];
                isAdmin = participants.some((p) => {
                    const roleOk = p?.admin === 'admin' || p?.admin === 'superadmin';
                    if (!roleOk) return false;
                    const pClean = stripDevice(p?.id || p?.jid || p?.lid || '');
                    const pDigits = extractNumberDigits(p?.id || p?.jid || p?.lid || '');
                    return (
                        (pClean && senderClean && pClean === senderClean) ||
                        (pDigits && senderDigits && pDigits === senderDigits)
                    );
                });
            } catch (_) {
                console.warn('[CHATBOT] Could not fetch group metadata. Bot might not be admin.');
            }
        }

        if (!isAdmin && !isOwner) {
            await showTyping(sock, chatId);
            return sock.sendMessage(
                chatId,
                { text: formatChatbotBanner('❌ 𝐎𝐧𝐥𝐲 𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐫 𝐎𝐰𝐧𝐞𝐫') },
                { quoted: message }
            );
        }

        if (normalizedMatch === 'on') {
            await showTyping(sock, chatId);
            if (data.chatbot[chatId]) {
                return sock.sendMessage(
                    chatId,
                    { text: formatChatbotBanner('🟢 𝐀𝐥𝐫𝐞𝐚𝐝𝐲 𝐄𝐧𝐚𝐛𝐥𝐞𝐝') },
                    { quoted: message }
                );
            }
            data.chatbot[chatId] = true;
            saveUserGroupData(data);
            console.log(`[CHATBOT] Enabled for ${chatId}`);
            return sock.sendMessage(
                chatId,
                { text: formatChatbotBanner('🟢 𝐄𝐧𝐚𝐛𝐥𝐞𝐝') },
                { quoted: message }
            );
        }

        if (normalizedMatch === 'off') {
            await showTyping(sock, chatId);
            if (!data.chatbot[chatId]) {
                return sock.sendMessage(
                    chatId,
                    { text: formatChatbotBanner('🔴 𝐀𝐥𝐫𝐞𝐚𝐝𝐲 𝐃𝐢𝐬𝐚𝐛𝐥𝐞𝐝') },
                    { quoted: message }
                );
            }
            delete data.chatbot[chatId];
            saveUserGroupData(data);
            console.log(`[CHATBOT] Disabled for ${chatId}`);
            return sock.sendMessage(
                chatId,
                { text: formatChatbotBanner('🔴 𝐃𝐢𝐬𝐚𝐛𝐥𝐞𝐝') },
                { quoted: message }
            );
        }

        await showTyping(sock, chatId);
        return sock.sendMessage(
            chatId,
            { text: formatChatbotBanner(`⚠️ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 · 𝐔𝐬𝐞 ${prefix}chatbot`) },
            { quoted: message }
        );
    } catch (error) {
        console.error('[CHATBOT] Command error:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                { text: formatChatbotBanner('❌ 𝐂𝐨𝐦𝐦𝐚𝐧𝐝 𝐄𝐫𝐫𝐨𝐫') },
                { quoted: message }
            );
        } catch (_) {}
    }
}

// --- Chatbot Message Listener & Reply Handler ---
async function handleChatbotResponse(sock, chatId, message, userMessage, senderId) {
    try {
        if (!sock || !chatId || !message?.key || message.key.fromMe) return;

        const data = loadUserGroupData();
        if (!data.chatbot[chatId]) return;

        const botId = sock?.user?.id || '';
        const botNumber = botId.split('@')[0].split(':')[0];
        const botLid = sock?.user?.lid || '';
        const botJids = [
            botId,
            botNumber ? `${botNumber}@s.whatsapp.net` : '',
            botNumber ? `${botNumber}@whatsapp.net` : '',
            botNumber ? `${botNumber}@lid` : '',
            botLid,
            botLid ? `${botLid.split('@')[0].split(':')[0]}@lid` : ''
        ].filter(Boolean);

        const textContent = (
            userMessage ||
            message.message?.conversation ||
            message.message?.extendedTextMessage?.text ||
            ''
        ).trim();
        if (!textContent) return;

        let isBotMentioned = false;
        let isReplyToBot = false;

        const ctxInfo = message.message?.extendedTextMessage?.contextInfo;
        if (ctxInfo) {
            const mentionedJid = Array.isArray(ctxInfo.mentionedJid) ? ctxInfo.mentionedJid : [];
            const quotedParticipant = ctxInfo.participant || '';

            isBotMentioned = mentionedJid.some((jid) => {
                const jidNumber = extractNumberDigits(jid);
                return botJids.some((bJid) => {
                    const botJidNumber = extractNumberDigits(bJid);
                    return Boolean(jidNumber && botJidNumber && jidNumber === botJidNumber);
                });
            });

            if (quotedParticipant) {
                const cleanQuoted = extractNumberDigits(quotedParticipant);
                isReplyToBot = botJids.some((bJid) => {
                    const cleanBot = extractNumberDigits(bJid);
                    return Boolean(cleanBot && cleanQuoted && cleanBot === cleanQuoted);
                });
            }
        }

        if (!isBotMentioned && botNumber && textContent.includes(`@${botNumber}`)) {
            isBotMentioned = true;
        }

        if (!isBotMentioned && !isReplyToBot) return;

        let cleanedMessage = textContent;
        if (isBotMentioned && botNumber) {
            cleanedMessage = cleanedMessage.replace(new RegExp(`@${botNumber}`, 'g'), '').trim();
        }
        if (!cleanedMessage) {
            cleanedMessage = 'Hey!';
        }

        const memoryKey = stripDevice(senderId || message.key.participant || message.key.remoteJid || chatId);
        if (!chatMemory.messages.has(memoryKey)) {
            chatMemory.messages.set(memoryKey, []);
            chatMemory.userInfo.set(memoryKey, {});
        }

        const userInfo = extractUserInfo(cleanedMessage);
        if (Object.keys(userInfo).length > 0) {
            chatMemory.userInfo.set(memoryKey, {
                ...chatMemory.userInfo.get(memoryKey),
                ...userInfo
            });
        }

        const history = chatMemory.messages.get(memoryKey);
        history.push(cleanedMessage);
        if (history.length > 20) {
            history.shift();
        }
        chatMemory.messages.set(memoryKey, history);

        await showTyping(sock, chatId);

        const aiReply = await getAIResponse(cleanedMessage, {
            messages: chatMemory.messages.get(memoryKey),
            userInfo: chatMemory.userInfo.get(memoryKey)
        });

        if (!aiReply) {
            await sock.sendMessage(
                chatId,
                {
                    text: "Hmm, let me think about that... 🤔\nI'm having a little trouble replying right now."
                },
                { quoted: message }
            );
            return;
        }

        await sleep(getRandomDelay());

        await sock.sendMessage(
            chatId,
            { text: aiReply },
            { quoted: message }
        );
    } catch (error) {
        console.error('[CHATBOT] Response error:', error?.message || error);

        if (error?.message && error.message.includes('No sessions')) {
            console.error('[CHATBOT] Session error - skipping error response');
            return;
        }

        try {
            await sock.sendMessage(
                chatId,
                {
                    text: "Oops! 😅 I got a bit confused there. Could you try saying that again?"
                },
                { quoted: message }
            );
        } catch (sendError) {
            console.error('[CHATBOT] Failed to send error message:', sendError?.message || sendError);
        }
    }
}

// --- Generate Natural English Chatbot Reply ---
async function getAIResponse(userMessage, userContext) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

    try {
        const prompt = `
You are chatting naturally on WhatsApp in English only.

IMPORTANT RULES:
1. Always reply strictly in English (never use Hindi/Hinglish or other languages).
2. Keep replies short, natural, and casual (1-2 lines max).
3. Use actual emojis naturally (like 😊 😂 😅 🙄 😉 🥺 😎 🤔 😴) instead of writing emoji names or stage directions.
4. Never repeat instructions or mention system rules.

TONE & PERSONALITY:
- Name: TRESFOR-XD, created by ANICADE TECH.
- Be friendly, witty, and human-like on WhatsApp.
- Match the user's vibe: playful when joking, supportive when sad, sharp/savage if someone is rude or abusive, and flirty if flirted with.

Recent messages:
${(userContext?.messages || []).join('\n')}

User details:
${JSON.stringify(userContext?.userInfo || {}, null, 2)}

User message: ${userMessage}

Reply:
        `.trim();

        const url = `${AI_ENDPOINT}?text=${encodeURIComponent(prompt)}`;
        const response = await fetch(url, {
            signal: controller ? controller.signal : undefined,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });

        if (!response.ok) {
            throw new Error(`API call failed with HTTP ${response.status}`);
        }

        const data = await response.json();
        if (!data?.status || !data?.result) {
            throw new Error('Invalid API response');
        }

        const cleanedResponse = String(data.result)
            .trim()
            .replace(/\bwinks\b/gi, '😉')
            .replace(/\beye roll\b/gi, '🙄')
            .replace(/\bshrug\b/gi, '🤷‍♂️')
            .replace(/\braises eyebrow\b/gi, '🤨')
            .replace(/\bsmiles\b/gi, '😊')
            .replace(/\blaughs\b/gi, '😂')
            .replace(/\bcries\b/gi, '😢')
            .replace(/\bthinks\b/gi, '🤔')
            .replace(/\bsleeps\b/gi, '😴')
            .replace(/^(?:IMPORTANT RULES|TONE & PERSONALITY|Recent messages|User details|User message|Reply):.*$/gmi, '')
            .replace(/\n\s*\n/g, '\n')
            .trim();

        return cleanedResponse || null;
    } catch (error) {
        console.error('[CHATBOT] AI API error:', error?.message || error);
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

module.exports = {
    handleChatbotCommand,
    handleChatbotResponse
};
