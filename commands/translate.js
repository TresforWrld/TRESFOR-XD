const fetch = require('node-fetch');

function formatTranslateBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

async function handleTranslateCommand(sock, chatId, message, match) {
    try {
        // Show typing indicator
        await sock.presenceSubscribe(chatId);
        await sock.sendPresenceUpdate('composing', chatId);

        const rawMatch = String(match || '').trim();
        let textToTranslate = '';
        let lang = '';

        // Check if it's a reply
        const quotedMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        if (quotedMessage) {
            // Get text from quoted message
            textToTranslate = quotedMessage.conversation ||
                quotedMessage.extendedTextMessage?.text ||
                quotedMessage.imageMessage?.caption ||
                quotedMessage.videoMessage?.caption ||
                '';

            // Get language from command
            lang = rawMatch;
        } else {
            // Parse command arguments for direct message
            const args = rawMatch ? rawMatch.split(/\s+/) : [];
            if (args.length < 2) {
                return sock.sendMessage(chatId, {
                    text: formatTranslateBanner([
                        '𝐓𝐫𝐚𝐧𝐬𝐥𝐚𝐭𝐨𝐫 🌐',
                        '𝐑𝐞𝐩𝐥𝐲: .translate <lang> 𝐨𝐫 .trt <lang>',
                        '𝐃𝐢𝐫𝐞𝐜𝐭: .translate <text> <lang> 𝐨𝐫 .trt <text> <lang>',
                        '𝐄𝐱𝐚𝐦𝐩𝐥𝐞: .translate hello fr',
                        '𝐂𝐨𝐝𝐞𝐬: fr, es, de, it, pt, ru, ja, ko, zh, ar, hi'
                    ])
                }, { quoted: message });
            }

            lang = args.pop(); // Get language code
            textToTranslate = args.join(' '); // Get text to translate
        }

        if (!textToTranslate) {
            return sock.sendMessage(chatId, {
                text: formatTranslateBanner([
                    '❌ 𝐍𝐨 𝐭𝐞𝐱𝐭 𝐟𝐨𝐮𝐧𝐝 𝐭𝐨 𝐭𝐫𝐚𝐧𝐬𝐥𝐚𝐭𝐞.',
                    '𝐏𝐫𝐨𝐯𝐢𝐝𝐞 𝐭𝐞𝐱𝐭 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐦𝐞𝐬𝐬𝐚𝐠𝐞.'
                ])
            }, { quoted: message });
        }

        if (!lang) {
            return sock.sendMessage(chatId, {
                text: formatTranslateBanner([
                    '❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐭𝐚𝐫𝐠𝐞𝐭 𝐥𝐚𝐧𝐠𝐮𝐚𝐠𝐞 𝐜𝐨𝐝𝐞.',
                    '𝐄𝐱𝐚𝐦𝐩𝐥𝐞: .translate fr (𝐰𝐡𝐞𝐧 𝐫𝐞𝐩𝐥𝐲𝐢𝐧𝐠)'
                ])
            }, { quoted: message });
        }

        const targetLang = lang.toLowerCase();

        // Try multiple translation APIs in sequence
        let translatedText = null;
        let usedSource = '';

        // Try API 1 (Google Translate API)
        try {
            const response = await fetch(
                `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(textToTranslate)}`
            );
            if (response.ok) {
                const data = await response.json();
                if (Array.isArray(data?.[0])) {
                    const joined = data[0].map((part) => part?.[0] || '').join('').trim();
                    if (joined) {
                        translatedText = joined;
                        usedSource = '𝐆𝐨𝐨𝐠𝐥𝐞';
                    }
                }
            }
        } catch (e) {
            console.error('[TRANSLATE] API 1 failed:', e?.message || e);
        }

        // If API 1 fails, try API 2 (MyMemory)
        if (!translatedText) {
            try {
                const response = await fetch(
                    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(textToTranslate)}&langpair=auto|${encodeURIComponent(targetLang)}`
                );
                if (response.ok) {
                    const data = await response.json();
                    if (data?.responseData?.translatedText) {
                        translatedText = String(data.responseData.translatedText).trim();
                        usedSource = '𝐌𝐲𝐌𝐞𝐦𝐨𝐫𝐲';
                    }
                }
            } catch (e) {
                console.error('[TRANSLATE] API 2 failed:', e?.message || e);
            }
        }

        // If API 2 fails, try API 3 (Dreaded)
        if (!translatedText) {
            try {
                const response = await fetch(
                    `https://api.dreaded.site/api/translate?text=${encodeURIComponent(textToTranslate)}&lang=${encodeURIComponent(targetLang)}`
                );
                if (response.ok) {
                    const data = await response.json();
                    if (data?.translated) {
                        translatedText = String(data.translated).trim();
                        usedSource = '𝐃𝐫𝐞𝐚𝐝𝐞𝐝';
                    }
                }
            } catch (e) {
                console.error('[TRANSLATE] API 3 failed:', e?.message || e);
            }
        }

        if (!translatedText) {
            throw new Error('All translation APIs failed');
        }

        // Send translation
        await sock.sendMessage(chatId, {
            text: formatTranslateBanner([
                `𝐋𝐚𝐧𝐠 : ${targetLang}`,
                `𝐄𝐧𝐠𝐢𝐧𝐞 : ${usedSource}`,
                `𝐓𝐞𝐱𝐭 : ${translatedText}`
            ])
        }, {
            quoted: message
        });

    } catch (error) {
        console.error('❌ Error in translate command:', error);
        await sock.sendMessage(chatId, {
            text: formatTranslateBanner([
                '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐭𝐫𝐚𝐧𝐬𝐥𝐚𝐭𝐞 𝐭𝐞𝐱𝐭.',
                '𝐑𝐞𝐩𝐥𝐲: .translate <lang> 𝐨𝐫 .trt <lang>',
                '𝐃𝐢𝐫𝐞𝐜𝐭: .translate <text> <lang> 𝐨𝐫 .trt <text> <lang>'
            ])
        }, {
            quoted: message
        });
    }
}

module.exports = {
    handleTranslateCommand
};
