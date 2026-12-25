/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/university.js
 * Description : Internet-backed university commands. Documents are always
 *               DOWNLOADED and SENT as real files (PDF / DOC / MD / ZIP) -
 *               links are used internally to fetch, never listed to users.
 *
 *   .define <word>                 dictionary lookup
 *   .cite <title|DOI|topic>        verified IEEE & APA reference
 *   .outline <topic>               literature list + real PDFs sent
 *   .docfind <topic> [pdf|doc|md]  finds & sends a real file
 *   .arxiv <topic>                 sends real arXiv papers (PDF)
 *   .gdrive <link> [pdf]           Google Docs/Sheets/Slides/Drive file or
 *                                  folder -> file, or ZIP for folders
 *   .wiki <topic>                  Wikipedia summary
 *   .synonym <word>                synonyms & antonyms
 *   .gpa <grade:credits ...>       GPA calculator
 *   (reminders live in commands/reminders.js)
 * ============================================================================ */

const axios = require('axios');
const settings = require('../settings');
const { formatError } = require('../lib/uiFormat');
const { runSelfEditingProgress } = require('../lib/progressReporter');
const { createZip } = require('../lib/zipLite');
const { guard } = require('../lib/noLinks');
const { sendOptionMenu, getChoice } = require('../lib/downloadOptions');

const uniPending = new Map(); // chatId:sender -> {kind, data, expiresAt}
function uniKey(chatId, message) {
    return `${chatId}:${message?.key?.participant || message?.key?.remoteJid || ''}`;
}
function setUniPending(chatId, message, kind, data) {
    uniPending.set(uniKey(chatId, message), { kind, data, expiresAt: Date.now() + 10 * 60 * 1000 });
}
function getUniPending(chatId, message, kind) {
    const entry = uniPending.get(uniKey(chatId, message));
    if (!entry || entry.kind !== kind || entry.expiresAt < Date.now()) return null;
    return entry.data;
}

async function handleUniversitySelection(sock, chatId, message) {
    // .cite style
    const citeChoice = getChoice(message, 'cite');
    if (citeChoice) {
        const top = getUniPending(chatId, message, 'cite');
        if (!top) return false;
        const lines = [`*Title* : ${top.title}`, `*Year*  : ${top.year}`];
        if (citeChoice === 'ieee' || citeChoice === 'both') lines.push('*IEEE*:', formatIeeeFromRecord(top));
        if (citeChoice === 'apa' || citeChoice === 'both') lines.push('*APA*:', formatApaFromRecord(top));
        await sock.sendMessage(chatId, { text: box('📚 VERIFIED CITATION', lines) }, { quoted: message });
        return true;
    }
    // .arxiv paper pick -> format selector
    const arxivChoice = getChoice(message, 'arxiv');
    if (arxivChoice) {
        const papers = getUniPending(chatId, message, 'arxiv');
        const paper = papers?.[Number(arxivChoice) - 1];
        if (!paper) return false;
        setUniPending(chatId, message, 'arxivfmt', paper);
        await sendOptionMenu(sock, chatId, {
            text: `📄 *${paper.title}* (${paper.year})\nHow do you want it?`,
            options: [
                { id: 'arxivfmt:pdf', title: '📕 PDF Paper', description: 'Full paper file' },
                { id: 'arxivfmt:txt', title: '📝 Plain Text', description: 'Abstract in chat' }
            ],
            quoted: message,
            buttonText: 'Choose format'
        });
        return true;
    }
    const arxivFmt = getChoice(message, 'arxivfmt');
    if (arxivFmt) {
        const paper = getUniPending(chatId, message, 'arxivfmt');
        if (!paper) return false;
        if (arxivFmt === 'txt') {
            await sock.sendMessage(chatId, {
                text: box('🔬 ARXIV PAPER', [
                    `*Title* : ${paper.title}`,
                    `*Year*  : ${paper.year}`,
                    `*Authors* : ${(paper.authors || []).join(', ') || 'Unknown'}`,
                    '',
                    paper.abstract || 'No abstract available.'
                ])
            }, { quoted: message });
            return true;
        }
        const file = await downloadRecordPdf(paper);
        if (file) {
            await sendDocument(sock, chatId, message, file.buffer, file.fileName, `📄 ${paper.title} (${paper.year})`);
        } else {
            await sock.sendMessage(chatId, { text: 'ℹ️ Could not download that PDF right now. Please try again.' }, { quoted: message });
        }
        return true;
    }
    // .define follow-ups
    const defineChoice = getChoice(message, 'define');
    if (defineChoice) {
        const word = getUniPending(chatId, message, 'define');
        if (!word) return false;
        if (defineChoice === 'syn') { await synonymCommand(sock, chatId, message, [word]); return true; }
        if (defineChoice === 'ant') { await antonymCommand(sock, chatId, message, [word]); return true; }
        if (defineChoice === 'ex') {
            await sock.sendMessage(chatId, {
                text: box(`📖 ${word.toUpperCase()}`, [`Try *.define ${word}* again for meanings, or *.synonym ${word}* for related words.`])
            }, { quoted: message });
            return true;
        }
    }
    return false;
}

const HTTP_TIMEOUT_MS = 12000;
const DOWNLOAD_TIMEOUT_MS = 60000;
const MAX_FILE_BYTES = 90 * 1024 * 1024;       // single download cap
const ZIP_PART_BYTES = 85 * 1024 * 1024;       // each .zip part stays under WhatsApp limit
const MAX_DRIVE_FILES = 150;
const MAX_DRIVE_DEPTH = 4;
const OUTLINE_MAX_PDFS = 3;
const ARXIV_MAX_PDFS = 2;
const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const API_UA = 'TRESFOR-XD-Bot/1.0 (mailto:support@anicadetech.xyz)';

/* ------------------------------- text helpers ------------------------------ */

// Same plain font as the command names, ALL CAPS (bold-unicode becomes ASCII).
function T(title) {
    return String(title || '').normalize('NFKC').toUpperCase();
}

function box(title, lines) {
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ ${T(title)}`,
        '┗━━━━━━━━━━━━━❥❥❥',
        ...lines.map((l) => (l === '' ? '' : `✩ ${l}`))
    ].join('\n');
}

function safeFileName(name, fallback = 'file') {
    const cleaned = String(name || '')
        .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 90);
    return cleaned || fallback;
}

function decodeHtml(s) {
    return String(s || '')
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
        .trim();
}

const MIME = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    zip: 'application/zip',
    md: 'text/markdown',
    txt: 'text/plain',
    rtf: 'application/rtf',
    csv: 'text/csv',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    mp3: 'audio/mpeg',
    mp4: 'video/mp4'
};

function mimeFor(fileName) {
    const ext = String(fileName).split('.').pop().toLowerCase();
    return MIME[ext] || 'application/octet-stream';
}

/* ------------------------------ network helpers ----------------------------- */

async function fetchBuffer(url, { maxBytes = MAX_FILE_BYTES, timeout = DOWNLOAD_TIMEOUT_MS, headers = {} } = {}) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout,
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        maxRedirects: 6,
        headers: { 'User-Agent': UA, ...headers },
        validateStatus: (s) => s >= 200 && s < 300
    });
    return { buffer: Buffer.from(res.data), headers: res.headers || {} };
}

function fileNameFromHeaders(headers) {
    const cd = headers?.['content-disposition'] || '';
    let m = cd.match(/filename\*=UTF-8''([^;]+)/i);
    if (m) {
        try { return decodeURIComponent(m[1].replace(/"/g, '')); } catch (_) { /* fall through */ }
    }
    m = cd.match(/filename="?([^";]+)"?/i);
    return m ? m[1] : '';
}

function looksLikeHtml(buf) {
    const head = buf.slice(0, 300).toString('utf8').trim().toLowerCase();
    return head.startsWith('<!doctype html') || head.startsWith('<html') || head.includes('<head');
}

function validateFile(kind, buf) {
    if (!buf || buf.length < 200) return false;
    if (kind === 'pdf') return buf.slice(0, 5).toString('latin1') === '%PDF-';
    if (kind === 'docx') return buf[0] === 0x50 && buf[1] === 0x4b; // PK
    if (kind === 'doc') {
        return (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) || (buf[0] === 0x50 && buf[1] === 0x4b);
    }
    if (kind === 'md') return !looksLikeHtml(buf) && !buf.slice(0, 2000).includes(0);
    return true;
}

async function sendDocument(sock, chatId, message, buffer, fileName, caption = '') {
    await sock.sendMessage(
        chatId,
        { document: buffer, mimetype: mimeFor(fileName), fileName, caption },
        { quoted: message }
    );
}

/* ---------------------------- scholarly sources ----------------------------- */

function reconstructOpenAlexAbstract(invIndex) {
    if (!invIndex || typeof invIndex !== 'object') return '';
    const positions = [];
    for (const [word, idxs] of Object.entries(invIndex)) {
        if (!Array.isArray(idxs)) continue;
        for (const pos of idxs) positions.push([pos, word]);
    }
    positions.sort((a, b) => a[0] - b[0]);
    return positions.map(([, w]) => w).join(' ');
}

async function searchOpenAlexWorks(query, limit = 5, { oaOnly = false } = {}) {
    const filter = oaOnly ? '&filter=open_access.is_oa:true' : '';
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${limit}${filter}`;
    const key = process.env.OPENALEX_API_KEY;
    const res = await axios.get(url + (key ? `&api_key=${encodeURIComponent(key)}` : ''), { timeout: HTTP_TIMEOUT_MS, headers: { 'User-Agent': API_UA } });
    const results = Array.isArray(res.data?.results) ? res.data.results : [];
    return results.map((w) => {
        const authors = (w.authorships || []).map((a) => a?.author?.display_name).filter(Boolean);
        const venue = w.primary_location?.source?.display_name || w.host_venue?.display_name || 'Scholarly Repository';
        return {
            title: w.title || 'Untitled Work',
            year: w.publication_year || 'n.d.',
            authors,
            venue,
            doi: w.doi || '',
            link: w.open_access?.oa_url || w.doi || w.id || '',
            pdfUrl: w.best_oa_location?.pdf_url || w.primary_location?.pdf_url || '',
            abstractText: reconstructOpenAlexAbstract(w.abstract_inverted_index)
        };
    });
}

async function searchCrossrefWorks(query, limit = 3) {
    const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(query)}&rows=${limit}`;
    const res = await axios.get(url, { timeout: HTTP_TIMEOUT_MS, headers: { 'User-Agent': API_UA } });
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
            link: item.URL || (item.DOI ? `https://doi.org/${item.DOI}` : ''),
            pdfUrl: ''
        };
    });
}

async function searchArxiv(query, limit = 5) {
    const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&start=0&max_results=${limit}&sortBy=relevance`;
    const res = await axios.get(url, { timeout: HTTP_TIMEOUT_MS, headers: { 'User-Agent': API_UA }, responseType: 'text' });
    const xml = String(res.data || '');
    return xml.split('<entry>').slice(1).map((chunk) => {
        const id = (chunk.match(/<id>([\s\S]*?)<\/id>/) || [])[1] || '';
        return {
            title: decodeHtml((chunk.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || 'Untitled').replace(/\s+/g, ' '),
            year: (chunk.match(/<published>(\d{4})/) || [])[1] || 'n.d.',
            authors: [...chunk.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => decodeHtml(m[1])),
            venue: 'arXiv',
            pdfUrl: id ? id.trim().replace('http://', 'https://').replace('/abs/', '/pdf/') : ''
        };
    });
}

/** Downloads a record's PDF (if it has one) and returns { buffer, fileName } or null. */
async function downloadRecordPdf(rec) {
    if (!rec?.pdfUrl) return null;
    try {
        const { buffer } = await fetchBuffer(rec.pdfUrl, { headers: { Accept: 'application/pdf' } });
        if (!validateFile('pdf', buffer)) return null;
        return { buffer, fileName: `${safeFileName(rec.title, 'paper')}.pdf` };
    } catch (_) {
        return null;
    }
}

/* ----------------------------- web file finder ------------------------------ */

const EXT_FILTERS = {
    pdf: { regex: /\.pdf$/i, operators: ['pdf'], kind: 'pdf' },
    doc: { regex: /\.(docx?|rtf)$/i, operators: ['docx', 'doc'], kind: 'doc' },
    md: { regex: /\.(md|markdown|txt)$/i, operators: ['md', 'txt'], kind: 'md' }
};

function urlPathOf(u) {
    try { return new URL(u).pathname; } catch (_) { return String(u).split('?')[0]; }
}

async function webSearchUrls(query) {
    const urls = [];
    try {
        const res = await axios.get('https://html.duckduckgo.com/html/', {
            params: { q: query },
            timeout: HTTP_TIMEOUT_MS,
            headers: { 'User-Agent': UA }
        });
        for (const m of String(res.data).matchAll(/uddg=([^&"']+)/g)) {
            try { urls.push(decodeURIComponent(m[1])); } catch (_) { /* skip */ }
        }
    } catch (err) {
        console.warn('[DOCFIND] DDG error:', err?.message || err);
    }
    if (urls.length < 3) {
        try {
            const res = await axios.get('https://www.bing.com/search', {
                params: { q: query, format: 'rss', count: 30 },
                timeout: HTTP_TIMEOUT_MS,
                headers: { 'User-Agent': UA }
            });
            for (const m of String(res.data).matchAll(/<link>(https?:[^<]+)<\/link>/g)) urls.push(decodeHtml(m[1]));
        } catch (err) {
            console.warn('[DOCFIND] Bing error:', err?.message || err);
        }
    }
    return urls;
}

async function findFileCandidates(topic, type) {
    const cfg = EXT_FILTERS[type];
    const candidates = [];

    if (type === 'pdf') {
        try {
            const works = await searchOpenAlexWorks(topic, 10, { oaOnly: true });
            for (const w of works) if (w.pdfUrl) candidates.push({ url: w.pdfUrl, title: w.title, year: w.year });
        } catch (err) {
            console.warn('[DOCFIND] OpenAlex error:', err?.message || err);
        }
    }

    for (const op of cfg.operators) {
        const urls = await webSearchUrls(`${topic} filetype:${op}`);
        for (const u of urls) {
            if (cfg.regex.test(urlPathOf(u))) {
                const base = decodeURIComponent(urlPathOf(u).split('/').pop() || '').replace(/\.[^.]+$/, '');
                candidates.push({ url: u, title: base || topic, year: '' });
            }
        }
        if (candidates.length >= 6) break;
    }

    const seen = new Set();
    return candidates.filter((c) => (seen.has(c.url) ? false : seen.add(c.url)));
}

/* ---------------------------- citation formatting --------------------------- */

function stripDoiUrl(doi) {
    return String(doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
}

function formatIeeeFromRecord(rec) {
    const authorStr = rec.authors?.length
        ? rec.authors.slice(0, 4).join(', ') + (rec.authors.length > 4 ? ', et al.' : '')
        : 'Unknown Author';
    const yearStr = rec.year && rec.year !== 'n.d.' ? `, ${rec.year}` : '';
    const venueStr = rec.venue ? `, *${rec.venue}*` : '';
    const doiStr = rec.doi ? `, doi: ${stripDoiUrl(rec.doi)}` : '';
    return `${authorStr}, "${rec.title}"${venueStr}${yearStr}${doiStr}.`;
}

function formatApaFromRecord(rec) {
    const authorStr = rec.authors?.length
        ? rec.authors.slice(0, 4).join(', ') + (rec.authors.length > 4 ? ', ...' : '')
        : 'Unknown Author';
    const yearPart = rec.year && rec.year !== 'n.d.' ? `(${rec.year})` : '(n.d.)';
    const venuePart = rec.venue ? ` *${rec.venue}*.` : '';
    const doiPart = rec.doi ? ` doi:${stripDoiUrl(rec.doi)}` : '';
    return `${authorStr} ${yearPart}. ${rec.title}.${venuePart}${doiPart}`;
}

/* ================================== .define ================================== */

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
        if (defs.length) meanings.push(`*${partOfSpeech}*:\n${defs.join('\n')}`);
    }
    return { word: entry.word || word, phonetic: entry.phonetic || '', meanings };
}

async function defineWordCommand(sock, chatId, message, args = [], existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const word = (Array.isArray(args) ? args.join(' ') : String(args || '')).trim();
        if (!word) {
            await sock.sendMessage(chatId, { text: formatError(T('⚠️ WORD REQUIRED'), 'Usage: *.define <word>*') }, { quoted: message });
            return;
        }

        let entry = null;
        const progressMsg = await runSelfEditingProgress(
            sock, chatId, message, T('📖 DICTIONARY LOOKUP'),
            [
                { lines: [`Searching online dictionary for *${word}*...`, 'Source : Public Web Dictionary'] },
                { lines: [`Fetching definitions for *${word}*...`, 'Checking parts of speech & usage'] }
            ],
            existingMsg
        );

        try {
            entry = await fetchDictionaryFromWeb(word);
        } catch (err) {
            console.warn('[DEFINE] Fetch error:', err?.message || err);
        }

        if (!entry || !entry.meanings.length) {
            await runSelfEditingProgress(sock, chatId, message, T('📖 DICTIONARY LOOKUP'), [
                { lines: [`No online dictionary entry found for *${word}*.`, 'Try checking spelling or searching a single English word.'] }
            ], progressMsg);
            return;
        }

        await runSelfEditingProgress(sock, chatId, message, T(`📖 ${entry.word}`), [
            {
                lines: [
                    entry.phonetic ? `Phonetic : *${entry.phonetic}*` : 'Source   : *Online Dictionary*',
                    '━━━━━━━━━━━━━━━━━━━━',
                    ...entry.meanings
                ]
            }
        ], progressMsg);
        setUniPending(chatId, message, 'define', entry.word || word);
        await sendOptionMenu(sock, chatId, {
            text: `📖 More on *${entry.word || word}*:`,
            options: [
                { id: 'define:syn', title: '🔁 Synonyms', description: 'Similar words' },
                { id: 'define:ant', title: '↔️ Antonyms', description: 'Opposite words' }
            ],
            quoted: message,
            buttonText: 'Choose an option'
        }).catch(() => {});
    } catch (err) {
        console.error('[DEFINE] Error:', err?.message || err);
        await sock.sendMessage(chatId, { text: formatError(T('❌ DEFINE ERROR'), 'Could not fetch word definition from the internet.') }, { quoted: message });
    }
}

/* ================================== .cite ==================================== */

async function citeCommand(sock, chatId, message, rawQuery = '', existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const query = String(rawQuery || '').replace(/\|/g, ' ').trim();
        if (!query) {
            await sock.sendMessage(chatId, { text: formatError(T('⚠️ QUERY REQUIRED'), 'Usage: *.cite <paper title / DOI / topic>*') }, { quoted: message });
            return;
        }

        const progressMsg = await runSelfEditingProgress(
            sock, chatId, message, T('📚 CITATION LOOKUP'),
            [
                { lines: [`Querying OpenAlex & Crossref for *${query}*...`, 'Fetching verified bibliographic records'] },
                { lines: ['Matching authors, publication year & DOI...', 'Formatting IEEE & APA references'] }
            ],
            existingMsg
        );

        let records = [];
        try { records = await searchOpenAlexWorks(query, 2); } catch (_) {}
        if (!records.length) {
            try { records = await searchCrossrefWorks(query, 2); } catch (_) {}
        }

        if (!records.length) {
            await runSelfEditingProgress(sock, chatId, message, T('📚 CITATION LOOKUP'), [
                { lines: [`No matching scholarly record found on OpenAlex/Crossref for *${query}*.`, 'Try entering the exact paper title or DOI.'] }
            ], progressMsg);
            return;
        }

        const top = records[0];
        setUniPending(chatId, message, 'cite', top);
        await sendOptionMenu(sock, chatId, {
            text: `📚 *${top.title}* (${top.year})\nWhich citation style?`,
            options: [
                { id: 'cite:apa', title: '📘 APA', description: 'APA reference' },
                { id: 'cite:ieee', title: '📗 IEEE', description: 'IEEE reference' },
                { id: 'cite:both', title: '📚 Both', description: 'APA + IEEE' }
            ],
            quoted: message,
            buttonText: 'Choose style'
        });
    } catch (err) {
        console.error('[CITE] Error:', err?.message || err);
        await sock.sendMessage(chatId, { text: formatError(T('❌ CITE ERROR'), 'Could not retrieve citation metadata from the internet.') }, { quoted: message });
    }
}

/* ================================= .outline ================================== */

async function outlineCommand(sock, chatId, message, rawTopic = '', existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const topic = String(rawTopic || '').trim();
        if (!topic) {
            await sock.sendMessage(chatId, { text: formatError(T('⚠️ TOPIC REQUIRED'), 'Usage: *.outline <research topic>*') }, { quoted: message });
            return;
        }

        const progressMsg = await runSelfEditingProgress(
            sock, chatId, message, T('🗂️ LITERATURE OUTLINE'),
            [
                { lines: [`Searching OpenAlex literature for *${topic}*...`, 'Pulling real published papers & sources'] },
                { lines: [`Organizing retrieved papers on *${topic}*...`, 'Preparing downloadable PDFs'] }
            ],
            existingMsg
        );

        let papers = [];
        try {
            papers = await searchOpenAlexWorks(topic, 8, { oaOnly: true });
        } catch (err) {
            console.warn('[OUTLINE] OpenAlex error:', err?.message || err);
        }
        if (!papers.length) {
            try { papers = await searchOpenAlexWorks(topic, 5); } catch (_) {}
        }

        if (!papers.length) {
            await runSelfEditingProgress(sock, chatId, message, T('🗂️ LITERATURE OUTLINE'), [
                { lines: [`No online scholarly works found for *${topic}*.`, 'Try broader academic keywords.'] }
            ], progressMsg);
            return;
        }

        const listed = papers.slice(0, 5);
        const paperLines = listed.map((p, idx) => {
            const firstAuthor = p.authors?.[0] || 'Unknown Author';
            return `${idx + 1}. *${p.title}* (${p.year}) — ${firstAuthor}, _${p.venue}_`;
        });

        await runSelfEditingProgress(sock, chatId, message, T(`🗂️ SOURCE OUTLINE: ${topic}`), [
            { lines: [`Retrieved *${listed.length}* real works from OpenAlex:`, '━━━━━━━━━━━━━━━━━━━━', ...paperLines, '━━━━━━━━━━━━━━━━━━━━', 'Sending available PDFs below...'] }
        ], progressMsg);

        let sent = 0;
        for (const p of papers) {
            if (sent >= OUTLINE_MAX_PDFS) break;
            const file = await downloadRecordPdf(p);
            if (!file) continue;
            await sendDocument(sock, chatId, message, file.buffer, file.fileName, `📄 ${p.title} (${p.year})`);
            sent++;
        }
        if (!sent) {
            await sock.sendMessage(chatId, { text: 'ℹ️ None of these papers had a freely downloadable PDF right now.' }, { quoted: message });
        }
    } catch (err) {
        console.error('[OUTLINE] Error:', err?.message || err);
        await sock.sendMessage(chatId, { text: formatError(T('❌ OUTLINE ERROR'), 'Could not fetch research sources from the internet.') }, { quoted: message });
    }
}

/* ================================= .docfind ================================== */

async function docfindCommand(sock, chatId, message, args = [], existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const parts = (Array.isArray(args) ? args : String(args || '').split(/\s+/)).filter(Boolean);
        let type = 'pdf';
        const last = (parts[parts.length - 1] || '').toLowerCase();
        if (['pdf', 'doc', 'docx', 'md'].includes(last) && parts.length > 1) {
            type = last === 'docx' ? 'doc' : last;
            parts.pop();
        }
        const topic = parts.join(' ').trim();

        if (!topic) {
            await sock.sendMessage(chatId, { text: formatError(T('⚠️ TOPIC REQUIRED'), 'Usage: *.docfind <topic> [pdf|doc|md]*') }, { quoted: message });
            return;
        }

        const progressMsg = await runSelfEditingProgress(
            sock, chatId, message, T('📄 DOCUMENT FINDER'),
            [
                { lines: [`Searching for a *${type.toUpperCase()}* on *${topic}*...`, 'Scanning open academic & web sources'] },
                { lines: ['Downloading & verifying the file...', 'This can take a few seconds'] }
            ],
            existingMsg
        );

        const candidates = await findFileCandidates(topic, type);
        let found = null;
        for (const c of candidates.slice(0, 8)) {
            try {
                const { buffer, headers } = await fetchBuffer(c.url);
                if (!validateFile(EXT_FILTERS[type].kind, buffer)) continue;
                const ext = (urlPathOf(c.url).match(/\.([a-z0-9]+)$/i) || [, type])[1].toLowerCase();
                const headerName = fileNameFromHeaders(headers);
                const fileName = headerName
                    ? safeFileName(headerName)
                    : `${safeFileName(c.title, topic)}.${ext}`;
                found = { buffer, fileName, title: c.title, year: c.year };
                break;
            } catch (_) { /* try next candidate */ }
        }

        if (!found) {
            await runSelfEditingProgress(sock, chatId, message, T('📄 DOCUMENT FINDER'), [
                { lines: [`No downloadable ${type.toUpperCase()} found for *${topic}*.`, 'Try different keywords or another type (pdf | doc | md).'] }
            ], progressMsg);
            return;
        }

        await runSelfEditingProgress(sock, chatId, message, T('📄 DOCUMENT FOUND'), [
            { lines: [`*${found.title}*`, `Type : ${found.fileName.split('.').pop().toUpperCase()}`, 'Sending file...'] }
        ], progressMsg);
        await sendDocument(sock, chatId, message, found.buffer, found.fileName, `📄 ${found.title}${found.year ? ` (${found.year})` : ''}`);
    } catch (err) {
        console.error('[DOCFIND] Error:', err?.message || err);
        await sock.sendMessage(chatId, { text: formatError(T('❌ DOCFIND ERROR'), 'Could not find or download that document.') }, { quoted: message });
    }
}

/* ================================== .arxiv =================================== */

async function arxivCommand(sock, chatId, message, args = [], existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const topic = (Array.isArray(args) ? args.join(' ') : String(args || '')).trim();
        if (!topic) {
            await sock.sendMessage(chatId, { text: formatError(T('⚠️ TOPIC REQUIRED'), 'Usage: *.arxiv <topic>*') }, { quoted: message });
            return;
        }

        const progressMsg = await runSelfEditingProgress(
            sock, chatId, message, T('🔬 ARXIV PAPERS'),
            [
                { lines: [`Searching arXiv for *${topic}*...`, 'Open-access research preprints'] },
                { lines: ['Downloading matching papers...', 'Verifying PDF files'] }
            ],
            existingMsg
        );

        let papers = [];
        try { papers = await searchArxiv(topic, 6); } catch (err) { console.warn('[ARXIV] error:', err?.message || err); }

        if (!papers.length) {
            await runSelfEditingProgress(sock, chatId, message, T('🔬 ARXIV PAPERS'), [
                { lines: [`No arXiv papers found for *${topic}*.`, 'Try broader keywords.'] }
            ], progressMsg);
            return;
        }

        const topPapers = papers.slice(0, 5);
        setUniPending(chatId, message, 'arxiv', topPapers);
        await sendOptionMenu(sock, chatId, {
            text: `🔬 Found *${papers.length}* arXiv papers for *${topic}*:\nChoose a paper:`,
            options: topPapers.map((p, i) => ({
                id: `arxiv:${i + 1}`,
                title: String(p.title).slice(0, 24),
                description: `${p.year} • ${p.authors?.[0] || 'Unknown'}`
            })),
            quoted: message,
            buttonText: 'Choose a paper'
        });
    } catch (err) {
        console.error('[ARXIV] Error:', err?.message || err);
        await sock.sendMessage(chatId, { text: formatError(T('❌ ARXIV ERROR'), 'Could not fetch papers from arXiv.') }, { quoted: message });
    }
}

/* ================================== .gdrive ================================== */

const DOC_KINDS = {
    document: { exportDefault: 'docx', label: 'Google Doc', path: 'document' },
    spreadsheets: { exportDefault: 'xlsx', label: 'Google Sheet', path: 'spreadsheets' },
    presentation: { exportDefault: 'pptx', label: 'Google Slides', path: 'presentation' }
};

function parseDriveLink(input) {
    const s = String(input || '').trim();
    const idRe = '([-\\w]{15,})';
    let m;
    if ((m = s.match(new RegExp(`/folders/${idRe}`))) || (m = s.match(new RegExp(`folderview\\?id=${idRe}`)))) {
        return { type: 'folder', id: m[1] };
    }
    if ((m = s.match(new RegExp(`docs\\.google\\.com/(document|spreadsheets|presentation)/d/${idRe}`)))) {
        return { type: 'gdoc', docKind: m[1], id: m[2] };
    }
    if ((m = s.match(new RegExp(`/file/d/${idRe}`))) || (m = s.match(new RegExp(`[?&]id=${idRe}`)))) {
        return { type: 'file', id: m[1] };
    }
    return null;
}

async function exportGoogleDoc(docKind, id, format) {
    const kind = DOC_KINDS[docKind];
    const fmt = format || kind.exportDefault;
    const url = `https://docs.google.com/${kind.path}/d/${id}/export?format=${fmt}`;
    const { buffer, headers } = await fetchBuffer(url);
    if (looksLikeHtml(buffer)) throw new Error('not-public');
    const headerName = fileNameFromHeaders(headers);
    const fileName = headerName ? safeFileName(headerName) : `${kind.label.replace(/\s+/g, '-')}-${id.slice(0, 6)}.${fmt}`;
    return { buffer, fileName };
}

async function downloadDriveFile(id, hintName = '') {
    const url = `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
    const { buffer, headers } = await fetchBuffer(url);
    if (looksLikeHtml(buffer)) throw new Error('not-public');
    const headerName = fileNameFromHeaders(headers);
    const fileName = safeFileName(headerName || hintName || `drive-file-${id.slice(0, 6)}`);
    return { buffer, fileName };
}

async function listDriveFolder(folderId) {
    const apiKey = settings.googleApiKey || process.env.GOOGLE_API_KEY;
    const items = [];
    let title = '';

    if (apiKey) {
        try {
            let pageToken = '';
            do {
                const res = await axios.get('https://www.googleapis.com/drive/v3/files', {
                    timeout: HTTP_TIMEOUT_MS,
                    params: {
                        q: `'${folderId}' in parents and trashed=false`,
                        key: apiKey,
                        fields: 'nextPageToken,files(id,name,mimeType)',
                        pageSize: 200,
                        pageToken: pageToken || undefined,
                        supportsAllDrives: true,
                        includeItemsFromAllDrives: true
                    }
                });
                for (const f of res.data.files || []) {
                    let type = 'file';
                    let docKind = '';
                    if (f.mimeType === 'application/vnd.google-apps.folder') type = 'folder';
                    else if (f.mimeType === 'application/vnd.google-apps.document') { type = 'gdoc'; docKind = 'document'; }
                    else if (f.mimeType === 'application/vnd.google-apps.spreadsheet') { type = 'gdoc'; docKind = 'spreadsheets'; }
                    else if (f.mimeType === 'application/vnd.google-apps.presentation') { type = 'gdoc'; docKind = 'presentation'; }
                    else if (f.mimeType.startsWith('application/vnd.google-apps.')) continue; // forms, maps... cannot be exported
                    items.push({ id: f.id, name: f.name, type, docKind });
                }
                pageToken = res.data.nextPageToken || '';
            } while (pageToken);
            if (items.length) return { items, title };
        } catch (err) {
            console.warn('[GDRIVE] API listing failed, trying public view:', err?.message || err);
        }
    }

    // No API key: parse the public embedded folder view
    const res = await axios.get('https://drive.google.com/embeddedfolderview', {
        params: { id: folderId },
        timeout: HTTP_TIMEOUT_MS,
        headers: { 'User-Agent': UA },
        responseType: 'text'
    });
    const html = String(res.data || '');
    title = decodeHtml((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const re = /<div class="flip-entry" id="entry-([-\w]+)"[\s\S]*?<div class="flip-entry-title">([\s\S]*?)<\/div>/g;
    let m;
    while ((m = re.exec(html))) {
        const id = m[1];
        const name = decodeHtml(m[2]);
        const slice = m[0];
        const href = (slice.match(/href="([^"]+)"/) || [])[1] || '';
        let type = 'file';
        let docKind = '';
        if (/\/folders\//.test(href)) type = 'folder';
        else if (/docs\.google\.com\/document/.test(href)) { type = 'gdoc'; docKind = 'document'; }
        else if (/docs\.google\.com\/spreadsheets/.test(href)) { type = 'gdoc'; docKind = 'spreadsheets'; }
        else if (/docs\.google\.com\/presentation/.test(href)) { type = 'gdoc'; docKind = 'presentation'; }
        items.push({ id, name, type, docKind });
    }
    return { items, title };
}

async function collectFolder(folderId, prefix, state, depth = 0) {
    if (depth > MAX_DRIVE_DEPTH || state.files.length >= MAX_DRIVE_FILES) return;
    const { items, title } = await listDriveFolder(folderId);
    if (depth === 0 && title) state.rootName = title.replace(/\s*-\s*Google Drive\s*$/i, '');

    for (const item of items) {
        if (state.files.length >= MAX_DRIVE_FILES || state.totalBytes > MAX_FILE_BYTES * 3) {
            state.truncated = true;
            return;
        }
        if (item.type === 'folder') {
            await collectFolder(item.id, `${prefix}${safeFileName(item.name, 'folder')}/`, state, depth + 1);
            continue;
        }
        try {
            const file = item.type === 'gdoc'
                ? await exportGoogleDoc(item.docKind, item.id, state.format)
                : await downloadDriveFile(item.id, item.name);
            // keep the original name where possible
            let name = safeFileName(item.name, file.fileName);
            if (item.type === 'gdoc' && !/\.[a-z0-9]{2,4}$/i.test(name)) name += `.${file.fileName.split('.').pop()}`;
            state.files.push({ name: `${prefix}${name}`, data: file.buffer });
            state.totalBytes += file.buffer.length;
        } catch (err) {
            state.failed.push(item.name);
        }
    }
}

function uniqueNames(entries) {
    const seen = new Map();
    return entries.map((e) => {
        const key = e.name.toLowerCase();
        const n = seen.get(key) || 0;
        seen.set(key, n + 1);
        if (!n) return e;
        const dot = e.name.lastIndexOf('.');
        const base = dot > e.name.lastIndexOf('/') ? e.name.slice(0, dot) : e.name;
        const ext = dot > e.name.lastIndexOf('/') ? e.name.slice(dot) : '';
        return { ...e, name: `${base} (${n})${ext}` };
    });
}

async function gdriveCommand(sock, chatId, message, args = [], existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const parts = (Array.isArray(args) ? args : String(args || '').split(/\s+/)).filter(Boolean);
        let format = '';
        const maybeFmt = (parts[parts.length - 1] || '').toLowerCase();
        if (['pdf', 'docx', 'xlsx', 'pptx', 'odt', 'txt', 'csv'].includes(maybeFmt) && parts.length > 1) {
            format = maybeFmt;
            parts.pop();
        }

        let linkText = parts.join(' ').trim();
        if (!linkText && message?.message?.extendedTextMessage?.contextInfo?.quotedMessage) {
            const q = message.message.extendedTextMessage.contextInfo.quotedMessage;
            linkText = q.conversation || q.extendedTextMessage?.text || '';
        }
        const info = parseDriveLink(linkText);

        if (!info) {
            await sock.sendMessage(chatId, {
                text: formatError(T('⚠️ DRIVE LINK REQUIRED'), 'Usage: *.gdrive <google drive / docs link> [pdf]*\nWorks with Docs, Sheets, Slides, Drive files and folders (folders come as ZIP).')
            }, { quoted: message });
            return;
        }

        const progressMsg = await runSelfEditingProgress(
            sock, chatId, message, T('☁️ GOOGLE DRIVE DOWNLOAD'),
            [
                { lines: [`Detected : *${info.type === 'folder' ? 'Drive folder' : info.type === 'gdoc' ? DOC_KINDS[info.docKind].label : 'Drive file'}*`, 'Connecting to Google...'] },
                { lines: [info.type === 'folder' ? 'Reading folders & downloading files...' : 'Downloading file...', 'Large items can take a while'] }
            ],
            existingMsg
        );

        const notPublicText = [
            'Could not access that item.',
            'Make sure sharing is set to *Anyone with the link* (Viewer) and try again.'
        ];

        // ---- single Google Doc / Sheet / Slides
        if (info.type === 'gdoc') {
            let file;
            try { file = await exportGoogleDoc(info.docKind, info.id, format); }
            catch (_) {
                await runSelfEditingProgress(sock, chatId, message, T('☁️ GOOGLE DRIVE DOWNLOAD'), [{ lines: notPublicText }], progressMsg);
                return;
            }
            await runSelfEditingProgress(sock, chatId, message, T('☁️ GOOGLE DRIVE DOWNLOAD'), [{ lines: [`Ready : *${file.fileName}*`, 'Sending file...'] }], progressMsg);
            await sendDocument(sock, chatId, message, file.buffer, file.fileName, `☁️ ${file.fileName}`);
            return;
        }

        // ---- single Drive file
        if (info.type === 'file') {
            let file;
            try { file = await downloadDriveFile(info.id); }
            catch (_) {
                await runSelfEditingProgress(sock, chatId, message, T('☁️ GOOGLE DRIVE DOWNLOAD'), [{ lines: notPublicText }], progressMsg);
                return;
            }
            await runSelfEditingProgress(sock, chatId, message, T('☁️ GOOGLE DRIVE DOWNLOAD'), [{ lines: [`Ready : *${file.fileName}*`, 'Sending file...'] }], progressMsg);
            await sendDocument(sock, chatId, message, file.buffer, file.fileName, `☁️ ${file.fileName}`);
            return;
        }

        // ---- folder -> ZIP
        const state = { files: [], failed: [], totalBytes: 0, rootName: '', truncated: false, format };
        try {
            await collectFolder(info.id, '', state, 0);
        } catch (err) {
            console.warn('[GDRIVE] Folder error:', err?.message || err);
        }

        if (!state.files.length) {
            await runSelfEditingProgress(sock, chatId, message, T('☁️ GOOGLE DRIVE DOWNLOAD'), [{
                lines: ['Could not read any files from that folder.', 'Make sure it is shared as *Anyone with the link* and is not empty.']
            }], progressMsg);
            return;
        }

        const entries = uniqueNames(state.files);
        const baseName = safeFileName(state.rootName, `Drive-Folder-${info.id.slice(0, 6)}`);

        // split into parts so every zip stays under the upload limit
        const batches = [];
        let current = [];
        let size = 0;
        for (const e of entries) {
            if (current.length && size + e.data.length > ZIP_PART_BYTES) {
                batches.push(current);
                current = [];
                size = 0;
            }
            current.push(e);
            size += e.data.length;
        }
        if (current.length) batches.push(current);

        const summary = [
            `Folder : *${baseName}*`,
            `Files  : *${entries.length}*${batches.length > 1 ? ` (in ${batches.length} ZIP parts)` : ''}`
        ];
        if (state.failed.length) summary.push(`Skipped: ${state.failed.length} item(s) could not be downloaded`);
        if (state.truncated) summary.push(`Limit reached: only the first ${entries.length} files were included`);
        summary.push('Sending ZIP...');
        await runSelfEditingProgress(sock, chatId, message, T('☁️ GOOGLE DRIVE DOWNLOAD'), [{ lines: summary }], progressMsg);

        for (let i = 0; i < batches.length; i++) {
            const zip = createZip(batches[i]);
            const zipName = batches.length > 1 ? `${baseName} - part ${i + 1} of ${batches.length}.zip` : `${baseName}.zip`;
            await sendDocument(sock, chatId, message, zip, zipName, `🗜️ ${zipName}`);
        }
    } catch (err) {
        console.error('[GDRIVE] Error:', err?.message || err);
        await sock.sendMessage(chatId, { text: formatError(T('❌ DRIVE ERROR'), 'Could not download from Google Drive.') }, { quoted: message });
    }
}

/* =================================== .wiki =================================== */

async function wikiCommand(sock, chatId, message, args = [], existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const topic = (Array.isArray(args) ? args.join(' ') : String(args || '')).trim();
        if (!topic) {
            await sock.sendMessage(chatId, { text: formatError(T('⚠️ TOPIC REQUIRED'), 'Usage: *.wiki <topic>*') }, { quoted: message });
            return;
        }

        const progressMsg = await runSelfEditingProgress(
            sock, chatId, message, T('🌍 WIKIPEDIA'),
            [{ lines: [`Looking up *${topic}*...`, 'Source : Wikipedia'] }],
            existingMsg
        );

        let summary = null;
        try {
            const s = await axios.get('https://en.wikipedia.org/w/api.php', {
                timeout: HTTP_TIMEOUT_MS,
                headers: { 'User-Agent': API_UA },
                params: { action: 'opensearch', search: topic, limit: 1, format: 'json' }
            });
            const title = s.data?.[1]?.[0];
            if (title) {
                const r = await axios.get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, {
                    timeout: HTTP_TIMEOUT_MS,
                    headers: { 'User-Agent': API_UA }
                });
                summary = { title: r.data?.title || title, extract: r.data?.extract || '', description: r.data?.description || '' };
            }
        } catch (err) {
            console.warn('[WIKI] error:', err?.message || err);
        }

        if (!summary || !summary.extract) {
            await runSelfEditingProgress(sock, chatId, message, T('🌍 WIKIPEDIA'), [{ lines: [`No Wikipedia article found for *${topic}*.`, 'Try different keywords.'] }], progressMsg);
            return;
        }

        const body = summary.extract.length > 1500 ? `${summary.extract.slice(0, 1497)}...` : summary.extract;
        await runSelfEditingProgress(sock, chatId, message, T(`🌍 ${summary.title}`), [
            { lines: [...(summary.description ? [`_${summary.description}_`] : []), '━━━━━━━━━━━━━━━━━━━━', body] }
        ], progressMsg);
    } catch (err) {
        console.error('[WIKI] Error:', err?.message || err);
        await sock.sendMessage(chatId, { text: formatError(T('❌ WIKI ERROR'), 'Could not fetch Wikipedia right now.') }, { quoted: message });
    }
}

/* ================================== .synonym ================================= */

async function relatedWords(rel, label, sock, chatId, message, args, existingMsg) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const word = (Array.isArray(args) ? args.join(' ') : String(args || '')).trim();
        if (!word) {
            await sock.sendMessage(chatId, { text: formatError(T('⚠️ WORD REQUIRED'), `Usage: *.${label.slice(0, -1).toLowerCase()} <word>*`) }, { quoted: message });
            return;
        }

        const progressMsg = await runSelfEditingProgress(
            sock, chatId, message, T(`🔁 ${label}`),
            [{ lines: [`Finding ${label.toLowerCase()} of *${word}*...`] }],
            existingMsg
        );

        let words = [];
        try {
            const res = await axios.get('https://api.datamuse.com/words', { params: { [rel]: word, max: 15 }, timeout: HTTP_TIMEOUT_MS });
            words = (res.data || []).map((x) => x.word);
        } catch (err) {
            console.warn(`[${label}] error:`, err?.message || err);
        }

        await runSelfEditingProgress(sock, chatId, message, T(`🔁 ${label}: ${word}`), [
            { lines: [words.length ? words.join(', ') : `No ${label.toLowerCase()} found for *${word}*.`] }
        ], progressMsg);
    } catch (err) {
        console.error(`[${label}] Error:`, err?.message || err);
        await sock.sendMessage(chatId, { text: formatError(T('❌ WORD ERROR'), 'Could not fetch related words right now.') }, { quoted: message });
    }
}

const synonymCommand = (sock, chatId, message, args, existing) => relatedWords('rel_syn', 'SYNONYMS', sock, chatId, message, args, existing);
const antonymCommand = (sock, chatId, message, args, existing) => relatedWords('rel_ant', 'ANTONYMS', sock, chatId, message, args, existing);

/* =================================== .gpa ==================================== */

const GRADE_POINTS = {
    'A+': 4.0, A: 4.0, 'A-': 3.7,
    'B+': 3.3, B: 3.0, 'B-': 2.7,
    'C+': 2.3, C: 2.0, 'C-': 1.7,
    'D+': 1.3, D: 1.0, F: 0.0
};

async function gpaCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;
        const tokens = (Array.isArray(args) ? args : String(args || '').split(/\s+/)).join(' ').split(/[\s,]+/).filter(Boolean);
        const usage = 'Usage: *.gpa A:3 B+:4 C:2*  (grade:credits, 4.0 scale)';
        if (!tokens.length) {
            await sock.sendMessage(chatId, { text: formatError(T('⚠️ GRADES REQUIRED'), usage) }, { quoted: message });
            return;
        }

        let points = 0;
        let credits = 0;
        const rows = [];
        for (const t of tokens) {
            const m = t.match(/^([A-Za-z][+-]?)[:=](\d+(?:\.\d+)?)$/);
            const grade = m ? m[1].toUpperCase() : '';
            if (!m || !(grade in GRADE_POINTS)) {
                await sock.sendMessage(chatId, { text: formatError(T('⚠️ INVALID ENTRY'), `Could not read *${t}*.\n${usage}`) }, { quoted: message });
                return;
            }
            const cr = parseFloat(m[2]);
            points += GRADE_POINTS[grade] * cr;
            credits += cr;
            rows.push(`${grade} × ${cr} credits = ${(GRADE_POINTS[grade] * cr).toFixed(1)} pts`);
        }

        const gpa = credits ? points / credits : 0;
        await sock.sendMessage(chatId, {
            text: box('🎓 GPA RESULT', [...rows, '', `Total credits : ${credits}`, `GPA (4.0)     : *${gpa.toFixed(2)}*`])
        }, { quoted: message });
    } catch (err) {
        console.error('[GPA] Error:', err?.message || err);
        await sock.sendMessage(chatId, { text: formatError(T('❌ GPA ERROR'), 'Could not calculate GPA.') }, { quoted: message });
    }
}

module.exports = {
    defineWordCommand: guard(defineWordCommand),
    citeCommand: guard(citeCommand),
    outlineCommand: guard(outlineCommand),
    docfindCommand: guard(docfindCommand),
    arxivCommand: guard(arxivCommand),
    gdriveCommand: guard(gdriveCommand),
    wikiCommand: guard(wikiCommand),
    synonymCommand: guard(synonymCommand),
    antonymCommand: guard(antonymCommand),
    gpaCommand: guard(gpaCommand),
    handleUniversitySelection,
    parseDriveLink, // exported for testing
    // shared with commands/assignment.js
    helpers: { T, box, safeFileName, decodeHtml, downloadRecordPdf, sendDocument, reconstructOpenAlexAbstract, API_UA }
};
