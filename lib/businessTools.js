'use strict';
/* Pure helpers for bookings + invoices (unit-testable, no WhatsApp deps). */

function tzOffsetMs(timeZone, date) {
    try {
        const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date);
        const g = (t) => Number(parts.find(p => p.type === t)?.value || 0);
        return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second')) - Math.floor(date.getTime() / 1000) * 1000;
    } catch (_) { return 2 * 3600e3; } // Africa/Lusaka fallback
}
function wallToDate(y, mo, d, h, mi, timeZone) {
    const guess = Date.UTC(y, mo - 1, d, h, mi);
    return new Date(guess - tzOffsetMs(timeZone, new Date(guess)));
}
function zonedParts(date, timeZone) {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const g = (t) => Number(parts.find(p => p.type === t)?.value || 0);
    return { y: g('year'), mo: g('month'), d: g('day') };
}
/* Parse: "2026-12-31 10:00 haircut" | "31/12/2026 10:00 haircut" |
 * "tomorrow 10:00 haircut" | "today 14:30 consult" | "10:00 haircut" (today,
 * or tomorrow if past). Returns { at: Date, service } or null. */
function parseBooking(text, now = new Date(), timeZone = 'Africa/Lusaka') {
    const t = String(text || '').trim();
    const timeM = t.match(/\b([01]?\d|2[0-3]):([0-5]\d)\s*(am|pm)?\b/i);
    if (!timeM) return null;
    let h = Number(timeM[1]); const mi = Number(timeM[2]);
    if (/pm/i.test(timeM[3] || '') && h < 12) h += 12;
    if (/am/i.test(timeM[3] || '') && h === 12) h = 0;
    let y, mo, d, rest = t;
    let m = t.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
    if (m) { [, y, mo, d] = m.map(Number); rest = rest.replace(m[0], ' '); }
    else if ((m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/))) { d = +m[1]; mo = +m[2]; y = +m[3]; rest = rest.replace(m[0], ' '); }
    else {
        const base = zonedParts(now, timeZone);
        const addDays = /\btomorrow\b/i.test(t) ? 1 : 0;
        const tmp = new Date(Date.UTC(base.y, base.mo - 1, base.d + addDays));
        y = tmp.getUTCFullYear(); mo = tmp.getUTCMonth() + 1; d = tmp.getUTCDate();
        rest = rest.replace(/\b(today|tomorrow)\b/i, ' ');
    }
    rest = rest.replace(timeM[0], ' ').replace(/\s+/g, ' ').trim().replace(/^[-–—:,]+|[-–—:,]+$/g, '').trim();
    let at = wallToDate(y, mo, d, h, mi, timeZone);
    if (isNaN(at) || !rest) return null;
    // Bare time already past today -> tomorrow.
    if (!/\b(today|tomorrow)\b/i.test(t) && !/\d{4}[-/]|\d{1,2}\/\d{1,2}\//.test(t) && at <= now) at = new Date(at.getTime() + 86400e3);
    return { at, service: rest };
}
const fmtWhen = (iso, timeZone = 'Africa/Lusaka') => {
    try { return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)); }
    catch (_) { return String(iso); }
};
const money = (n, cur = 'K') => `${cur}${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/* .invoice Customer Name | Website design x1 @1500 ; Hosting x2 @250
 * Optional trailing "| tax 16%" segment. Returns {customer, items, taxRate, subtotal, tax, total} or null. */
function parseInvoice(text) {
    const parts = String(text || '').split('|').map(x => x.trim()).filter(Boolean);
    if (parts.length < 2) return null;
    const customer = parts[0];
    let taxRate = 0;
    const itemChunks = [];
    for (const p of parts.slice(1)) {
        const tm = p.match(/^tax\s+([\d.]+)\s*%$/i);
        if (tm) { taxRate = Number(tm[1]) / 100; continue; }
        itemChunks.push(...p.split(';').map(x => x.trim()).filter(Boolean));
    }
    const items = [];
    for (const c of itemChunks) {
        const m = c.match(/^(.*?)(?:\s*x\s*(\d+(?:\.\d+)?))?\s*@\s*K?\s*([\d,]+(?:\.\d+)?)$/i);
        if (!m || !m[1].trim()) return null;
        const qty = Number(m[2] || 1), price = Number(m[3].replace(/,/g, ''));
        if (!(qty > 0) || !(price >= 0)) return null;
        items.push({ name: m[1].trim(), qty, price, amount: qty * price });
    }
    if (!items.length) return null;
    const subtotal = items.reduce((a, i) => a + i.amount, 0);
    const tax = subtotal * taxRate;
    return { customer, items, taxRate, subtotal, tax, total: subtotal + tax };
}
const pdfEsc = (s) => String(s).replace(/[^\x20-\x7E]/g, '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
/* Minimal valid one-page PDF, no dependencies. */
function buildInvoicePdf({ business = 'Business', number = '', date = '', customer = '', items = [], subtotal = 0, tax = 0, taxRate = 0, total = 0, notes = [] }) {
    const lines = [
        [business, 20, true], [`INVOICE ${number}`, 13, true], [date, 11, false], ['', 11, false],
        [`Billed to: ${customer}`, 12, true], ['', 11, false]
    ];
    for (const i of items) lines.push([`${i.name}  x${i.qty}  @ ${money(i.price)}  =  ${money(i.amount)}`, 11, false]);
    lines.push(['', 11, false], [`Subtotal: ${money(subtotal)}`, 11, false]);
    if (taxRate) lines.push([`Tax (${(taxRate * 100).toFixed(0)}%): ${money(tax)}`, 11, false]);
    lines.push([`TOTAL DUE: ${money(total)}`, 14, true], ['', 11, false]);
    for (const n of notes) lines.push([String(n), 10, false]);
    lines.push(['Thank you for your business!', 11, false], ['Powered by TRESFOR-XD - ANICADE TECH', 9, false]);
    let y = 790; const ops = [];
    for (const [text, size, bold] of lines) {
        if (text) ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf 50 ${y} Td (${pdfEsc(text)}) Tj ET`);
        y -= size + 8;
    }
    const stream = ops.join('\n');
    const objs = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
        `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'
    ];
    let pdf = '%PDF-1.4\n'; const offsets = [];
    objs.forEach((o, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = Buffer.byteLength(pdf);
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('') +
        `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return Buffer.from(pdf, 'latin1');
}
module.exports = { parseBooking, fmtWhen, money, parseInvoice, buildInvoicePdf };
