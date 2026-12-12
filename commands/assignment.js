/* ============================================================================
 * TRESFOR-XD | commands/assignment.js - University assignment toolkit
 *   .scholar .refs .evidence .essayplan .grammar .wordcount
 * Google Scholar has no official API. With SERPAPI_KEY in .env, searches use
 * real Google Scholar results (via SerpApi). Without it they use OpenAlex.
 * Output never contains links.
 * ============================================================================ */
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { formatError } = require('../lib/uiFormat');
const { guard } = require('../lib/noLinks');
const { helpers } = require('./university');

const { T, box, safeFileName, decodeHtml, downloadRecordPdf, sendDocument, reconstructOpenAlexAbstract, API_UA } = helpers;
const TIMEOUT = 20000;
const SESSION_MS = 60 * 60 * 1000;
const PAGE = 6;
const STYLES = ['apa', 'ieee', 'harvard', 'mla'];
const REFS_FILE = path.join(__dirname, '../data/references.json');
const sessions = new Map(); // chat::user -> { at, query, page, filters, records, source }

const userOf = (m) => String(m.key.participant || m.key.remoteJid).split('@')[0].split(':')[0];
const keyOf = (chatId, m) => `${chatId}::${userOf(m)}`;
const say = (sock, chatId, m, title, lines) => sock.sendMessage(chatId, { text: box(title, lines) }, { quoted: m });
const fail = (sock, chatId, m, title, text) => sock.sendMessage(chatId, { text: formatError(title, text) }, { quoted: m });
const quotedText = (m) => {
    const q = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    return q?.conversation || q?.extendedTextMessage?.text || q?.imageMessage?.caption || q?.documentMessage?.caption || '';
};

/* ------------------------------- searching -------------------------------- */
const STOP = new Set(('a an the of to in on for and or is are was were be been being do does did how what why when where which who whom ' +
    'whether can could should would will may might must have has had this that these those it its their there with without about into ' +
    'from by as at than then discuss explain describe evaluate analyse analyze assess compare contrast critically examine outline ' +
    'between your you we our any some extent following statement question assignment').split(' '));

const keywords = (s) => String(s).toLowerCase().split(/[^\p{L}\p{N}+#-]+/u).filter((w) => w.length > 1 && !STOP.has(w));

async function openAlex(query, { page = 1, since, pdfOnly, perPage = PAGE } = {}) {
    const words = keywords(query);
    const tries = [...new Set([words.join(' '), words.slice(0, 5).join(' '), words.slice(0, 3).join(' ')])].filter(Boolean);
    for (const search of tries.length ? tries : [query]) {
        const filter = [since && `from_publication_date:${since}-01-01`, pdfOnly && 'open_access.is_oa:true'].filter(Boolean).join(',');
        const res = await axios.get('https://api.openalex.org/works', {
            timeout: TIMEOUT,
            headers: { 'User-Agent': API_UA },
            params: { search, page, 'per-page': perPage, filter: filter || undefined, api_key: process.env.OPENALEX_API_KEY || undefined }
        });
        const list = (res.data?.results || []).map((w) => ({
            title: decodeHtml(w.title || 'Untitled'),
            year: w.publication_year || 'n.d.',
            authors: (w.authorships || []).map((a) => a?.author?.display_name).filter(Boolean),
            venue: w.primary_location?.source?.display_name || '',
            volume: w.biblio?.volume, issue: w.biblio?.issue, first: w.biblio?.first_page, last: w.biblio?.last_page,
            doi: String(w.doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, ''),
            pdfUrl: w.best_oa_location?.pdf_url || w.primary_location?.pdf_url || '',
            abstract: reconstructOpenAlexAbstract(w.abstract_inverted_index),
            citedBy: w.cited_by_count
        }));
        if (list.length) return list;
    }
    return [];
}

async function serp(params) {
    const res = await axios.get('https://serpapi.com/search.json', { timeout: 30000, params: { ...params, api_key: process.env.SERPAPI_KEY } });
    return res.data || {};
}

async function googleScholar(query, { page = 1, since } = {}) {
    const data = await serp({ engine: 'google_scholar', q: query, num: PAGE, start: (page - 1) * PAGE, as_ylo: since || undefined });
    return (data.organic_results || []).map((r) => {
        const parts = String(r.publication_info?.summary || '').split(' - ');
        const year = (parts[1] || '').match(/\b(1[89]|20)\d{2}\b/)?.[0] || 'n.d.';
        return {
            title: decodeHtml(r.title || 'Untitled'),
            year,
            authors: (parts[0] || '').replace(/…/g, '').split(',').map((s) => s.trim()).filter(Boolean),
            venue: (parts[1] || '').replace(/,?\s*\b(1[89]|20)\d{2}\b/, '').replace(/…/g, '').trim(),
            doi: '',
            pdfUrl: (r.resources || []).find((x) => x.file_format === 'PDF')?.link || '',
            abstract: decodeHtml(r.snippet || ''),
            citedBy: r.inline_links?.cited_by?.total,
            scholarId: r.result_id
        };
    });
}

async function search(query, opts) {
    if (process.env.SERPAPI_KEY) {
        try {
            return { source: 'Google Scholar', records: await googleScholar(query, opts) };
        } catch (err) {
            console.warn('[SCHOLAR] SerpApi failed:', err?.response?.status || err?.message);
        }
    }
    return { source: 'OpenAlex (not Google Scholar)', records: await openAlex(query, opts) };
}

// Scholar results are abbreviated, so fill in full details from Crossref when the title matches.
async function complete(rec) {
    if (rec.doi || !rec.scholarId) return rec;
    const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
    try {
        const res = await axios.get('https://api.crossref.org/works', {
            timeout: TIMEOUT, headers: { 'User-Agent': API_UA }, params: { 'query.bibliographic': rec.title, rows: 3 }
        });
        const hit = (res.data?.message?.items || []).find((i) => norm(i.title?.[0]) === norm(rec.title));
        if (!hit) return rec;
        const [first, last] = String(hit.page || '').split('-');
        return {
            ...rec,
            authors: (hit.author || []).map((a) => [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean),
            year: hit.issued?.['date-parts']?.[0]?.[0] || rec.year,
            venue: hit['container-title']?.[0] || rec.venue,
            volume: hit.volume, issue: hit.issue, first, last, doi: hit.DOI
        };
    } catch (_) {
        return rec;
    }
}

/* ------------------------------- citations -------------------------------- */
function nameParts(name) {
    const t = String(name).trim().split(/\s+/);
    const family = t.pop() || 'Unknown';
    const initials = t.flatMap((x) => (/^[A-Z]{1,3}$/.test(x) ? x.split('') : [x[0]])).map((c) => `${c.toUpperCase()}.`).join(' ');
    return { family, initials, given: t.join(' ') };
}

function cite(rec, style, n = 1) {
    const p = (rec.authors || []).map(nameParts);
    const inv = (a) => (a.initials ? `${a.family}, ${a.initials}` : a.family);
    const join = (arr, word) => (arr.length < 2 ? arr.join('') : `${arr.slice(0, -1).join(', ')} ${word} ${arr[arr.length - 1]}`);
    const pages = rec.first ? (rec.last && rec.last !== rec.first ? `${rec.first}–${rec.last}` : rec.first) : '';
    const doi = rec.doi ? ` doi: ${rec.doi}` : '';
    const title = String(rec.title).replace(/\.$/, '');

    if (style === 'ieee') {
        const names = p.map((a) => `${a.initials} ${a.family}`.trim());
        const who = names.length > 6 ? `${names[0]} et al.` : join(names, 'and') || 'Unknown Author';
        const bits = [rec.venue && `*${rec.venue}*`, rec.volume && `vol. ${rec.volume}`, rec.issue && `no. ${rec.issue}`,
            pages && `pp. ${pages}`, rec.year, rec.doi && `doi: ${rec.doi}`].filter(Boolean).join(', ');
        return `[${n}] ${who}, "${title}," ${bits}.`;
    }
    const vol = rec.volume ? `${rec.volume}${rec.issue ? `(${rec.issue})` : ''}` : '';
    if (style === 'harvard') {
        const who = p.length > 3 ? `${inv(p[0])} et al.` : join(p.map(inv), 'and') || 'Unknown Author';
        const tail = [rec.venue && `*${rec.venue}*`, vol, pages && `pp. ${pages}`].filter(Boolean).join(', ');
        return `${who} (${rec.year}) '${title}'${tail ? `, ${tail}` : ''}.${doi}`;
    }
    if (style === 'mla') {
        let who = 'Unknown Author';
        if (p.length) who = `${p[0].family}${p[0].given ? `, ${p[0].given}` : ''}`;
        if (p.length === 2) who += `, and ${rec.authors[1]}`;
        if (p.length > 2) who += ', et al';
        const tail = [rec.venue && `*${rec.venue}*`, rec.volume && `vol. ${rec.volume}`, rec.issue && `no. ${rec.issue}`,
            rec.year, pages && `pp. ${pages}`].filter(Boolean).join(', ');
        return `${who.replace(/\.$/, '')}. "${title}." ${tail}.${doi}`;
    }
    const all = p.map(inv);
    const apaWho = all.length > 20 ? `${all.slice(0, 19).join(', ')}, ... ${all[all.length - 1]}`
        : all.length > 1 ? `${all.slice(0, -1).join(', ')}, & ${all[all.length - 1]}` : all[0] || 'Unknown Author';
    const tail = [rec.venue && `*${rec.venue}*`, vol, pages].filter(Boolean).join(', ');
    return `${apaWho} (${rec.year}). ${title}.${tail ? ` ${tail}.` : ''}${doi}`;
}

function inText(rec) {
    const p = (rec.authors || []).map(nameParts);
    const who = !p.length ? 'Unknown' : p.length === 1 ? p[0].family : p.length === 2 ? `${p[0].family} & ${p[1].family}` : `${p[0].family} et al.`;
    return `(${who}, ${rec.year})`;
}

/* ------------------------------ saved references --------------------------- */
function loadRefs() {
    try { return JSON.parse(fs.readFileSync(REFS_FILE, 'utf8')) || {}; } catch (_) { return {}; }
}
function saveRefs(data) {
    fs.mkdirSync(path.dirname(REFS_FILE), { recursive: true });
    fs.writeFileSync(REFS_FILE, JSON.stringify(data, null, 2));
}

const picks = (text, max) => [...new Set((String(text).match(/\d+/g) || []).map(Number))].filter((n) => n >= 1 && n <= max);

function session(chatId, m) {
    const s = sessions.get(keyOf(chatId, m));
    return s && Date.now() - s.at < SESSION_MS ? s : null;
}

/* --------------------------------- .scholar -------------------------------- */
const SCHOLAR_HELP = [
    '*.scholar <question, statement or keywords>*',
    'Add *since:2020* for recent work, or *pdf* for free papers',
    '',
    'After a search:',
    '*.scholar cite 1,3 apa*  (apa, ieee, harvard, mla)',
    '*.scholar get 1,2*  (sends the PDFs)',
    '*.scholar abstract 2*',
    '*.scholar more*',
    '*.refs add 1,3*  (save to your reference list)'
];

async function showResults(sock, chatId, m, s) {
    const lines = s.records.flatMap((r, i) => [
        `${i + 1}. *${r.title}* (${r.year})`,
        `${r.authors[0] || 'Unknown'}${r.authors.length > 1 ? ' et al.' : ''}${r.venue ? ` — _${r.venue}_` : ''}`,
        `${r.citedBy != null ? `Cited by ${r.citedBy}` : ''}${r.pdfUrl ? '  📄 PDF' : ''}`.trim() || '—'
    ]);
    await say(sock, chatId, m, '🎓 SCHOLAR SEARCH', [
        `Source : ${s.source}`, `Page   : ${s.page}`, '', ...lines, '',
        'Next: *.scholar cite 1,2 apa* | *.scholar get 1* | *.scholar abstract 1* | *.scholar more* | *.refs add 1,2*'
    ]);
}

async function scholar(sock, chatId, message, input = '') {
    try {
        const [first = '', ...restWords] = input.split(/\s+/);
        const action = first.toLowerCase();
        const rest = restWords.join(' ');
        const s = session(chatId, message);

        // "cite/get/abstract/more" count as actions only when followed by numbers
        const isAction = (['cite', 'get', 'abstract'].includes(action) && /^\d/.test(rest)) || (action === 'more' && !rest);
        if (isAction) {
            if (!s) return fail(sock, chatId, message, 'NO SEARCH', 'Search first with *.scholar <question>*');
            if (action === 'more') {
                const next = await search(s.query, { ...s.filters, page: s.page + 1 });
                if (!next.records.length) return fail(sock, chatId, message, 'END', 'No more results.');
                Object.assign(s, next, { page: s.page + 1, at: Date.now() });
                return showResults(sock, chatId, message, s);
            }
            const style = STYLES.find((x) => rest.toLowerCase().includes(x)) || 'apa';
            const chosen = picks(rest, s.records.length);
            if (!chosen.length) return fail(sock, chatId, message, 'PICK A NUMBER', `Choose from 1 to ${s.records.length}.`);

            if (action === 'abstract') {
                for (const n of chosen.slice(0, 3)) {
                    const r = s.records[n - 1];
                    const text = r.abstract ? r.abstract.slice(0, 1200) : 'No abstract is available for this work.';
                    await say(sock, chatId, message, '📑 SUMMARY', [`*${r.title}*`, inText(r), '', text]);
                }
                return;
            }
            if (action === 'cite') {
                const out = [];
                for (const n of chosen) {
                    const r = await complete(s.records[n - 1]);
                    let text = cite(r, style, out.length / 3 + 1);
                    // prefer Scholar's own formatted citation where it offers the style
                    if (r.scholarId && style !== 'ieee' && process.env.SERPAPI_KEY) {
                        try {
                            const d = await serp({ engine: 'google_scholar_cite', q: r.scholarId });
                            text = (d.citations || []).find((c) => c.title.toLowerCase() === style)?.snippet || text;
                        } catch (_) {}
                    }
                    out.push(text, `In-text: ${style === 'ieee' ? `[${out.length / 3 + 1}]` : inText(r)}`, '');
                }
                return say(sock, chatId, message, `📚 ${style} CITATIONS`, [...out, 'Check against your lecturer’s style guide.']);
            }
            // get
            const missed = [];
            for (const n of chosen.slice(0, 4)) {
                const r = s.records[n - 1];
                const file = await downloadRecordPdf(r);
                if (file) await sendDocument(sock, chatId, message, file.buffer, file.fileName, `📄 ${r.title} (${r.year})`);
                else missed.push(n);
            }
            if (missed.length) await fail(sock, chatId, message, 'NOT FREELY AVAILABLE', `No free PDF for result(s) ${missed.join(', ')}. Try your university library.`);
            return;
        }

        let query = input || quotedText(message);
        const filters = {};
        query = query.replace(/\bsince:(\d{4})\b/i, (_, y) => { filters.since = y; return ''; });
        if (/\s+pdf\s*$/i.test(query)) { filters.pdfOnly = true; query = query.replace(/\s+pdf\s*$/i, ''); }
        query = query.trim().slice(0, 300);
        if (!query) return say(sock, chatId, message, '🎓 SCHOLAR HELP', SCHOLAR_HELP);

        const result = await search(query, { ...filters, page: 1 });
        if (filters.pdfOnly) result.records = result.records.filter((r) => r.pdfUrl);
        if (!result.records.length) return fail(sock, chatId, message, 'NO RESULTS', 'Try fewer or broader keywords.');
        const next = { ...result, query, filters, page: 1, at: Date.now() };
        sessions.set(keyOf(chatId, message), next);
        await showResults(sock, chatId, message, next);
    } catch (err) {
        console.error('[SCHOLAR]', err?.message || err);
        await fail(sock, chatId, message, 'SCHOLAR ERROR', 'The search service did not respond. Try again shortly.');
    }
}

/* ---------------------------------- .refs ---------------------------------- */
async function refs(sock, chatId, message, input = '') {
    try {
        const user = userOf(message);
        const data = loadRefs();
        let list = data[user] || [];
        const action = (input.split(/\s+/)[0] || '').toLowerCase();

        if (action === 'add') {
            const s = session(chatId, message);
            if (!s) return fail(sock, chatId, message, 'NO SEARCH', 'Use *.scholar* or *.evidence* first.');
            const chosen = picks(input, s.records.length);
            if (!chosen.length) return fail(sock, chatId, message, 'PICK A NUMBER', 'Example: *.refs add 1,3*');
            for (const n of chosen) {
                const { abstract, ...r } = await complete(s.records[n - 1]);
                if (list.length < 50 && !list.some((x) => x.title.toLowerCase() === r.title.toLowerCase())) list.push(r);
            }
        } else if (action === 'remove') {
            const drop = new Set(picks(input, list.length));
            list = list.filter((_, i) => !drop.has(i + 1));
        } else if (action === 'clear') {
            list = [];
        }
        if (['add', 'remove', 'clear'].includes(action)) {
            data[user] = list;
            saveRefs(data);
            return say(sock, chatId, message, '🗂️ MY REFERENCES', [`Saved : *${list.length}*`, ...list.map((r, i) => `${i + 1}. ${r.title}`), '', 'Format them with *.refs apa*']);
        }

        if (!list.length) return say(sock, chatId, message, '🗂️ REFERENCE HELP', [
            '*.refs add 1,3*  after a search', '*.refs apa*  (ieee, harvard, mla)', '*.refs remove 2* | *.refs clear*'
        ]);
        const style = STYLES.find((x) => input.toLowerCase().includes(x)) || 'apa';
        // IEEE keeps the order of citing; the others are alphabetical
        const ordered = style === 'ieee' ? list : [...list].sort((a, b) => cite(a, style).localeCompare(cite(b, style)));
        const entries = ordered.map((r, i) => cite(r, style, i + 1));
        await say(sock, chatId, message, `📚 REFERENCES (${style})`, entries.flatMap((e) => [e, '']));

        const html = `<html><head><meta charset="utf-8"></head><body style="font-family:'Times New Roman';font-size:12pt"><h2>References</h2>${
            entries.map((e) => `<p style="margin-left:36pt;text-indent:-36pt">${e.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*(.+?)\*/g, '<i>$1</i>')}</p>`).join('')
        }</body></html>`;
        await sendDocument(sock, chatId, message, Buffer.from(html), safeFileName(`References-${style.toUpperCase()}`) + '.doc', '📎 Open in Word');
    } catch (err) {
        console.error('[REFS]', err?.message || err);
        await fail(sock, chatId, message, 'REFS ERROR', 'Could not update your reference list.');
    }
}

/* -------------------------------- .evidence -------------------------------- */
async function evidence(sock, chatId, message, input = '') {
    try {
        const claim = (input || quotedText(message)).trim().slice(0, 300);
        if (!claim) return fail(sock, chatId, message, 'STATEMENT REQUIRED', 'Usage: *.evidence <statement or claim>*');
        const words = keywords(claim).map((w) => w.slice(0, 6));
        const records = (await openAlex(claim, { perPage: 15 })).filter((r) => r.abstract);
        const scored = records.map((r) => {
            const best = (r.abstract.match(/[^.!?]+[.!?]+/g) || [])
                .map((t) => ({ t: t.trim(), score: words.filter((w) => t.toLowerCase().includes(w)).length }))
                .filter((x) => x.t.length > 50 && x.t.length < 350)
                .sort((a, b) => b.score - a.score)[0];
            return best && best.score ? { r, ...best } : null;
        }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 4);

        if (!scored.length) return fail(sock, chatId, message, 'NO EVIDENCE FOUND', 'Try rewording the statement with key academic terms.');
        sessions.set(keyOf(chatId, message), { at: Date.now(), query: claim, page: 1, filters: {}, source: 'OpenAlex', records: scored.map((x) => x.r) });
        await say(sock, chatId, message, '🔍 RELATED EVIDENCE', [
            `Statement : _${claim}_`, '',
            ...scored.flatMap((x, i) => [`${i + 1}. "${x.t}"`, `${inText(x.r)} — ${x.r.title}`, '']),
            'These are keyword matches. They may support OR oppose your statement, so read the paper first.',
            '*.scholar get 1* | *.scholar cite 1 apa* | *.refs add 1*'
        ]);
    } catch (err) {
        console.error('[EVIDENCE]', err?.message || err);
        await fail(sock, chatId, message, 'EVIDENCE ERROR', 'The search service did not respond.');
    }
}

/* -------------------------------- .essayplan ------------------------------- */
const PLANS = [
    [/\b(compare|contrast|differentiate|distinguish)\b/i, 'Compare and contrast', ['Basis for comparison', 'Key similarities', 'Key differences', 'What the differences mean']],
    [/\b(evaluate|assess|to what extent|critically)\b/i, 'Evaluate', ['Criteria for judging', 'Evidence in favour', 'Evidence against and limitations', 'Your weighed judgement']],
    [/\b(discuss|debate|argue)\b/i, 'Discuss', ['Background and key concepts', 'First viewpoint with evidence', 'Opposing viewpoint with evidence', 'Your position']],
    [/\b(analyse|analyze|examine|investigate)\b/i, 'Analyse', ['Break the topic into parts', 'Causes and relationships', 'Effects with examples', 'Implications']],
    [/./, 'Explain', ['Definitions and background', 'First main point with example', 'Second main point with example', 'Third main point with example']]
];

async function essayPlan(sock, chatId, message, input = '') {
    let q = (input || quotedText(message)).trim();
    let total = 1000;
    q = q.replace(/^(\d{3,5})\s*(words?)?\s+/i, (_, n) => { total = +n; return ''; });
    if (!q) return fail(sock, chatId, message, 'QUESTION REQUIRED', 'Usage: *.essayplan 1500 <assignment question>*');
    const [, type, sections] = PLANS.find(([re]) => re.test(q));
    const body = Math.round((total * 0.8) / sections.length);
    await say(sock, chatId, message, '📝 ESSAY PLAN', [
        `Question : _${q.slice(0, 300)}_`, `Task     : ${type}`, `Length   : ${total} words`,
        `Keywords : ${[...new Set(keywords(q))].slice(0, 8).join(', ')}`, '',
        `*Introduction* (~${Math.round(total * 0.1)} words): context, key terms, your thesis`,
        ...sections.map((s, i) => `*${i + 1}. ${s}* (~${body} words)`),
        `*Conclusion* (~${Math.round(total * 0.1)} words): answer the question, no new evidence`, '',
        'Next: *.evidence <your thesis>* then *.refs apa*'
    ]);
}

/* ---------------------------- .grammar / .wordcount ------------------------ */
async function grammar(sock, chatId, message, input = '') {
    try {
        const text = (input || quotedText(message)).slice(0, 4000);
        if (!text.trim()) return fail(sock, chatId, message, 'TEXT REQUIRED', 'Reply to a message with *.grammar* or type text after it.');
        const res = await axios.post('https://api.languagetool.org/v2/check',
            new URLSearchParams({ text, language: 'auto', preferredVariants: 'en-GB' }).toString(),
            { timeout: TIMEOUT, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
        const matches = res.data?.matches || [];
        if (!matches.length) return say(sock, chatId, message, '✅ GRAMMAR CHECK', ['No issues found.']);
        let fixed = text;
        for (const m of [...matches].sort((a, b) => b.offset - a.offset)) {
            const r = m.replacements?.[0]?.value;
            if (r !== undefined) fixed = fixed.slice(0, m.offset) + r + fixed.slice(m.offset + m.length);
        }
        await say(sock, chatId, message, '✏️ GRAMMAR CHECK', [
            `Issues : *${matches.length}*`,
            ...matches.slice(0, 8).map((m, i) => `${i + 1}. ${m.message}`),
            '', '*Suggested text* (review before using):', fixed
        ]);
    } catch (err) {
        console.error('[GRAMMAR]', err?.message || err);
        await fail(sock, chatId, message, 'GRAMMAR ERROR', 'The grammar service is busy. Try again in a minute.');
    }
}

async function wordCount(sock, chatId, message, input = '') {
    const text = (input || quotedText(message)).trim();
    if (!text) return fail(sock, chatId, message, 'TEXT REQUIRED', 'Reply to a message with *.wordcount*');
    const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
    const sentences = text.split(/[.!?]+(?:\s|$)/).filter((s) => s.trim());
    const long = sentences.filter((s) => s.trim().split(/\s+/).length > 30).length;
    await say(sock, chatId, message, '🔢 WORD COUNT', [
        `Words      : *${words.length}*`,
        `Characters : ${text.length}`,
        `Sentences  : ${sentences.length}`,
        `Paragraphs : ${text.split(/\n\s*\n/).length}`,
        `Read time  : ${Math.max(1, Math.round(words.length / 220))} min`,
        `Sentences over 30 words : ${long}`
    ]);
}

module.exports = {
    scholarCommand: guard(scholar),
    refsCommand: guard(refs),
    evidenceCommand: guard(evidence),
    essayPlanCommand: guard(essayPlan),
    grammarCommand: guard(grammar),
    wordCountCommand: guard(wordCount),
    cite // exported for testing
};
