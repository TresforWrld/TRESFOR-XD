/* TRESFOR-XD Business Import — fetch a public website / Facebook Page
 * and draft a business profile (name/about/location/contact/catalogue/
 * FAQ) for the owner to approve before anything is saved.
 * Public pages only: no login, no bypassing. Facebook often serves a
 * login wall to bots; then only the public og: tags (if any) are used
 * and the draft says so honestly. */
const dns = require('dns').promises;
const net = require('net');

const MAX_BYTES = 1_500_000;
const TIMEOUT_MS = 15000;

function isPrivateIp(ip) {
    if (!net.isIP(ip)) return false;
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number);
        return a === 10 || a === 127 || a === 0 ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) ||
            (a === 169 && b === 254) ||
            (a === 100 && b >= 64 && b <= 127);
    }
    const low = ip.toLowerCase();
    return low === '::1' || low.startsWith('fe80') || low.startsWith('fc') || low.startsWith('fd') || low === '::';
}

async function assertPublicUrl(rawUrl, opts = {}) {
    let url;
    try { url = new URL(String(rawUrl || '').trim()); } catch (_) { throw new Error('That does not look like a valid URL.'); }
    if (!/^https?:$/.test(url.protocol)) throw new Error('Only http/https links can be imported.');
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
        throw new Error('That address is not a public website.');
    }
    if (net.isIP(host)) {
        if (isPrivateIp(host)) throw new Error('That address is not a public website.');
    } else if (!opts.skipDns) {
        let records = [];
        try { records = await dns.lookup(host, { all: true }); } catch (_) { throw new Error('Could not resolve that website address.'); }
        if (!records.length || records.some(r => isPrivateIp(r.address))) {
            throw new Error('That address is not a public website.');
        }
    }
    return url;
}

async function fetchPublicPage(rawUrl, opts = {}) {
    const fetchImpl = opts.fetchImpl || fetch;
    let url = await assertPublicUrl(rawUrl, opts);
    for (let hop = 0; hop <= 4; hop++) {
        const res = await fetchImpl(url.href, {
            redirect: 'manual',
            signal: AbortSignal.timeout(TIMEOUT_MS),
            headers: {
                'user-agent': 'Mozilla/5.0 (compatible; TRESFOR-XD Business Import; +https://anicadetech.xyz/bots)',
                accept: 'text/html,application/xhtml+xml'
            }
        });
        if ([301, 302, 303, 307, 308].includes(res.status)) {
            const loc = res.headers.get('location');
            if (!loc || hop === 4) throw new Error('Too many redirects from that link.');
            url = await assertPublicUrl(new URL(loc, url).href, opts);
            continue;
        }
        if (!res.ok) throw new Error(`The page answered HTTP ${res.status}. It may block bots or need login.`);
        const type = res.headers.get('content-type') || '';
        if (type && !/text\/html|application\/xhtml|text\/plain/.test(type)) {
            throw new Error('That link is not a web page I can read.');
        }
        const buf = Buffer.from(await res.arrayBuffer());
        return { html: buf.subarray(0, MAX_BYTES).toString('utf8'), finalUrl: url.href };
    }
    throw new Error('Too many redirects from that link.');
}

const decodeEntities = (s) => String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n) || 32));
const clean = (s, max = 300) => decodeEntities(String(s || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim().slice(0, max);

function metaContent(html, key) {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*>`, 'i');
    const tag = html.match(re)?.[0] || '';
    return clean(tag.match(/content=["']([^"']*)["']/i)?.[1] || '', 400);
}

function jsonLdBlocks(html) {
    const blocks = [];
    for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        try {
            const data = JSON.parse(m[1].trim());
            blocks.push(...(Array.isArray(data) ? data : [data, ...(data['@graph'] || [])]));
        } catch (_) {}
    }
    return blocks.filter(b => b && typeof b === 'object');
}

const PRICE_RE = /(?:K|ZMW|USD|\$)\s?\d[\d,]*(?:\.\d{2})?/i;

function parseBusinessHtml(html, sourceUrl = '') {
    const isFacebook = /(^|\.)facebook\.com/i.test(new URL(sourceUrl || 'https://example.com').hostname);
    const ld = jsonLdBlocks(html);
    const org = ld.find(b => /LocalBusiness|Organization|Store|Restaurant|Shop/i.test(String(b['@type'] || ''))) || {};
    const title = clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '', 120);
    const h1 = clean(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '', 120);
    let name = clean(org.name || metaContent(html, 'og:site_name') || metaContent(html, 'og:title') || h1 || title, 80);
    name = name.replace(/\s*[|–—-]\s*(Home|Facebook|Official Site|Welcome).*$/i, '').trim();
    if (/^(log in|facebook|sign up)/i.test(name)) name = '';

    const about = clean(org.description || metaContent(html, 'og:description') ||
        metaContent(html, 'description'), 400);
    const addr = org.address;
    const location = clean(typeof addr === 'string' ? addr :
        [addr?.streetAddress, addr?.addressLocality, addr?.addressRegion, addr?.addressCountry].filter(Boolean).join(', '), 160);

    const text = clean(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' '), 60000);
    const phone = clean(org.telephone || text.match(/(?:\+?260|0)[\s-]?(?:7[5-9]|9[5-9]|2[0-9])[\s-]?\d{3}[\s-]?\d{4}/)?.[0] ||
        text.match(/\+\d{1,3}[\s-]?\d{3,4}[\s-]?\d{3,4}[\s-]?\d{3,4}/)?.[0] || '', 40);
    const email = clean(org.email || text.match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/)?.[0] || '', 80);
    const contact = [phone, email].filter(Boolean).join(' · ');
    const hoursMatch = text.match(/(?:mon|monday)[^.;]{0,60}?(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*[-–]\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i)?.[0] ||
        text.match(/open(?:ing)? hours?[^.;]{0,80}/i)?.[0] || '';

    // Catalogue: JSON-LD products first, then priced list/heading lines.
    const catalogue = [];
    const seen = new Set();
    const addItem = (itemName, price, desc) => {
        const n = clean(itemName, 60);
        if (!n || n.length < 3 || seen.has(n.toLowerCase()) || catalogue.length >= 20) return;
        seen.add(n.toLowerCase());
        catalogue.push({ name: n, price: clean(price, 30), desc: clean(desc, 120) });
    };
    for (const b of ld) {
        if (/Product|Service|MenuItem/i.test(String(b['@type'] || ''))) {
            const offer = Array.isArray(b.offers) ? b.offers[0] : b.offers;
            addItem(b.name, offer?.price ? `${offer.priceCurrency || ''} ${offer.price}`.trim() : '', b.description);
        }
        const items = b.hasOfferCatalog?.itemListElement || b.makesOffer || [];
        for (const it of Array.isArray(items) ? items : [items]) {
            const offer = it?.itemOffered || it;
            if (offer?.name) addItem(offer.name, it?.price ? `${it.priceCurrency || ''} ${it.price}`.trim() : '', offer.description);
        }
    }
    if (catalogue.length < 20) {
        for (const m of html.matchAll(/<(?:li|h2|h3|h4|p|div|span)[^>]*>([\s\S]{3,220}?)<\/(?:li|h2|h3|h4|p|div|span)>/gi)) {
            const line = clean(m[1], 160);
            const price = line.match(PRICE_RE)?.[0];
            if (!price) continue;
            const itemName = line.replace(PRICE_RE, '').replace(/[-–—:·|]+$/g, '').trim();
            if (itemName.split(' ').length <= 8) addItem(itemName, price, '');
            if (catalogue.length >= 20) break;
        }
    }

    const faq = [];
    if (location) faq.push({ q: 'Where are you located?', a: location });
    if (hoursMatch) faq.push({ q: 'What are your opening hours?', a: clean(hoursMatch, 160) });
    if (contact) faq.push({ q: 'How can I contact you?', a: contact });
    if (catalogue.length) faq.push({ q: 'What do you sell?', a: catalogue.slice(0, 6).map(i => i.name).join(', ') });
    faq.push({ q: 'How do I order?', a: 'Tap Place an order in this chat and tell us the item. We will confirm shortly.' });

    const loginWall = isFacebook && (!name || /log in|sign up/i.test(title)) && !about;
    return {
        draft: { name, about, location, contact, catalogue, faq },
        source: sourceUrl, isFacebook, loginWall
    };
}

async function importBusinessFromUrl(rawUrl, opts = {}) {
    const { html, finalUrl } = await fetchPublicPage(rawUrl, opts);
    return parseBusinessHtml(html, finalUrl);
}

module.exports = { importBusinessFromUrl, parseBusinessHtml, fetchPublicPage, assertPublicUrl, isPrivateIp };
