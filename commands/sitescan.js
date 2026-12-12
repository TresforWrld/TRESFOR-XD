/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/sitescan.js
 * Description : Admin-only website security self-check.
 *               Passive checks (any public site): SSL/TLS certificate, HTTPS
 *               redirect, security headers, cookie flags, domain age/expiry
 *               (RDAP), DNS/SPF/DMARC/CAA, tech disclosure, mixed content.
 *               Deep checks (only domains in SITESCAN_ALLOWLIST): looks for
 *               exposed files such as .env, .git, phpinfo, backups.
 *
 * Usage       : .sitescan example.com
 *               .sitescan example.com deep
 *
 * Safety      : Owner/sudo only, 30s cooldown per sender, private/internal
 *               IPs are blocked (no SSRF), redirects are re-validated, and
 *               secrets found are never printed, only reported.
 * ============================================================================ */

const tls = require('tls');
const dns = require('dns');
const dnsp = dns.promises;
const net = require('net');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const axios = require('axios');
const settings = require('../settings');

const UA = 'TRESFOR-XD-SiteScan/1.0 (owner security self-check)';
const REQ_TIMEOUT_MS = 10000;
const COOLDOWN_MS = 30 * 1000;
const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443']);

const lastRun = new Map();

// ----------------------------------------------------------------------------
// Branding / formatting
// ----------------------------------------------------------------------------
function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function banner(lines, headerTag = '🛡️ SITE SECURITY SCAN') {
    const brand = getBrandTitle();
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${lines.join('\n')}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function getMessageText(message) {
    const m = message?.message || {};
    return String(
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
}

// ----------------------------------------------------------------------------
// Authorization (owner / sudo only)
// ----------------------------------------------------------------------------
async function isAuthorized(sock, chatId, message) {
    if (message?.key?.fromMe) return true;
    const senderId = message?.key?.participant || message?.key?.remoteJid || '';
    try {
        // KnightBot-style helper: isOwnerOrSudo(senderId, sock, chatId)
        const isOwnerOrSudo = require('../lib/isOwner');
        return Boolean(await isOwnerOrSudo(senderId, sock, chatId));
    } catch (_) {
        const owner = String(settings?.ownerNumber || '').replace(/\D/g, '');
        return Boolean(owner) && senderId.includes(owner);
    }
}

// ----------------------------------------------------------------------------
// Allowlist for deep checks
// ----------------------------------------------------------------------------
function getAllowlist() {
    const fromSettings = Array.isArray(settings?.scanAllowlist)
        ? settings.scanAllowlist.join(',')
        : settings?.scanAllowlist || '';
    return String(process.env.SITESCAN_ALLOWLIST || fromSettings || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
}

function isAllowlisted(host) {
    const h = host.toLowerCase();
    return getAllowlist().some((d) => h === d || h.endsWith(`.${d}`));
}

// ----------------------------------------------------------------------------
// SSRF protection
// ----------------------------------------------------------------------------
function isPrivateIp(ip) {
    if (!net.isIP(ip)) return true;
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number);
        return (
            a === 0 || a === 10 || a === 127 ||
            (a === 100 && b >= 64 && b <= 127) ||
            (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) ||
            (a === 192 && b === 0) ||
            a >= 224
        );
    }
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return true;
    if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
    if (/^f[cd]/.test(v) || /^fe[89ab]/.test(v)) return true;
    return false;
}

// Used by every socket the scanner opens, so the check happens at connect time.
function safeLookup(hostname, options, callback) {
    if (typeof options === 'function') {
        callback = options;
        options = {};
    }
    dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
        if (err) return callback(err);
        const ok = addrs.filter((a) => !isPrivateIp(a.address));
        if (!ok.length) {
            return callback(new Error('Target resolves to a private or reserved address (blocked)'));
        }
        if (options && options.all) return callback(null, ok);
        return callback(null, ok[0].address, ok[0].family);
    });
}

const httpsAgent = new https.Agent({ lookup: safeLookup, rejectUnauthorized: false, keepAlive: false });
const httpAgent = new http.Agent({ lookup: safeLookup, keepAlive: false });

function parseTarget(raw) {
    let s = String(raw || '').trim().replace(/^<|>$/g, '');
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
    let u;
    try {
        u = new URL(s);
    } catch (_) {
        return null;
    }
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (!host || net.isIP(host) || !host.includes('.')) return null; // domains only
    if (!ALLOWED_PORTS.has(u.port)) return null;
    return u;
}

// ----------------------------------------------------------------------------
// HTTP helpers
// ----------------------------------------------------------------------------
function readLimited(stream, max) {
    return new Promise((resolve) => {
        if (!max) {
            stream.destroy();
            return resolve(Buffer.alloc(0));
        }
        const chunks = [];
        let size = 0;
        let done = false;
        let timer = null;
        const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve(Buffer.concat(chunks));
        };
        timer = setTimeout(() => {
            stream.destroy();
            finish();
        }, REQ_TIMEOUT_MS);
        stream.on('data', (c) => {
            chunks.push(c);
            size += c.length;
            if (size >= max) {
                stream.destroy();
                finish();
            }
        });
        stream.on('end', finish);
        stream.on('error', finish);
        stream.on('close', finish);
    });
}

// Follows redirects manually so every hop is re-validated.
async function safeRequest(urlStr, { maxBody = 0, hops = 4 } = {}) {
    let current = urlStr;
    const chain = [];
    for (let i = 0; i <= hops; i += 1) {
        const u = parseTarget(current);
        if (!u) throw new Error('Blocked or invalid target');
        const res = await axios.request({
            url: u.href,
            method: 'GET',
            httpAgent,
            httpsAgent,
            timeout: REQ_TIMEOUT_MS,
            maxRedirects: 0,
            validateStatus: () => true,
            responseType: 'stream',
            headers: { 'User-Agent': UA, Accept: '*/*' }
        });
        const body = await readLimited(res.data, maxBody);
        chain.push({ url: u.href, status: res.status });
        const loc = res.headers?.location;
        if (res.status >= 300 && res.status < 400 && loc && i < hops) {
            current = new URL(loc, u).href;
            continue;
        }
        return { status: res.status, headers: res.headers || {}, body, finalUrl: u.href, chain };
    }
    throw new Error('Too many redirects');
}

// ----------------------------------------------------------------------------
// TLS inspection
// ----------------------------------------------------------------------------
function inspectTls(host, port = 443) {
    return new Promise((resolve) => {
        let settled = false;
        const done = (v) => {
            if (settled) return;
            settled = true;
            resolve(v);
        };
        const socket = tls.connect(
            { host, port, servername: host, rejectUnauthorized: false, lookup: safeLookup, timeout: REQ_TIMEOUT_MS },
            () => {
                try {
                    const cert = socket.getPeerCertificate();
                    const idErr = cert && cert.subject ? tls.checkServerIdentity(host, cert) : new Error('No certificate');
                    done({
                        ok: true,
                        authorized: socket.authorized,
                        authError: socket.authorizationError ? String(socket.authorizationError) : '',
                        hostnameMatch: !idErr,
                        protocol: socket.getProtocol(),
                        cipher: socket.getCipher()?.name || '',
                        subject: cert.subject?.CN || '',
                        issuer: cert.issuer?.O || cert.issuer?.CN || '',
                        validFrom: cert.valid_from,
                        validTo: cert.valid_to,
                        bits: cert.bits,
                        isEc: Boolean(cert.asn1Curve),
                        san: String(cert.subjectaltname || '').replace(/DNS:/g, '').split(', ').filter(Boolean).slice(0, 6)
                    });
                } catch (e) {
                    done({ ok: false, error: e.message });
                } finally {
                    socket.end();
                }
            }
        );
        socket.on('timeout', () => {
            socket.destroy();
            done({ ok: false, error: 'TLS connection timed out' });
        });
        socket.on('error', (e) => done({ ok: false, error: e.message }));
    });
}

// ----------------------------------------------------------------------------
// Domain info (RDAP) and DNS
// ----------------------------------------------------------------------------
const SECOND_LEVELS = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'or', 'ne', 'go']);

function registrableDomain(host) {
    const p = host.toLowerCase().split('.');
    if (p.length <= 2) return host.toLowerCase();
    const tld = p[p.length - 1];
    const sld = p[p.length - 2];
    if (tld.length === 2 && SECOND_LEVELS.has(sld)) return p.slice(-3).join('.');
    return p.slice(-2).join('.');
}

async function rdapLookup(domain) {
    try {
        const res = await axios.get(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
            timeout: 15000,
            maxRedirects: 5,
            validateStatus: (s) => s < 500,
            headers: { 'User-Agent': UA, Accept: 'application/rdap+json, application/json' }
        });
        if (res.status !== 200 || !res.data) return null;
        const events = Array.isArray(res.data.events) ? res.data.events : [];
        const when = (action) => events.find((e) => e.eventAction === action)?.eventDate || '';
        let registrar = '';
        const reg = (res.data.entities || []).find((e) => (e.roles || []).includes('registrar'));
        const fn = reg?.vcardArray?.[1]?.find((r) => r[0] === 'fn');
        if (fn) registrar = fn[3];
        return {
            created: when('registration'),
            expires: when('expiration'),
            updated: when('last changed'),
            registrar
        };
    } catch (_) {
        return null;
    }
}

async function dnsChecks(host, domain) {
    const safe = (p) => p.catch(() => []);
    const [a, aaaa, mx, txt, dmarc, caa] = await Promise.all([
        safe(dnsp.resolve4(host)),
        safe(dnsp.resolve6(host)),
        safe(dnsp.resolveMx(domain)),
        safe(dnsp.resolveTxt(domain)),
        safe(dnsp.resolveTxt(`_dmarc.${domain}`)),
        dnsp.resolveCaa ? safe(dnsp.resolveCaa(domain)) : Promise.resolve([])
    ]);
    const flat = (rows) => rows.map((r) => (Array.isArray(r) ? r.join('') : String(r)));
    const spf = flat(txt).find((t) => /^v=spf1/i.test(t)) || '';
    const dmarcRec = flat(dmarc).find((t) => /^v=DMARC1/i.test(t)) || '';
    const policy = (dmarcRec.match(/;\s*p=(none|quarantine|reject)/i) || [])[1] || '';
    return {
        ipv4: a,
        ipv6: aaaa,
        hasMx: mx.length > 0,
        spf,
        dmarc: dmarcRec,
        dmarcPolicy: policy.toLowerCase(),
        caa: caa.length > 0
    };
}

// ----------------------------------------------------------------------------
// Analysis
// ----------------------------------------------------------------------------
function daysUntil(dateStr) {
    const t = new Date(dateStr).getTime();
    return Number.isFinite(t) ? Math.floor((t - Date.now()) / 86400000) : null;
}

function fmtDate(dateStr) {
    const d = new Date(dateStr);
    return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : 'N/A';
}

function ageString(dateStr) {
    const t = new Date(dateStr).getTime();
    if (!Number.isFinite(t)) return 'N/A';
    const days = Math.floor((Date.now() - t) / 86400000);
    const years = Math.floor(days / 365);
    const months = Math.floor((days % 365) / 30);
    return years > 0 ? `${years}y ${months}m` : `${Math.max(days, 0)}d`;
}

function analyzeTls(info) {
    const f = [];
    if (!info.ok) {
        f.push({ sev: 'high', msg: `HTTPS/TLS not reachable (${info.error || 'unknown error'})` });
        return f;
    }
    if (!info.authorized) f.push({ sev: 'high', msg: `Certificate not trusted: ${info.authError || 'unknown reason'}` });
    if (!info.hostnameMatch) f.push({ sev: 'high', msg: 'Certificate does not match this hostname' });

    const left = daysUntil(info.validTo);
    if (left !== null) {
        if (left < 0) f.push({ sev: 'high', msg: `Certificate EXPIRED ${Math.abs(left)} days ago` });
        else if (left < 14) f.push({ sev: 'high', msg: `Certificate expires in ${left} days` });
        else if (left < 30) f.push({ sev: 'med', msg: `Certificate expires in ${left} days` });
        else f.push({ sev: 'ok', msg: `Certificate valid until ${fmtDate(info.validTo)} (${left} days left)` });
    }

    if (info.protocol === 'TLSv1.3' || info.protocol === 'TLSv1.2') {
        f.push({ sev: 'ok', msg: `Negotiated ${info.protocol}` });
    } else {
        f.push({ sev: 'high', msg: `Outdated protocol negotiated: ${info.protocol}` });
    }
    if (!info.isEc && info.bits && info.bits < 2048) {
        f.push({ sev: 'med', msg: `Weak RSA key (${info.bits} bits)` });
    }
    return f;
}

function analyzeHeaders(headers, isHttps) {
    const f = [];
    const h = {};
    Object.keys(headers || {}).forEach((k) => { h[k.toLowerCase()] = headers[k]; });

    if (isHttps) {
        const hsts = h['strict-transport-security'];
        if (!hsts) f.push({ sev: 'med', msg: 'Missing Strict-Transport-Security (HSTS)' });
        else {
            const maxAge = Number((String(hsts).match(/max-age=(\d+)/i) || [])[1] || 0);
            if (maxAge < 15552000) f.push({ sev: 'low', msg: 'HSTS max-age is under 6 months' });
            else f.push({ sev: 'ok', msg: 'HSTS enabled' });
        }
    }

    const csp = h['content-security-policy'];
    if (!csp) f.push({ sev: 'med', msg: 'Missing Content-Security-Policy' });
    else f.push({ sev: 'ok', msg: 'Content-Security-Policy present' });

    const hasFrameProtection = h['x-frame-options'] || /frame-ancestors/i.test(String(csp || ''));
    if (!hasFrameProtection) f.push({ sev: 'low', msg: 'No clickjacking protection (X-Frame-Options / frame-ancestors)' });

    if (String(h['x-content-type-options'] || '').toLowerCase() !== 'nosniff') {
        f.push({ sev: 'low', msg: 'Missing X-Content-Type-Options: nosniff' });
    }
    if (!h['referrer-policy']) f.push({ sev: 'low', msg: 'Missing Referrer-Policy' });
    if (!h['permissions-policy']) f.push({ sev: 'info', msg: 'No Permissions-Policy header' });

    if (h['server'] && /\d/.test(String(h['server']))) {
        f.push({ sev: 'low', msg: `Server header reveals version: ${String(h['server']).slice(0, 40)}` });
    }
    if (h['x-powered-by']) f.push({ sev: 'low', msg: `X-Powered-By reveals stack: ${String(h['x-powered-by']).slice(0, 40)}` });
    if (h['x-aspnet-version']) f.push({ sev: 'low', msg: 'X-AspNet-Version header exposed' });

    const acao = String(h['access-control-allow-origin'] || '');
    if (acao === '*' && String(h['access-control-allow-credentials'] || '').toLowerCase() === 'true') {
        f.push({ sev: 'high', msg: 'CORS allows any origin with credentials' });
    } else if (acao === '*') {
        f.push({ sev: 'info', msg: 'CORS allows any origin (fine for public APIs only)' });
    }

    const cookies = [].concat(h['set-cookie'] || []);
    if (cookies.length) {
        const noSecure = isHttps ? cookies.filter((c) => !/;\s*secure/i.test(c)).length : 0;
        const noHttpOnly = cookies.filter((c) => !/;\s*httponly/i.test(c)).length;
        const noSameSite = cookies.filter((c) => !/;\s*samesite/i.test(c)).length;
        if (noSecure) f.push({ sev: 'med', msg: `${noSecure}/${cookies.length} cookies missing Secure flag` });
        if (noHttpOnly) f.push({ sev: 'low', msg: `${noHttpOnly}/${cookies.length} cookies missing HttpOnly` });
        if (noSameSite) f.push({ sev: 'low', msg: `${noSameSite}/${cookies.length} cookies missing SameSite` });
        if (!noSecure && !noHttpOnly && !noSameSite) f.push({ sev: 'ok', msg: 'Cookie flags look good' });
    }
    return f;
}

function detectTech(headers, bodyText) {
    const h = {};
    Object.keys(headers || {}).forEach((k) => { h[k.toLowerCase()] = headers[k]; });
    const tech = [];
    if (h['cf-ray'] || /cloudflare/i.test(String(h['server'] || ''))) tech.push('Cloudflare');
    if (h['x-vercel-id']) tech.push('Vercel');
    if (h['x-nf-request-id']) tech.push('Netlify');
    if (/nginx/i.test(String(h['server'] || ''))) tech.push('nginx');
    if (/apache/i.test(String(h['server'] || ''))) tech.push('Apache');
    if (h['x-powered-by']) tech.push(String(h['x-powered-by']).split(',')[0].slice(0, 30));
    const gen = (bodyText.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)/i) || [])[1];
    if (gen) tech.push(gen.slice(0, 40));
    return [...new Set(tech)];
}

// ----------------------------------------------------------------------------
// Deep exposure checks (allowlisted domains only)
// ----------------------------------------------------------------------------
const EXPOSURE_CHECKS = [
    { path: '/.env', sev: 'high', label: 'Exposed .env file', match: (r, t) => r.status === 200 && /^[A-Z][A-Z0-9_]*\s*=/m.test(t) && !/<html/i.test(t) },
    { path: '/.git/HEAD', sev: 'high', label: 'Exposed .git repository', match: (r, t) => r.status === 200 && /^ref:\s/.test(t) },
    { path: '/.git/config', sev: 'high', label: 'Exposed .git/config', match: (r, t) => r.status === 200 && /\[core\]/.test(t) },
    { path: '/wp-config.php.bak', sev: 'high', label: 'Exposed WordPress config backup', match: (r, t) => r.status === 200 && /DB_PASSWORD|DB_NAME/.test(t) },
    { path: '/phpinfo.php', sev: 'med', label: 'phpinfo() page exposed', match: (r, t) => r.status === 200 && /PHP Version|phpinfo\(\)/i.test(t) },
    { path: '/server-status', sev: 'med', label: 'Apache server-status exposed', match: (r, t) => r.status === 200 && /Apache Server Status/i.test(t) },
    { path: '/backup.zip', sev: 'high', label: 'Downloadable backup.zip', match: (r) => r.status === 200 && r.body.slice(0, 2).toString('latin1') === 'PK' },
    { path: '/dump.sql', sev: 'high', label: 'Downloadable SQL dump', match: (r, t) => r.status === 200 && /CREATE TABLE|INSERT INTO/i.test(t) },
    { path: '/phpmyadmin/', sev: 'low', label: 'phpMyAdmin reachable from the internet', statusOnly: true, match: (r) => r.status === 200 || r.status === 401 },
    { path: '/admin', sev: 'info', label: '/admin path reachable', statusOnly: true, match: (r) => r.status === 200 || r.status === 401 }
];

async function deepChecks(origin) {
    const probe = await safeRequest(`${origin}/${crypto.randomBytes(8).toString('hex')}`, { maxBody: 1000, hops: 0 }).catch(() => null);
    const soft404 = Boolean(probe && probe.status === 200);

    const results = await Promise.all(
        EXPOSURE_CHECKS.map(async (chk) => {
            if (soft404 && chk.statusOnly) return null;
            const r = await safeRequest(`${origin}${chk.path}`, { maxBody: 20000, hops: 0 }).catch(() => null);
            if (!r) return null;
            const text = r.body.toString('latin1');
            return chk.match(r, text) ? { sev: chk.sev, msg: `${chk.label} (${chk.path})` } : null;
        })
    );

    const findings = results.filter(Boolean);
    if (!findings.length) findings.push({ sev: 'ok', msg: 'No common exposed files found' });
    if (soft404) findings.push({ sev: 'info', msg: 'Site returns 200 for unknown paths, so path-only checks were skipped' });
    return findings;
}

// ----------------------------------------------------------------------------
// Scoring and rendering
// ----------------------------------------------------------------------------
const ICON = { high: '🔴', med: '🟠', low: '🟡', info: 'ℹ️', ok: '✅' };

function scoreFindings(all) {
    const count = (s) => all.filter((x) => x.sev === s).length;
    const score = Math.max(0, 100 - count('high') * 20 - count('med') * 10 - count('low') * 4);
    const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 65 ? 'C' : score >= 50 ? 'D' : 'F';
    return { score, grade, high: count('high'), med: count('med'), low: count('low') };
}

function renderSection(title, findings, extra = []) {
    const lines = [`*${title}*`];
    extra.forEach((e) => lines.push(`• ${e}`));
    findings.forEach((x) => lines.push(`${ICON[x.sev] || '•'} ${x.msg}`));
    return lines.join('\n');
}

// ----------------------------------------------------------------------------
// Main scan
// ----------------------------------------------------------------------------
async function runScan(u, wantDeep) {
    const host = u.hostname.toLowerCase();
    const domain = registrableDomain(host);
    const origin = `https://${host}`;
    const sections = [];
    const all = [];

    const [tlsInfo, rdap, dnsInfo, main, httpProbe, secTxt] = await Promise.all([
        inspectTls(host, 443),
        rdapLookup(domain),
        dnsChecks(host, domain),
        safeRequest(origin, { maxBody: 200 * 1024, hops: 4 }).catch((e) => ({ error: e.message })),
        safeRequest(`http://${host}`, { maxBody: 0, hops: 0 }).catch(() => null),
        safeRequest(`${origin}/.well-known/security.txt`, { maxBody: 2000, hops: 0 }).catch(() => null)
    ]);

    // SSL/TLS
    const tlsFindings = analyzeTls(tlsInfo);
    const tlsExtra = [];
    if (tlsInfo.ok) {
        tlsExtra.push(`Issuer: ${tlsInfo.issuer || 'N/A'}`);
        tlsExtra.push(`Valid: ${fmtDate(tlsInfo.validFrom)} → ${fmtDate(tlsInfo.validTo)}`);
    }
    if (httpProbe) {
        const loc = String(httpProbe.headers?.location || '');
        if (httpProbe.status >= 300 && httpProbe.status < 400 && /^https:/i.test(loc)) {
            tlsFindings.push({ sev: 'ok', msg: 'HTTP redirects to HTTPS' });
        } else {
            tlsFindings.push({ sev: 'med', msg: 'HTTP does not redirect to HTTPS' });
        }
    }
    sections.push(renderSection('🔐 SSL / TLS', tlsFindings, tlsExtra));
    all.push(...tlsFindings);

    // HTTP response
    let techLine = [];
    if (main && !main.error) {
        const bodyText = main.body.toString('utf8');
        const hdrFindings = analyzeHeaders(main.headers, /^https:/i.test(main.finalUrl));
        const mixed = (bodyText.match(/\bsrc=["']http:\/\//gi) || []).length;
        if (mixed && /^https:/i.test(main.finalUrl)) {
            hdrFindings.push({ sev: 'med', msg: `Mixed content: ${mixed} resource(s) loaded over http://` });
        }
        techLine = detectTech(main.headers, bodyText);
        const extra = [`Status: ${main.status}${main.chain.length > 1 ? ` (after ${main.chain.length - 1} redirect(s))` : ''}`];
        if (techLine.length) extra.push(`Tech: ${techLine.join(', ')}`);
        sections.push(renderSection('🧱 Headers & Cookies', hdrFindings, extra));
        all.push(...hdrFindings);
    } else {
        const f = [{ sev: 'info', msg: `Could not fetch site over HTTPS (${main?.error || 'no response'})` }];
        sections.push(renderSection('🧱 Headers & Cookies', f));
    }

    // security.txt
    if (secTxt && secTxt.status === 200 && /contact:/i.test(secTxt.body.toString('utf8'))) {
        sections.push(renderSection('📬 Disclosure', [{ sev: 'ok', msg: 'security.txt published' }]));
    } else {
        sections.push(renderSection('📬 Disclosure', [{ sev: 'info', msg: 'No security.txt (optional, helps researchers reach you)' }]));
    }

    // Domain info
    const domFindings = [];
    const domExtra = [`Domain: ${domain}`];
    if (rdap && rdap.created) {
        domExtra.push(`Created: ${fmtDate(rdap.created)} (${ageString(rdap.created)} old)`);
        if (rdap.expires) {
            const left = daysUntil(rdap.expires);
            domExtra.push(`Expires: ${fmtDate(rdap.expires)}${left !== null ? ` (${left} days)` : ''}`);
            if (left !== null && left < 30) domFindings.push({ sev: left < 0 ? 'high' : 'med', msg: 'Domain registration expires soon' });
        }
        if (rdap.registrar) domExtra.push(`Registrar: ${rdap.registrar}`);
        const ageDays = Math.floor((Date.now() - new Date(rdap.created).getTime()) / 86400000);
        if (ageDays < 30) domFindings.push({ sev: 'info', msg: 'Very new domain (under 30 days)' });
    } else {
        domFindings.push({ sev: 'info', msg: 'RDAP data unavailable for this TLD, try a WHOIS lookup' });
    }
    sections.push(renderSection('🌐 Domain', domFindings, domExtra));
    all.push(...domFindings);

    // DNS and email
    const dnsFindings = [];
    const dnsExtra = [];
    if (dnsInfo.ipv4.length) dnsExtra.push(`IPv4: ${dnsInfo.ipv4.slice(0, 2).join(', ')}`);
    if (dnsInfo.ipv6.length) dnsExtra.push('IPv6: yes');
    if (dnsInfo.hasMx) {
        if (!dnsInfo.spf) dnsFindings.push({ sev: 'med', msg: 'No SPF record (email spoofing risk)' });
        else dnsFindings.push({ sev: 'ok', msg: 'SPF record present' });
        if (!dnsInfo.dmarc) dnsFindings.push({ sev: 'med', msg: 'No DMARC record' });
        else if (dnsInfo.dmarcPolicy === 'none') dnsFindings.push({ sev: 'low', msg: 'DMARC policy is p=none (monitor only)' });
        else dnsFindings.push({ sev: 'ok', msg: `DMARC policy: ${dnsInfo.dmarcPolicy || 'set'}` });
    } else if (!dnsInfo.spf) {
        dnsFindings.push({ sev: 'low', msg: 'No MX and no SPF. Consider "v=spf1 -all" to block spoofed mail' });
    }
    dnsFindings.push(dnsInfo.caa
        ? { sev: 'ok', msg: 'CAA record restricts certificate issuers' }
        : { sev: 'info', msg: 'No CAA record (optional hardening)' });
    sections.push(renderSection('📡 DNS & Email', dnsFindings, dnsExtra));
    all.push(...dnsFindings);

    // Deep checks
    if (wantDeep) {
        if (isAllowlisted(host)) {
            const deep = await deepChecks(origin);
            sections.push(renderSection('🕳️ Exposure Checks', deep));
            all.push(...deep);
        } else {
            sections.push(renderSection('🕳️ Exposure Checks', [{
                sev: 'info',
                msg: `Skipped: ${domain} is not in SITESCAN_ALLOWLIST. Add your own domains there to enable deep checks.`
            }]));
        }
    }

    return { sections, summary: scoreFindings(all), host };
}

async function siteScanCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        if (!(await isAuthorized(sock, chatId, message))) {
            await sock.sendMessage(chatId, {
                text: banner(['🔒 This command is for the bot owner and sudo users only.'], '⚠️ ACCESS DENIED')
            }, { quoted: message });
            return;
        }

        const senderId = message.key.participant || message.key.remoteJid || 'unknown';
        const last = lastRun.get(senderId) || 0;
        if (Date.now() - last < COOLDOWN_MS) {
            const wait = Math.ceil((COOLDOWN_MS - (Date.now() - last)) / 1000);
            await sock.sendMessage(chatId, {
                text: banner([`⏳ Please wait ${wait}s before running another scan.`], '⚠️ COOLDOWN')
            }, { quoted: message });
            return;
        }

        const args = getMessageText(message).split(/\s+/).slice(1);
        const u = parseTarget(args[0]);
        const wantDeep = (args[1] || '').toLowerCase() === 'deep';

        if (!u) {
            await sock.sendMessage(chatId, {
                text: banner([
                    '⚠️ *Usage*',
                    '`.sitescan <domain>`',
                    '`.sitescan <domain> deep`',
                    '',
                    'Example: `.sitescan example.com`',
                    'Domains only (no IPs, localhost or internal addresses).',
                    '',
                    '_Deep mode only runs on domains listed in SITESCAN_ALLOWLIST._'
                ], '🛡️ SITE SCAN USAGE')
            }, { quoted: message });
            return;
        }

        lastRun.set(senderId, Date.now());

        try {
            await sock.sendMessage(chatId, { react: { text: '🔎', key: message.key } });
        } catch (_) {}

        await sock.sendMessage(chatId, {
            text: banner([`🔎 Scanning *${u.hostname}* ...`, '_This can take up to 30 seconds._'])
        }, { quoted: message });

        const result = await Promise.race([
            runScan(u, wantDeep),
            new Promise((_, rej) => setTimeout(() => rej(new Error('Scan timed out')), 60000))
        ]);

        const { score, grade, high, med, low } = result.summary;
        const head = [
            `🌐 *${result.host}*`,
            `📊 Grade: *${grade}*  (${score}/100)`,
            `🔴 ${high} high   🟠 ${med} medium   🟡 ${low} low`,
            ''
        ];
        const foot = [
            '',
            '_Automated checks only. This is not a full penetration test. Use it as a starting point, then review findings manually._'
        ];

        await sock.sendMessage(chatId, {
            text: banner([...head, result.sections.join('\n\n'), ...foot])
        }, { quoted: message });
    } catch (error) {
        console.error('[SITESCAN] Error:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: banner(['❌ Scan failed.', String(error?.message || 'Unknown error').slice(0, 120)], '⚠️ SCAN ERROR')
            }, { quoted: message });
        } catch (_) {}
    }
}

module.exports = siteScanCommand;
