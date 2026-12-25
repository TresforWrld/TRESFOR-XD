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
const { sendOptionMenu, getChoice } = require('../lib/downloadOptions');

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
    if (clean === 'txt' || clean === 'text' || clean === 'plain') return 'txt';
    if (clean === 'md' || clean === 'markdown') return 'md';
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

    try {
        const ssUrl = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=${limit}&fields=title,year,authors,abstract,openAccessPdf,externalIds,venue`;
        const ssRes = await axios.get(ssUrl, { timeout: HTTP_TIMEOUT_MS });
        for (const w of (ssRes.data?.data || [])) {
            if (items.some((i) => i.title.toLowerCase() === String(w.title || '').toLowerCase())) continue;
            items.push({
                title: w.title || 'Untitled Document',
                year: w.year || 'n.d.',
                authors: (w.authors || []).map((a) => a?.name).filter(Boolean),
                venue: w.venue || 'Semantic Scholar',
                doi: w.externalIds?.DOI ? `https://doi.org/${w.externalIds.DOI}` : '',
                pdfUrl: w.openAccessPdf?.url || '',
                url: w.externalIds?.DOI ? `https://doi.org/${w.externalIds.DOI}` : '',
                abstract: w.abstract || ''
            });
        }
    } catch (err) {
        console.warn('[DOCFIND] Semantic Scholar warning:', err?.message || err);
    }

    if (items.length < limit) {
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

function stripLinks(text) {
    return String(text || '')
        .replace(/https?:\/\/\S+/gi, '')
        .replace(/www\.\S+/gi, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
}

async function fetchFullText(docItem) {
    // Europe PMC full text (open access papers): search by title, then
    // pull the full-text XML and strip it to readable text.
    try {
        const q = encodeURIComponent(`TITLE:"${String(docItem.title).replace(/"/g, '')}"`);
        const search = await axios.get(
            `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${q}&format=json&pageSize=3&resultType=core`,
            { timeout: 12000, headers: { 'User-Agent': 'TRESFOR-XD-Bot/1.0' } }
        );
        const hits = search.data?.resultList?.result || [];
        for (const hit of hits) {
            const id = hit.pmcid || (hit.source && hit.id ? `${hit.source}/${hit.id}` : '');
            if (!id) continue;
            try {
                const ft = await axios.get(
                    `https://www.ebi.ac.uk/europepmc/webservices/rest/${id}/fullTextXML`,
                    { timeout: 15000, responseType: 'text', headers: { 'User-Agent': 'TRESFOR-XD-Bot/1.0' } }
                );
                const xml = String(ft.data || '');
                if (xml.length < 2000) continue;
                const text = xml
                    .replace(/<\/(p|sec|title|abstract|li|tr)>/gi, '\n\n')
                    .replace(/<[^>]+>/g, ' ')
                    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
                    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
                    .replace(/[ \t]+/g, ' ')
                    .replace(/\n{3,}/g, '\n\n')
                    .trim();
                if (text.length > 1500) return stripLinks(text);
            } catch (_) {}
        }
    } catch (err) {
        console.warn('[DOCFIND] Europe PMC full text warning:', err?.message || err);
    }
    return '';
}

function buildDocumentText(docItem, format, fullText = '') {
    const authorList = docItem.authors?.length ? docItem.authors.join(', ') : 'Unknown Author';
    const abstractSection = stripLinks(fullText || docItem.abstract || 'Abstract not indexed in open metadata.');
    const bodyHeading = fullText ? 'FULL CONTENT' : 'SUMMARY / ABSTRACT';

    if (format === 'md') {
        return [
            `# ${docItem.title}`,
            '',
            `- **Authors:** ${authorList}`,
            `- **Year:** ${docItem.year}`,
            `- **Source/Venue:** ${docItem.venue}`,
            '',
            `## ${bodyHeading}`,
            abstractSection
        ].join('\n');
    }

    return [
        `TITLE: ${docItem.title}`,
        `AUTHORS: ${authorList}`,
        `YEAR: ${docItem.year}`,
        `SOURCE: ${docItem.venue}`,
        '',
        `${bodyHeading}:`,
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

function makeSimplePdf(title, bodyText) {
    const esc = (t) => String(t).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
        .replace(/[^\x20-\x7E]/g, '');
    const lines = [];
    for (const raw of `${title}\n\n${bodyText}`.split('\n')) {
        let line = raw;
        while (line.length > 92) { lines.push(line.slice(0, 92)); line = line.slice(92); }
        lines.push(line);
    }
    const pages = [];
    for (let i = 0; i < lines.length; i += 46) pages.push(lines.slice(i, i + 46));
    if (!pages.length) pages.push([]);
    let pdf = '%PDF-1.4\n';
    const offsets = [];
    const addObj = (content) => {
        offsets.push(Buffer.byteLength(pdf));
        pdf += `${offsets.length} 0 obj\n${content}\nendobj\n`;
        return offsets.length;
    };
    const fontId = 3 + pages.length * 2;
    addObj('<< /Type /Catalog /Pages 2 0 R >>');
    addObj(`<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
    pages.forEach((pageLines, i) => {
        const stream = ['BT /F1 11 Tf 48 792 Td 14 TL',
            ...pageLines.map((l, j) => `${j ? 'T* ' : ''}(${esc(l)}) Tj`),
            'ET'].join('\n');
        addObj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents ${4 + i * 2} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`);
        addObj(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    });
    addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    const xrefAt = Buffer.byteLength(pdf);
    pdf += `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
    for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
    pdf += `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
    return Buffer.from(pdf, 'latin1');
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
                { lines: [`⬇️ Downloading full PDF: *${docItem.title}*...`] },
                { lines: ['⚙️ Preparing PDF attachment...', 'Almost ready...'] }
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

        // Fallback: build a full PDF from the paper's full text
        const fullText = await fetchFullText(docItem);
        const bodyText = buildDocumentText(docItem, 'txt', fullText);
        await sock.sendMessage(
            chatId,
            {
                document: makeSimplePdf(docItem.title, bodyText),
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
            [{ lines: ['✅ Sent full document content.'] }],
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
            { lines: [`⚙️ Packaging *.${chosenFmt}* file...`, 'Almost ready...'] }
        ],
        existingMsg
    );

    const fullText = await fetchFullText(docItem);
    const fileContent = buildDocumentText(docItem, chosenFmt === 'txt' ? 'txt' : chosenFmt, fullText);
    if (chosenFmt === 'txt') {
        for (let i = 0; i < fileContent.length; i += 6000) {
            await sock.sendMessage(chatId, { text: fileContent.slice(i, i + 6000) }, { quoted: message });
        }
        return;
    }
    if (chosenFmt === 'pdf') {
        await sock.sendMessage(chatId, {
            document: makeSimplePdf(docItem.title, fileContent),
            mimetype: 'application/pdf',
            fileName: `${slug}.pdf`,
            caption: `📄 *${docItem.title}* (${docItem.year})`
        }, { quoted: message });
        return;
    }
    const ext = chosenFmt === 'doc' ? 'doc' : 'md';
    const mime = chosenFmt === 'doc' ? 'application/msword' : 'text/plain';

    await sock.sendMessage(
        chatId,
        {
            document: Buffer.from(fileContent, 'utf8'),
            mimetype: mime,
            fileName: `${slug}.${ext}`,
            caption: `📄 *${docItem.title}* (${docItem.year})`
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
                { lines: [`Matching papers & links for *${topic}*...`, 'Almost ready...'] }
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
            return `${idx + 1}. *${r.title}* (${r.year}) — ${firstAuthor}`;
        });

        await sendOptionMenu(sock, chatId, {
            text: `📄 Found documents for *${topic}*:\n${listLines.join('\n')}\n\nChoose a document:`,
            options: results.map((r, idx) => ({
                id: `doc:${idx + 1}`,
                title: `${idx + 1}. ${r.title}`.slice(0, 24),
                description: `${r.year} • ${r.authors?.[0] || 'Unknown'}`
            })),
            quoted: message,
            buttonText: 'Choose a document'
        });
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

        const docChoice = getChoice(message, 'doc');
        if (docChoice && !pending.pickedItem) {
            const item = pending.items?.[Number(docChoice) - 1];
            if (!item) return false;
            pending.pickedItem = item;
            pending.expiresAt = Date.now() + PENDING_DOC_TTL_MS;
            await sendOptionMenu(sock, chatId, {
                text: `📄 *${item.title}* (${item.year})\nChoose format:`,
                options: [
                    { id: 'docfmt:txt', title: '📝 Plain Text', description: 'Read in chat' },
                    { id: 'docfmt:pdf', title: '📕 PDF', description: 'PDF document' },
                    { id: 'docfmt:doc', title: '📘 Doc', description: 'Word document' }
                ],
                quoted: message,
                buttonText: 'Choose format'
            });
            return true;
        }

        const fmtChoice = getChoice(message, 'docfmt');
        if (fmtChoice && pending.pickedItem) {
            const item = pending.pickedItem;
            pendingDocSearches.delete(key);
            await deliverDocumentItem(sock, chatId, message, item, fmtChoice, null);
            return true;
        }

        const match = text.match(/^(?:[1-3]|\b(?:pdf|doc|docx|word|md|markdown|txt|text|plain)\b)(?:\s+(?:pdf|doc|docx|word|md|markdown|txt|text|plain))?$/i);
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
