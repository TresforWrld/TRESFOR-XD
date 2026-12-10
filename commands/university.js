/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/university.js
 * Description : Internet-backed university research commands (.define, .cite,
 *               .outline) using live dictionary & scholarly APIs (OpenAlex /
 *               Crossref) with 3s–7s single-message progress updates.
 * ============================================================================ */

const axios = require('axios');
const { formatCard, formatError } = require('../lib/uiFormat');
const { runSelfEditingProgress } = require('../lib/progressReporter');

const HTTP_TIMEOUT_MS = 12000;

function reconstructOpenAlexAbstract(invIndex) {
    if (!invIndex || typeof invIndex !== 'object') return '';
    const positions = [];
    for (const [word, idxs] of Object.entries(invIndex)) {
        if (!Array.isArray(idxs)) continue;
        for (const pos of idxs) {
            positions.push([pos, word]);
        }
    }
    positions.sort((a, b) => a[0] - b[0]);
    return positions.map(([, w]) => w).join(' ');
}

async function fetchDictionaryFromWeb(word) {
    const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`;
    const res = await axios.get(url, { timeout: HTTP_TIMEOUT_MS });
    const entry = Array.isArray(res.data) ? res.data[0] : null;
    if (!entry) return null;

    const meanings = [];
    for (const m of (entry.meanings || []).slice(0, 3)) {
        const partOfSpeech = m.partOfSpeech || 'term';
        const defs = (m.definitions || []).slice(0, 2).map((d, i) => {
            const ex = d.example ? ` (e.g. "${d.example}")` : '';
            return `${i + 1}. ${d.definition}${ex}`;
        });
        if (defs.length) {
            meanings.push(`*${partOfSpeech}*:\n${defs.join('\n')}`);
        }
    }

    return {
        word: entry.word || word,
        phonetic: entry.phonetic || '',
        meanings,
        sourceUrl: entry.sourceUrls?.[0] || url
    };
}

async function searchOpenAlexWorks(query, limit = 5) {
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${limit}`;
    const res = await axios.get(url, {
        timeout: HTTP_TIMEOUT_MS,
        headers: { 'User-Agent': 'TRESFOR-XD-Bot/1.0 (mailto:support@anicadetech.xyz)' }
    });
    const results = Array.isArray(res.data?.results) ? res.data.results : [];
    return results.map((w) => {
        const authors = (w.authorships || [])
            .map((a) => a?.author?.display_name)
            .filter(Boolean);
        const venue =
            w.primary_location?.source?.display_name ||
            w.host_venue?.display_name ||
            'Scholarly Repository';
        const link =
            w.open_access?.oa_url ||
            w.doi ||
            w.id ||
            '';
        return {
            title: w.title || 'Untitled Work',
            year: w.publication_year || 'n.d.',
            authors,
            venue,
            doi: w.doi || '',
            link,
            abstractText: reconstructOpenAlexAbstract(w.abstract_inverted_index)
        };
    });
}

async function searchCrossrefWorks(query, limit = 3) {
    const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(query)}&rows=${limit}`;
    const res = await axios.get(url, {
        timeout: HTTP_TIMEOUT_MS,
        headers: { 'User-Agent': 'TRESFOR-XD-Bot/1.0 (mailto:support@anicadetech.xyz)' }
    });
    const items = Array.isArray(res.data?.message?.items) ? res.data.message.items : [];
    return items.map((item) => {
        const title = Array.isArray(item.title) ? item.title[0] : (item.title || 'Untitled');
        const authors = (item.author || [])
            .map((a) => [a.given, a.family].filter(Boolean).join(' ').trim())
            .filter(Boolean);
        const year =
            item.published?.['date-parts']?.[0]?.[0] ||
            item['published-print']?.['date-parts']?.[0]?.[0] ||
            item['created']?.['date-parts']?.[0]?.[0] ||
            'n.d.';
        const venue = Array.isArray(item['container-title'])
            ? item['container-title'][0]
            : (item['container-title'] || 'Crossref Record');
        return {
            title,
            year,
            authors,
            venue,
            doi: item.DOI ? `https://doi.org/${item.DOI}` : '',
            link: item.URL || (item.DOI ? `https://doi.org/${item.DOI}` : '')
        };
    });
}

function formatIeeeFromRecord(rec) {
    const authorStr = rec.authors?.length
        ? rec.authors.slice(0, 4).join(', ') + (rec.authors.length > 4 ? ', et al.' : '')
        : 'Unknown Author';
    const yearStr = rec.year && rec.year !== 'n.d.' ? `, ${rec.year}` : '';
    const venueStr = rec.venue ? `, *${rec.venue}*` : '';
    const doiStr = rec.doi ? `, doi: ${rec.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}` : '';
    return `${authorStr}, "${rec.title}"${venueStr}${yearStr}${doiStr}.`;
}

function formatApaFromRecord(rec) {
    const authorStr = rec.authors?.length
        ? rec.authors.slice(0, 4).join(', ') + (rec.authors.length > 4 ? ', ...' : '')
        : 'Unknown Author';
    const yearPart = rec.year && rec.year !== 'n.d.' ? `(${rec.year})` : '(n.d.)';
    const venuePart = rec.venue ? ` *${rec.venue}*.` : '';
    const linkPart = rec.link ? ` ${rec.link}` : '';
    return `${authorStr} ${yearPart}. ${rec.title}.${venuePart}${linkPart}`;
}

async function defineWordCommand(sock, chatId, message, args = [], existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const word = (Array.isArray(args) ? args.join(' ') : String(args || '')).trim();
        if (!word) {
            await sock.sendMessage(
                chatId,
                { text: formatError('⚠️ 𝐖𝐎𝐑𝐃 𝐑𝐄𝐐𝐔𝐈𝐑𝐄𝐃', 'Usage: *.define <word>*') },
                { quoted: message }
            );
            return;
        }

        let entry = null;
        const progressMsg = await runSelfEditingProgress(
            sock,
            chatId,
            message,
            '📖 𝐃𝐈𝐂𝐓𝐈𝐎𝐍𝐀𝐑𝐘 𝐋𝐎𝐎𝐊𝐔𝐏',
            [
                {
                    lines: [
                        `Searching online dictionary for *${word}*...`,
                        'Source : Public Web Dictionary'
                    ]
                },
                {
                    delayMs: 3500,
                    lines: [
                        `Fetching definitions for *${word}*...`,
                        'Checking parts of speech & usage'
                    ]
                }
            ],
            existingMsg
        );

        try {
            entry = await fetchDictionaryFromWeb(word);
        } catch (err) {
            console.warn('[DEFINE] Fetch error:', err?.message || err);
        }

        if (!entry || !entry.meanings.length) {
            await runSelfEditingProgress(
                sock,
                chatId,
                message,
                '📖 𝐃𝐈𝐂𝐓𝐈𝐎𝐍𝐀𝐑𝐘 𝐋𝐎𝐎𝐊𝐔𝐏',
                [
                    {
                        lines: [
                            `No online dictionary entry found for *${word}*.`,
                            'Try checking spelling or searching a single English word.'
                        ]
                    }
                ],
                progressMsg
            );
            return;
        }

        await runSelfEditingProgress(
            sock,
            chatId,
            message,
            `📖 ${String(entry.word).toUpperCase()}`,
            [
                {
                    lines: [
                        entry.phonetic ? `Phonetic : *${entry.phonetic}*` : 'Source   : *Online Dictionary*',
                        '━━━━━━━━━━━━━━━━━━━━',
                        ...entry.meanings,
                        ...(entry.sourceUrl ? [`━━━━━━━━━━━━━━━━━━━━`, `Ref : ${entry.sourceUrl}`] : [])
                    ]
                }
            ],
            progressMsg
        );
    } catch (err) {
        console.error('[DEFINE] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐃𝐄𝐅𝐈𝐍𝐄 𝐄𝐑𝐑𝐎𝐑', 'Could not fetch word definition from the internet.') },
            { quoted: message }
        );
    }
}

async function citeCommand(sock, chatId, message, rawQuery = '', existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const query = String(rawQuery || '').replace(/\|/g, ' ').trim();
        if (!query) {
            await sock.sendMessage(
                chatId,
                { text: formatError('⚠️ 𝐐𝐔𝐄𝐑𝐘 𝐑𝐄𝐐𝐔𝐈𝐑𝐄𝐃', 'Usage: *.cite <paper title / DOI / topic>*') },
                { quoted: message }
            );
            return;
        }

        const progressMsg = await runSelfEditingProgress(
            sock,
            chatId,
            message,
            '📚 𝐂𝐈𝐓𝐀𝐓𝐈𝐎𝐍 𝐋𝐎𝐎𝐊𝐔𝐏',
            [
                {
                    lines: [
                        `Querying OpenAlex & Crossref for *${query}*...`,
                        'Fetching verified bibliographic records'
                    ]
                },
                {
                    delayMs: 3500,
                    lines: [
                        'Matching authors, publication year & DOI...',
                        'Formatting IEEE & APA references'
                    ]
                }
            ],
            existingMsg
        );

        let records = [];
        try {
            records = await searchOpenAlexWorks(query, 2);
        } catch (_) {}

        if (!records.length) {
            try {
                records = await searchCrossrefWorks(query, 2);
            } catch (_) {}
        }

        if (!records.length) {
            await runSelfEditingProgress(
                sock,
                chatId,
                message,
                '📚 𝐂𝐈𝐓𝐀𝐓𝐈𝐎𝐍 𝐋𝐎𝐎𝐊𝐔𝐏',
                [
                    {
                        lines: [
                            `No matching scholarly record found on OpenAlex/Crossref for *${query}*.`,
                            'Try entering the exact paper title or DOI.'
                        ]
                    }
                ],
                progressMsg
            );
            return;
        }

        const top = records[0];
        await runSelfEditingProgress(
            sock,
            chatId,
            message,
            '📚 𝐕𝐄𝐑𝐈𝐅𝐈𝐄𝐃 𝐂𝐈𝐓𝐀𝐓𝐈𝐎𝐍',
            [
                {
                    lines: [
                        `*Title* : ${top.title}`,
                        `*Year*  : ${top.year}`,
                        '*IEEE*:',
                        formatIeeeFromRecord(top),
                        '*APA*:',
                        formatApaFromRecord(top),
                        ...(top.link ? [`*Link*  : ${top.link}`] : [])
                    ]
                }
            ],
            progressMsg
        );
    } catch (err) {
        console.error('[CITE] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐂𝐈𝐓𝐄 𝐄𝐑𝐑𝐎𝐑', 'Could not retrieve citation metadata from the internet.') },
            { quoted: message }
        );
    }
}

async function outlineCommand(sock, chatId, message, rawTopic = '', existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const topic = String(rawTopic || '').trim();
        if (!topic) {
            await sock.sendMessage(
                chatId,
                { text: formatError('⚠️ 𝐓𝐎𝐏𝐈𝐂 𝐑𝐄𝐐𝐔𝐈𝐑𝐄𝐃', 'Usage: *.outline <research topic>*') },
                { quoted: message }
            );
            return;
        }

        const progressMsg = await runSelfEditingProgress(
            sock,
            chatId,
            message,
            '🗂️ 𝐋𝐈𝐓𝐄𝐑𝐀𝐓𝐔𝐑𝐄 𝐎𝐔𝐓𝐋𝐈𝐍𝐄',
            [
                {
                    lines: [
                        `Searching OpenAlex literature for *${topic}*...`,
                        'Pulling real published papers & sources'
                    ]
                },
                {
                    delayMs: 3500,
                    lines: [
                        `Organizing retrieved papers on *${topic}*...`,
                        'Extracting real titles, years & links'
                    ]
                }
            ],
            existingMsg
        );

        let papers = [];
        try {
            papers = await searchOpenAlexWorks(topic, 5);
        } catch (err) {
            console.warn('[OUTLINE] OpenAlex error:', err?.message || err);
        }

        if (!papers.length) {
            await runSelfEditingProgress(
                sock,
                chatId,
                message,
                '🗂️ 𝐋𝐈𝐓𝐄𝐑𝐀𝐓𝐔𝐑𝐄 𝐎𝐔𝐓𝐋𝐈𝐍𝐄',
                [
                    {
                        lines: [
                            `No online scholarly works found for *${topic}*.`,
                            'Try broader academic keywords.'
                        ]
                    }
                ],
                progressMsg
            );
            return;
        }

        const paperLines = papers.map((p, idx) => {
            const firstAuthor = p.authors?.[0] || 'Unknown Author';
            const linkPart = p.link ? `\n   ↳ ${p.link}` : '';
            return `${idx + 1}. *${p.title}* (${p.year}) — ${firstAuthor}, _${p.venue}_${linkPart}`;
        });

        await runSelfEditingProgress(
            sock,
            chatId,
            message,
            `🗂️ 𝐒𝐎𝐔𝐑𝐂𝐄 𝐎𝐔𝐓𝐋𝐈𝐍𝐄: ${topic.toUpperCase()}`,
            [
                {
                    lines: [
                        `Retrieved *${papers.length}* real works from OpenAlex:`,
                        '━━━━━━━━━━━━━━━━━━━━',
                        ...paperLines
                    ]
                }
            ],
            progressMsg
        );
    } catch (err) {
        console.error('[OUTLINE] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐎𝐔𝐓𝐋𝐈𝐍𝐄 𝐄𝐑𝐑𝐎𝐑', 'Could not fetch research sources from the internet.') },
            { quoted: message }
        );
    }
}

module.exports = {
    defineWordCommand,
    citeCommand,
    outlineCommand
};
