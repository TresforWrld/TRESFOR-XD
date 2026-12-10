/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/university.js
 * Description : Scholarly dictionary word lookup, IEEE/APA citation builder,
 *               study summary notes, and academic essay outline generator.
 * ============================================================================ */

const axios = require('axios');
const { formatCard, formatError } = require('../lib/uiFormat');

async function defineWordCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const word = (Array.isArray(args) ? args.join(' ') : String(args || '')).trim();
        if (!word) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('📖 𝐒𝐂𝐇𝐎𝐋𝐀𝐑 𝐃𝐈𝐂𝐓𝐈𝐎𝐍𝐀𝐑𝐘', [
                        'Usage   : *.define <word>*',
                        'Example : *.define epistemology*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        const cleanWord = word.split(/\s+/)[0].replace(/[^a-zA-Z-]/g, '');
        const res = await axios.get(
            `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`,
            { timeout: 10000 }
        );

        const entry = Array.isArray(res?.data) ? res.data[0] : null;
        const firstMeaning = entry?.meanings?.[0];
        const firstDef = firstMeaning?.definitions?.[0];

        if (!entry || !firstDef) {
            await sock.sendMessage(
                chatId,
                { text: formatError('🔍 𝐍𝐎𝐓 𝐅𝐎𝐔𝐍𝐃', `No scholarly definition found for "${cleanWord}".`) },
                { quoted: message }
            );
            return;
        }

        const phonetic = entry.phonetic || entry.phonetics?.find((p) => p?.text)?.text || 'N/A';
        const pos = firstMeaning.partOfSpeech || 'term';
        const synonyms = Array.isArray(firstMeaning.synonyms) && firstMeaning.synonyms.length
            ? firstMeaning.synonyms.slice(0, 5).join(', ')
            : 'N/A';

        const lines = [
            `Term       : *${entry.word}*`,
            `Phonetic   : ${phonetic}`,
            `POS        : ${pos}`,
            `Definition : ${firstDef.definition}`
        ];
        if (firstDef.example) lines.push(`Example    : "${firstDef.example}"`);
        lines.push(`Synonyms   : ${synonyms}`);

        await sock.sendMessage(
            chatId,
            { text: formatCard('📖 𝐒𝐂𝐇𝐎𝐋𝐀𝐑 𝐃𝐈𝐂𝐓𝐈𝐎𝐍𝐀𝐑𝐘', lines, { includeFooterEmoji: false }) },
            { quoted: message }
        );
    } catch (err) {
        console.error('[DEFINE] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐃𝐈𝐂𝐓𝐈𝐎𝐍𝐀𝐑𝐘 𝐄𝐑𝐑𝐎𝐑', `Could not look up "${args}". Try another word.`) },
            { quoted: message }
        );
    }
}

async function citeCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        // Expected format: Author | Year | Title | Source/Journal
        const raw = (Array.isArray(args) ? args.join(' ') : String(args || '')).trim();
        if (!raw || !raw.includes('|')) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('🧾 𝐂𝐈𝐓𝐀𝐓𝐈𝐎𝐍 𝐁𝐔𝐈𝐋𝐃𝐄𝐑', [
                        'Usage   : *.cite Author | Year | Title | Source*',
                        'Example : *.cite K. Laudon | 2024 | Management Information Systems | Pearson*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        const [author = 'Author', year = 'n.d.', title = 'Untitled', source = 'Journal/Publisher'] =
            raw.split('|').map((s) => s.trim());

        const ieee = `${author}, "${title}," *${source}*, ${year}.`;
        const apa = `${author} (${year}). *${title}*. ${source}.`;

        await sock.sendMessage(
            chatId,
            {
                text: formatCard('🧾 𝐀𝐂𝐀𝐃𝐄𝐌𝐈𝐂 𝐂𝐈𝐓𝐀𝐓𝐈𝐎𝐍𝐒', [
                    `IEEE : ${ieee}`,
                    `APA  : ${apa}`
                ], { includeFooterEmoji: false })
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[CITE] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐂𝐈𝐓𝐄 𝐄𝐑𝐑𝐎𝐑', 'Could not format citation.') },
            { quoted: message }
        );
    }
}

async function outlineCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const topic = (Array.isArray(args) ? args.join(' ') : String(args || '')).trim();
        if (!topic) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('📝 𝐄𝐒𝐒𝐀𝐘 𝐎𝐔𝐓𝐋𝐈𝐍𝐄', [
                        'Usage   : *.outline <essay or research topic>*',
                        'Example : *.outline Impact of Cloud Computing in Universities*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        await sock.sendMessage(
            chatId,
            {
                text: formatCard('📝 𝐀𝐂𝐀𝐃𝐄𝐌𝐈𝐂 𝐎𝐔𝐓𝐋𝐈𝐍𝐄', [
                    `Topic : *${topic}*`,
                    '1. Introduction (Context, problem statement, thesis)',
                    '2. Literature / Conceptual Background',
                    '3. Core Analysis & Argumentation',
                    '4. Practical Implications & Limitations',
                    '5. Conclusion & References (IEEE/APA)'
                ], { includeFooterEmoji: false })
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[OUTLINE] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐎𝐔𝐓𝐋𝐈𝐍𝐄 𝐄𝐑𝐑𝐎𝐑', 'Could not generate outline.') },
            { quoted: message }
        );
    }
}

module.exports = {
    defineWordCommand,
    citeCommand,
    outlineCommand
};
