const fetch = require('node-fetch');

const LANGUAGES = {
    en: 'English',
    fr: 'French',
    es: 'Spanish',
    de: 'German',
    it: 'Italian',
    pt: 'Portuguese',
    ru: 'Russian',
    ja: 'Japanese',
    ko: 'Korean',
    zh: 'Chinese',
    ar: 'Arabic',
    hi: 'Hindi',
    sw: 'Swahili',
    zu: 'Zulu',
    xh: 'Xhosa',
    af: 'Afrikaans',
    nl: 'Dutch',
    tr: 'Turkish',
    pl: 'Polish',
    sv: 'Swedish',
    no: 'Norwegian',
    da: 'Danish',
    fi: 'Finnish',
    el: 'Greek',
    he: 'Hebrew',
    th: 'Thai',
    vi: 'Vietnamese',
    id: 'Indonesian',
    ms: 'Malay',
    bn: 'Bengali',
    ur: 'Urdu',
    fa: 'Persian',
    uk: 'Ukrainian',
    cs: 'Czech',
    ro: 'Romanian',
    hu: 'Hungarian'
};

function normalizeLanguage(input = '') {
    const raw = String(input).trim().toLowerCase();
    if (!raw) return { code: '', name: '' };

    if (LANGUAGES[raw]) {
        return { code: raw, name: LANGUAGES[raw] };
    }

    const byName = Object.entries(LANGUAGES).find(
        ([, langName]) => langName.toLowerCase() === raw
    );
    if (byName) {
        return { code: byName[0], name: byName[1] };
    }

    return { code: raw, name: raw.toUpperCase() };
}

function buildLanguageKeyLines() {
    const entries = Object.entries(LANGUAGES).map(([code, name]) => `${code}=${name}`);
    const lines = [];
    for (let i = 0; i < entries.length; i += 3) {
        lines.push(entries.slice(i, i + 3).join(' | '));
    }
    return lines;
}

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

function isValidTranslationText(text = '') {
    const cleaned = String(text).trim();
    if (!cleaned) return false;
    const upper = cleaned.toUpperCase();
    if (
        upper.includes('INVALID SOURCE LANGUAGE') ||
        upper.includes('MYMEMORY WARNING') ||
        upper.startsWith('ERROR:')
    ) {
        return false;
    }
    return true;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

async function handleTranslateCommand(sock, chatId, message, match) {
    try {
        await sock.presenceSubscribe(chatId);
        await sock.sendPresenceUpdate('composing', chatId);

        const rawMatch = String(match || '').trim();
        let textToTranslate = '';
        let langInput = '';

        const quotedMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        if (quotedMessage) {
            textToTranslate = quotedMessage.conversation ||
                quotedMessage.extendedTextMessage?.text ||
                quotedMessage.imageMessage?.caption ||
                quotedMessage.videoMessage?.caption ||
                '';

            langInput = rawMatch;
        } else {
            const args = rawMatch ? rawMatch.split(/\s+/) : [];
            if (args.length < 2) {
                return sock.sendMessage(chatId, {
                    text: formatTranslateBanner([
                        '𝐓𝐫𝐚𝐧𝐬𝐥𝐚𝐭𝐨𝐫 🌐',
                        '𝐑𝐞𝐩𝐥𝐲: .translat <code/lang> 𝐨𝐫 .translate <code/lang>',
                        '𝐃𝐢𝐫𝐞𝐜𝐭: .translat <text> <code/lang>',
                        '𝐄𝐱𝐚𝐦𝐩𝐥𝐞: .translat hello sw',
                        '𝐊𝐞𝐲 :',
                        ...buildLanguageKeyLines()
                    ])
                }, { quoted: message });
            }

            langInput = args.pop();
            textToTranslate = args.join(' ');
        }

        if (!textToTranslate) {
            return sock.sendMessage(chatId, {
                text: formatTranslateBanner([
                    '❌ 𝐍𝐨 𝐭𝐞𝐱𝐭 𝐟𝐨𝐮𝐧𝐝 𝐭𝐨 𝐭𝐫𝐚𝐧𝐬𝐥𝐚𝐭𝐞.',
                    '𝐏𝐫𝐨𝐯𝐢𝐝𝐞 𝐭𝐞𝐱𝐭 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐦𝐞𝐬𝐬𝐚𝐠𝐞.'
                ])
            }, { quoted: message });
        }

        if (!langInput) {
            return sock.sendMessage(chatId, {
                text: formatTranslateBanner([
                    '❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐩𝐫𝐨𝐯𝐢𝐝𝐞 𝐚 𝐭𝐚𝐫𝐠𝐞𝐭 𝐥𝐚𝐧𝐠𝐮𝐚𝐠𝐞.',
                    '𝐄𝐱𝐚𝐦𝐩𝐥𝐞: .translat sw (𝐰𝐡𝐞𝐧 𝐫𝐞𝐩𝐥𝐲𝐢𝐧𝐠)',
                    '𝐊𝐞𝐲 :',
                    ...buildLanguageKeyLines()
                ])
            }, { quoted: message });
        }

        const { code: targetLang, name: targetLangName } = normalizeLanguage(langInput);
        let translatedText = null;
        let usedSource = '';

        // 1. Google Translate endpoint
        try {
            const response = await fetchWithTimeout(
                `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(textToTranslate)}`,
                {
                    headers: {
                        'User-Agent': 'Mozilla/5.0'
                    }
                }
            );
            if (response.ok) {
                const data = await response.json();
                if (Array.isArray(data?.[0])) {
                    const joined = data[0].map((part) => part?.[0] || '').join('').trim();
                    if (isValidTranslationText(joined)) {
                        translatedText = joined;
                        usedSource = '𝐆𝐨𝐨𝐠𝐥𝐞';
                    }
                }
            }
        } catch (e) {
            console.error('[TRANSLATE] API 1 failed:', e?.message || e);
        }

        // 2. MyMemory endpoint (requires explicit source language such as 'en', not 'auto')
        if (!translatedText) {
            try {
                const response = await fetchWithTimeout(
                    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(textToTranslate)}&langpair=en|${encodeURIComponent(targetLang)}`
                );
                if (response.ok) {
                    const data = await response.json();
                    const candidate = String(data?.responseData?.translatedText || '').trim();
                    const statusCode = Number(data?.responseStatus);
                    if ((!statusCode || statusCode === 200) && isValidTranslationText(candidate)) {
                        translatedText = candidate;
                        usedSource = '𝐌𝐲𝐌𝐞𝐦𝐨𝐫𝐲';
                    }
                }
            } catch (e) {
                console.error('[TRANSLATE] API 2 failed:', e?.message || e);
            }
        }

        // 3. Dreaded API fallback
        if (!translatedText) {
            try {
                const response = await fetchWithTimeout(
                    `https://api.dreaded.site/api/translate?text=${encodeURIComponent(textToTranslate)}&lang=${encodeURIComponent(targetLang)}`
                );
                if (response.ok) {
                    const data = await response.json();
                    const candidate = String(data?.translated || data?.result || '').trim();
                    if (isValidTranslationText(candidate)) {
                        translatedText = candidate;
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

        await sock.sendMessage(chatId, {
            text: formatTranslateBanner([
                `𝐋𝐚𝐧𝐠   : ${targetLangName} (${targetLang})`,
                `𝐄𝐧𝐠𝐢𝐧𝐞 : ${usedSource}`,
                `𝐓𝐞𝐱𝐭   : ${translatedText}`
            ])
        }, {
            quoted: message
        });

    } catch (error) {
        console.error('❌ Error in translate command:', error);
        await sock.sendMessage(chatId, {
            text: formatTranslateBanner([
                '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐭𝐫𝐚𝐧𝐬𝐥𝐚𝐭𝐞 𝐭𝐞𝐱𝐭.',
                '𝐑𝐞𝐩𝐥𝐲: .translat <code/lang> 𝐨𝐫 .translate <code/lang>',
                '𝐃𝐢𝐫𝐞𝐜𝐭: .translat <text> <code/lang>'
            ])
        }, {
            quoted: message
        });
    }
}

module.exports = {
    handleTranslateCommand
};
