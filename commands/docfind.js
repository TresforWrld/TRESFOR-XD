/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/docfind.js
 * Description : Searches real academic/research works on OpenAlex & Crossref,
 *               supports 1/2/3 + pdf/doc/md selection replies, and sends
 *               compiled/linked documents with 3s–7s single-message progress.
 * ============================================================================ */

const axios = require('axios');
const { formatCard, formatError } = require('../lib/uiFormat');
const { runSelfEditingProgress } = require('../lib/progressReporter');

const HTTP_TIMEOUT_MS = 12000;
const PENDING_DOC_TTL_MS = 5 * 60 * 1000;
const pendingDocSearches = new Map();

function getPendingKey(chatId, senderId) {
    return `${chatId}::${String(senderId || '').split('@')[0].split(':')[0]}`;
}

function reconstructAbstract(invIndex) {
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

function normalizeFormat(token = '') {
    const clean = String(token || '').trim().toLowerCase().replace(/^\.+/, '');
    if (clean === 'pdf') return 'pdf';
    if (clean === 'doc' || clean === 'docx' || clean === 'word') return 'doc';
    if (clean === 'md' || clean === 'markdown' || clean === 'txt') return 'md';
    return null;
}

function parseDocFindArgs(args = []) {
    const tokens = Array.isArray(args)
        ? args.map((s) => String(s).trim()).filter(Boolean)
        : String(args || '').trim().split(/\s+/).filter(Boolean);

    let preferredFormat = null;
    const queryTokens = [];
    for (const tok of tokens) {
        const fmt = normalizeFormat(tok);
        if (!preferredFormat && fmt) {
            preferredFormat = fmt;
        } else {
            queryTokens.push(tok);
        }
    }

    return {
        topic: queryTokens.join(' ').trim(),
        preferredFormat: preferredFormat || 'md'
    };
}

async function searchInternetDocs(query, limit = 3) {
    const items = [];

    try {
        const oaUrl = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${limit}`;
        const oaRes = await axios.get(oaUrl, {
            timeout: HTTP_TIMEOUT_MS,
            headers: { 'User-Agent': 'TRESFOR-XD-Bot/1.0 (mailto:support@anicadetech.xyz)' }
        });
        const oaResults = Array.isArray(oaRes.data?.results) ? oaRes.data.results : [];
        for (const w of oaResults) {
            const authors = (w.authorships || []).map((a) => a?.author?.display_name).filter(Boolean);
            const venue = w.primary_location?.source?.display_name || w.host_venue?.display_name || 'OpenAlex';
            const pdfUrl = w.open_access?.oa_url || w.best_oa_location?.pdf_url || '';
            const landingUrl = w.doi || pdfUrl || w.id || '';
            items.push({
                title: w.title || 'Untitled Document',
                year: w.publication_year || 'n.d.',
                authors,
                venue,
                doi: w.doi || '',
                pdfUrl,
                url: landingUrl,
                abstract: reconstructAbstract(w.abstract_inverted_index)
            });
        }
    } catch (err) {
        console.warn('[DOCFIND] OpenAlex search warning:', err?.message || err);
    }

    if (!items.length) {
        try {
            const crUrl = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(query)}&rows=${limit}`;
            const crRes = await axios.get(crUrl, {
                timeout: HTTP_TIMEOUT_MS,
                headers: { 'User-Agent': 'TRESFOR-XD-Bot/1.0 (mailto:support@anicadetech.xyz)' }
            });
            const crItems = Array.isArray(crRes.data?.message?.items) ? crRes.data.message.items : [];
            for (const item of crItems) {
                const title = Array.isArray(item.title) ? item.title[0] : (item.title || 'Untitled Document');
                const authors = (item.author || [])
                    .map((a) => [a.given, a.family].filter(Boolean).join(' ').trim())
                    .filter(Boolean);
                const year =
                    item.published?.['date-parts']?.[0]?.[0] ||
                    item['published-print']?.['date-parts']?.[0]?.[0] ||
                    'n.d.';
                const venue = Array.isArray(item['container-title'])
                    ? item['container-title'][0]
                    : (item['container-title'] || 'Crossref');
                const doiUrl = item.DOI ? `https://doi.org/${item.DOI}` : '';
                items.push({
                    title,
                    year,
                    authors,
                    venue,
                    doi: doiUrl,
                    pdfUrl: '',
                    url: item.URL || doiUrl,
                    abstract: ''
                });
            }
        } catch (err) {
            console.warn('[DOCFIND] Crossref search warning:', err?.message || err);
        }
    }

    return items.slice(0, limit);
}

function buildDocumentText(docItem, format) {
    const authorList = docItem.authors?.length ? docItem.authors.join(', ') : 'Unknown Author';
    const abstractSection = docItem.abstract ? docItem.abstract : 'Abstract not indexed in open metadata.';
    const sourceLink = docItem.pdfUrl || docItem.url || 'N/A';

    if (format === 'md') {
        return [
            `# ${docItem.title}`,
            '',
            `- **Authors:** ${authorList}`,
            `- **Year:** ${docItem.year}`,
            `- **Source/Venue:** ${docItem.venue}`,
            `- **Link:** ${sourceLink}`,
            '',
            '## Summary / Abstract',
            abstractSection
        ].join('\n');
    }

    return [
        `TITLE: ${docItem.title}`,
        `AUTHORS: ${authorList}`,
        `YEAR: ${docItem.year}`,
        `SOURCE: ${docItem.venue}`,
        `LINK: ${sourceLink}`,
        '',
        'SUMMARY / ABSTRACT:',
        abstractSection
    ].join('\n');
}

function safeFileSlug(title = 'document') {
    return String(title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40) || 'research_doc';
}

async function deliverDocumentItem(sock, chatId, message, docItem, format, existingMsg = null) {
    const slug = safeFileSlug(docItem.title);
    const chosenFmt = normalizeFormat(format) || 'md';

    // If user requested PDF and an open-access PDF URL is available, try downloading it first
    if (chosenFmt === 'pdf' && docItem.pdfUrl) {
        const progressMsg = await runSelfEditingProgress(
            sock,
            chatId,
            message,
            '📥 𝐃𝐎𝐂𝐔𝐌𝐄𝐍𝐓 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃',
            [
                { lines: [`⬇️ Downloading PDF: *${docItem.title}*...`, `Source : ${docItem.pdfUrl}`] },
                { delayMs: 3500, lines: ['⚙️ Preparing PDF attachment...', 'Almost ready...'] }
            ],
            existingMsg
        );

        try {
            const pdfRes = await axios.get(docItem.pdfUrl, {
                responseType: 'arraybuffer',
                timeout: 15000,
                maxContentLength: 20 * 1024 * 1024,
                headers: { 'User-Agent': 'TRESFOR-XD-Bot/1.0' }
            });
            const contentType = String(pdfRes.headers?.['content-type'] || '').toLowerCase();
            const buf = Buffer.from(pdfRes.data);
            const looksLikePdf = contentType.includes('pdf') || buf.subarray(0, 4).toString('utf8') === '%PDF';

            if (looksLikePdf && buf.length > 100) {
                await sock.sendMessage(
                    chatId,
                    {
                        document: buf,
                        mimetype: 'application/pdf',
                        fileName: `${slug}.pdf`,
                        caption: `📄 *${docItem.title}* (${docItem.year})`
                    },
                    { quoted: message }
                );
                await runSelfEditingProgress(
                    sock,
                    chatId,
                    message,
                    '📥 𝐃𝐎𝐂𝐔𝐌𝐄𝐍𝐓 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃',
                    [{ lines: ['✅ PDF sent from internet source!'] }],
                    progressMsg
                );
                return;
            }
        } catch (err) {
            console.warn('[DOCFIND] Direct PDF download fallback:', err?.message || err);
        }

        // Fallback to sending formatted text/doc file + direct link if direct PDF binary wasn't returned
        const bodyText = buildDocumentText(docItem, 'md');
        await sock.sendMessage(
            chatId,
            {
                document: Buffer.from(bodyText, 'utf8'),
                mimetype: 'text/markdown',
                fileName: `${slug}.md`,
                caption: `📄 *${docItem.title}* (${docItem.year})\n🔗 Link: ${docItem.pdfUrl || docItem.url || 'N/A'}`
            },
            { quoted: message }
        );
        await runSelfEditingProgress(
            sock,
            chatId,
            message,
            '📥 𝐃𝐎𝐂𝐔𝐌𝐄𝐍𝐓 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃',
            [{ lines: ['✅ Sent document record & link (direct PDF binary unavailable).'] }],
            progressMsg
        );
        return;
    }

    const progressMsg = await runSelfEditingProgress(
        sock,
        chatId,
        message,
        '📥 𝐃𝐎𝐂𝐔𝐌𝐄𝐍𝐓 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃',
        [
            { lines: [`⬇️ Fetching *${docItem.title}* (${chosenFmt.toUpperCase()})...`, 'Source : Online Scholarly Index'] },
            { delayMs: 3500, lines: [`⚙️ Packaging *.${chosenFmt}* file...`, 'Almost ready...'] }
        ],
        existingMsg
    );

    const fileContent = buildDocumentText(docItem, chosenFmt);
    const ext = chosenFmt === 'doc' ? 'doc' : (chosenFmt === 'pdf' ? 'txt' : 'md');
    const mime = chosenFmt === 'doc' ? 'application/msword' : 'text/plain';

    await sock.sendMessage(
        chatId,
        {
            document: Buffer.from(fileContent, 'utf8'),
            mimetype: mime,
            fileName: `${slug}.${ext}`,
            caption: `📄 *${docItem.title}* (${docItem.year})\n🔗 ${docItem.url || docItem.doi || 'N/A'}`
        },
        { quoted: message }
    );

    await runSelfEditingProgress(
        sock,
        chatId,
        message,
        '📥 𝐃𝐎𝐂𝐔𝐌𝐄𝐍𝐓 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃',
        [{ lines: [`✅ Sent *${slug}.${ext}*!`] }],
        progressMsg
    );
}

async function docFindCommand(sock, chatId, message, args = [], existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const { topic, preferredFormat } = parseDocFindArgs(args);

        if (!topic) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatError(
                        '⚠️ 𝐓𝐎𝐏𝐈𝐂 𝐑𝐄𝐐𝐔𝐈𝐑𝐄𝐃',
                        'Usage: *.docfind <topic> [pdf|doc|md]*'
                    )
                },
                { quoted: message }
            );
            return;
        }

        const progressMsg = await runSelfEditingProgress(
            sock,
            chatId,
            message,
            '🔎 𝐃𝐎𝐂𝐔𝐌𝐄𝐍𝐓 𝐒𝐄𝐀𝐑𝐂𝐇',
            [
                { lines: [`Searching online scholarly repositories for *${topic}*...`, 'Sources : OpenAlex & Crossref'] },
                { delayMs: 3500, lines: [`Matching papers & links for *${topic}*...`, 'Almost ready...'] }
            ],
            existingMsg
        );

        const results = await searchInternetDocs(topic, 3);
        if (!results.length) {
            await runSelfEditingProgress(
                sock,
                chatId,
                message,
                '🔎 𝐃𝐎𝐂𝐔𝐌𝐄𝐍𝐓 𝐒𝐄𝐀𝐑𝐂𝐇',
                [{ lines: [`No online documents found for *${topic}*.`, 'Try a broader academic topic.'] }],
                progressMsg
            );
            return;
        }

        const senderId = message.key.participant || message.key.remoteJid;
        pendingDocSearches.set(getPendingKey(chatId, senderId), {
            items: results,
            preferredFormat,
            expiresAt: Date.now() + PENDING_DOC_TTL_MS
        });

        const listLines = results.map((r, idx) => {
            const firstAuthor = r.authors?.[0] || 'Unknown Author';
            const linkStr = r.pdfUrl || r.url || 'No direct link';
            return `${idx + 1}. *${r.title}* (${r.year}) — ${firstAuthor}\n   ↳ ${linkStr}`;
        });

        await runSelfEditingProgress(
            sock,
            chatId,
            message,
            '📄 𝐅𝐎𝐔𝐍𝐃 𝐃𝐎𝐂𝐔𝐌𝐄𝐍𝐓𝐒',
            [
                {
                    lines: [
                        `Top matches for *${topic}* (default format: *${preferredFormat}*):`,
                        '━━━━━━━━━━━━━━━━━━━━',
                        ...listLines,
                        '━━━━━━━━━━━━━━━━━━━━',
                        'Reply *1*, *2*, or *3* (optionally with *pdf*, *doc*, or *md*, e.g. *1 pdf*) within 5 mins.'
                    ]
                }
            ],
            progressMsg
        );
    } catch (err) {
        console.error('[DOCFIND] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐃𝐎𝐂𝐅𝐈𝐍𝐃 𝐄𝐑𝐑𝐎𝐑', 'Could not search online documents right now.') },
            { quoted: message }
        );
    }
}

async function handleDocFormatReply(sock, chatId, message, rawText = '') {
    try {
        const senderId = message?.key?.participant || message?.key?.remoteJid;
        const key = getPendingKey(chatId, senderId);
        const pending = pendingDocSearches.get(key);
        if (!pending) return false;

        if (Date.now() > pending.expiresAt) {
            pendingDocSearches.delete(key);
            return false;
        }

        const text = String(rawText || '').trim();
        const match = text.match(/^(?:[1-3]|\b(?:pdf|doc|docx|word|md|markdown|txt)\b)(?:\s+(?:pdf|doc|docx|word|md|markdown|txt))?$/i);
        if (!match) return false;

        const tokens = text.toLowerCase().split(/\s+/).filter(Boolean);
        let pickedIndex = 0;
        let chosenFmt = pending.preferredFormat || 'md';

        for (const tok of tokens) {
            if (/^[1-3]$/.test(tok)) {
                pickedIndex = Number(tok) - 1;
            } else {
                const fmt = normalizeFormat(tok);
                if (fmt) chosenFmt = fmt;
            }
        }

        const item = pending.items?.[pickedIndex];
        if (!item) return false;

        pendingDocSearches.delete(key);
        await deliverDocumentItem(sock, chatId, message, item, chosenFmt, null);
        return true;
    } catch (err) {
        console.error('[DOCFIND REPLY] Error:', err?.message || err);
        return false;
    }
}

module.exports = docFindCommand;
module.exports.handleDocFormatReply = handleDocFormatReply;
