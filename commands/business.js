/* TRESFOR-XD Business Mode — personal-assistant auto-replies, catalogue,
 * orders, appointments, lead capture and call handling.
 * NOTE ON CALLS: Baileys has no WebRTC media stack, so a bot cannot
 * answer/speak on a WhatsApp voice call. Business call handling therefore
 * auto-rejects the call and instantly messages the caller as the assistant
 * (voicemail-style prompt to leave a voice note / message). */
const fs = require('fs');
const path = require('path');
const settings = require('../settings');

const DATA_PATH = process.env.BUSINESS_DATA_PATH || path.join(__dirname, '../data/business.json');
const AI_ENDPOINT = 'https://zellapi.autos/ai/chatbot';
const replyCooldown = new Map();
// Tappable selector state: after tapping Place an order / Book, the
// customer's next plain message is the item / appointment detail.
// menuSentAt lets a typed number work only right after a text-fallback menu.
const pendingPrompt = new Map(); // chatId -> { action: 'order'|'book', at }
const menuSentAt = new Map(); // chatId -> timestamp
const { sendOptionMenu } = require('../lib/downloadOptions');
const { importBusinessFromUrl } = require('../lib/businessImport');
// Business messages are normal plain text: no Unicode box/frame and no
// channel/newsletter context (owner instruction 2026-12-27). The
// plainText flag is internal — send wrappers strip it before sending.
const plain = (text) => ({ text, plainText: true });

const DEFAULTS = {
    enabled: false, away: false, replyMode: 'away', // away | always | off
    ai: false, calls: true,
    name: '', about: '', location: '', contact: '', payment: '',
    pendingImport: null, // draft awaiting owner approve/edit — never live until approved
    greeting: '', awayMessage: '',
    hours: { open: '08:00', close: '17:00', days: [1, 2, 3, 4, 5, 6] }, // 0=Sun
    faq: [], catalogue: [], orders: [], appointments: [], leads: []
};

function readState() {
    try {
        const raw = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8') || '{}');
        return { ...structuredClone(DEFAULTS), ...raw, hours: { ...DEFAULTS.hours, ...(raw.hours || {}) } };
    } catch (_) { return structuredClone(DEFAULTS); }
}
function writeState(state) {
    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    fs.writeFileSync(DATA_PATH, JSON.stringify(state, null, 2), 'utf8');
    return state;
}
const bizName = (s) => s.name || settings?.botOwner || 'the business';
const ownerJid = () => {
    const n = String(settings?.ownerNumber || '').replace(/\D/g, '');
    return n ? `${n}@s.whatsapp.net` : null;
};

function isOpenNow(s, now = new Date()) {
    if (!s.hours.days.includes(now.getDay())) return false;
    const cur = now.getHours() * 60 + now.getMinutes();
    const [oh, om] = s.hours.open.split(':').map(Number);
    const [ch, cm] = s.hours.close.split(':').map(Number);
    const open = oh * 60 + om, close = ch * 60 + cm;
    return close > open ? (cur >= open && cur < close) : (cur >= open || cur < close);
}
const assistantActive = (s, now) => s.enabled && s.replyMode !== 'off' &&
    (s.replyMode === 'always' || s.away || !isOpenNow(s, now));

function menuText(s) {
    return [
        `👋 Hello, I'm the assistant for *${bizName(s)}*.`,
        s.away || !isOpenNow(s) ? (s.awayMessage || 'We are away right now, but I can help you here.') : (s.greeting || 'How can I help you today?'),
        s.about ? `\n${s.about}` : '',
        `\n🕐 Hours: ${s.hours.open}–${s.hours.close}`,
        s.location ? `📍 ${s.location}` : '',
        s.contact ? `📞 ${s.contact}` : '',
        `\nTap *Choose an option* below 👇`
    ].filter(Boolean).join('\n');
}
function catalogueText(s) {
    if (!s.catalogue.length) return `🛍️ *${bizName(s)} catalogue*\nNothing listed yet. Ask us what you need!`;
    return `🛍️ *${bizName(s)} catalogue*\n\n` + s.catalogue.map((i, n) =>
        `${n + 1}. *${i.name}*${i.price ? ` — ${i.price}` : ''}${i.desc ? `\n${i.desc}` : ''}`).join('\n\n') +
        `\n\nTap an item below to order it 👇`;
}
function faqText(s) {
    if (!s.faq.length) return '❓ No FAQs set yet. Ask your question and we will reply.';
    return '❓ *Frequently asked questions*\n\n' + s.faq.map((f, n) => `${n + 1}. *${f.q}*\n${f.a}`).join('\n\n');
}
function matchFaq(s, text) {
    const t = text.toLowerCase();
    return s.faq.find(f => {
        const words = f.q.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter(w => w.length > 3);
        return words.length && words.filter(w => t.includes(w)).length >= Math.ceil(words.length / 2);
    });
}

/* Tappable assistant menu (owner instruction 2026-12-27): customers
 * SELECT from a WhatsApp list, they do not reply with commands.
 * 4 options -> single-select list via sendOptionMenu; ids come back as
 * the message text on tap. If interactive messages fail/unsupported,
 * sendOptionMenu falls back to a numbered plain-text menu. */
const BUSINESS_OPTIONS = [
    { id: 'biz:catalogue', title: '🛍️ Catalogue', description: 'See products/services' },
    { id: 'biz:order', title: '🛒 Place an order', description: 'Order an item' },
    { id: 'biz:book', title: '📅 Book appointment', description: 'Book a date & time' },
    { id: 'biz:faq', title: '❓ FAQ', description: 'Common questions' }
];

async function sendBusinessMenu(sock, chatId, message, s, introText = null, deps = {}) {
    menuSentAt.set(chatId, Date.now());
    return sendOptionMenu(sock, chatId, {
        text: introText || menuText(s),
        options: BUSINESS_OPTIONS,
        quoted: message || null,
        buttonText: 'Choose an option',
        rawBody: true, hideOptionsList: true, plainText: true
    }, deps);
}

async function sendCatalogueSelector(sock, chatId, message, s, deps = {}) {
    if (!s.catalogue.length) {
        await sock.sendMessage(chatId, plain(catalogueText(s)), { quoted: message });
        return sendBusinessMenu(sock, chatId, message, s, 'Anything else I can help with? Tap an option 👇', deps);
    }
    return sendOptionMenu(sock, chatId, {
        text: catalogueText(s),
        options: s.catalogue.slice(0, 30).map((i, n) => ({
            id: `biz:item:${n}`, title: `🛒 ${i.name}`,
            description: [i.price, i.desc].filter(Boolean).join(' — ') || 'Tap to order'
        })),
        quoted: message || null, buttonText: 'Order an item',
        rawBody: true, hideOptionsList: true, plainText: true
    }, deps);
}

async function sendFaqSelector(sock, chatId, message, s, deps = {}) {
    if (!s.faq.length) {
        await sock.sendMessage(chatId, plain(faqText(s)), { quoted: message });
        return sendBusinessMenu(sock, chatId, message, s, 'Anything else I can help with? Tap an option 👇', deps);
    }
    return sendOptionMenu(sock, chatId, {
        text: '❓ *Frequently asked questions*\nTap a question below 👇',
        options: s.faq.slice(0, 30).map((f, n) => ({
            id: `biz:faqitem:${n}`, title: f.q, description: 'Tap for the answer'
        })),
        quoted: message || null, buttonText: 'Choose a question',
        rawBody: true, hideOptionsList: true, plainText: true
    }, deps);
}

async function placeOrder(sock, chatId, message, s, senderId, item, now) {
    const order = { id: Date.now(), from: senderId || chatId, item: String(item).trim(), status: 'new', at: now.toISOString() };
    s.orders.push(order); writeState(s);
    await notifyOwner(sock, `🛒 *New order* — ${bizName(s)}\nFrom: ${String(order.from).split('@')[0]}\nItem: ${order.item}`);
    await sock.sendMessage(chatId, plain(`✅ Order received: *${order.item}*\nWe will confirm shortly. Thank you!${s.payment ? `\n\n💳 Payment: ${s.payment}` : ''}`), { quoted: message });
    return true;
}

async function placeBooking(sock, chatId, message, s, senderId, detail, now) {
    const appt = { id: Date.now(), from: senderId || chatId, detail: String(detail).trim(), status: 'new', at: now.toISOString() };
    s.appointments.push(appt); writeState(s);
    await notifyOwner(sock, `📅 *New appointment request* — ${bizName(s)}\nFrom: ${String(appt.from).split('@')[0]}\n${appt.detail}`);
    await sock.sendMessage(chatId, plain(`📅 Appointment request received: *${appt.detail}*\nWe will confirm your slot shortly.`), { quoted: message });
    return true;
}


/* ---- Business import: draft -> owner selector approve/edit -> save ---- */
function draftText(d, source) {
    return [
        '📥 *Business import draft* — nothing saved yet',
        source ? `Source: ${source}` : '',
        `\n🏷️ Name: ${d.name || '(not found — edit me)'}`,
        d.about ? `ℹ️ About: ${d.about}` : 'ℹ️ About: (not found)',
        d.location ? `📍 Location: ${d.location}` : '📍 Location: (not found)',
        d.contact ? `📞 Contact: ${d.contact}` : '📞 Contact: (not found)',
        `\n🛍️ Catalogue (${d.catalogue.length}):` +
            (d.catalogue.length ? '\n' + d.catalogue.slice(0, 10).map((i, n) => `${n + 1}. ${i.name}${i.price ? ` — ${i.price}` : ''}`).join('\n') : ' none found'),
        `\n❓ FAQ (${d.faq.length}):` +
            (d.faq.length ? '\n' + d.faq.map((f, n) => `${n + 1}. ${f.q}`).join('\n') : ' none'),
        '\nTap an option below 👇'
    ].filter(Boolean).join('\n');
}

async function sendImportSelector(sock, chatId, message, s, deps = {}) {
    const d = s.pendingImport?.draft;
    if (!d) return sock.sendMessage(chatId, plain('📥 No import draft waiting. Use .business import <website or Facebook Page link>'), { quoted: message });
    return sendOptionMenu(sock, chatId, {
        text: draftText(d, s.pendingImport.source),
        options: [
            { id: 'bizimport:approve', title: '✅ Approve & save', description: 'Use this profile/catalogue/FAQ' },
            { id: 'bizimport:edit', title: '✏️ Edit draft', description: 'Change a field first' },
            { id: 'bizimport:cancel', title: '🗑️ Cancel import', description: 'Discard the draft' }
        ],
        quoted: message || null, buttonText: 'Choose an option',
        rawBody: true, hideOptionsList: true, plainText: true
    }, deps);
}

async function sendImportEditSelector(sock, chatId, message, deps = {}) {
    return sendOptionMenu(sock, chatId, {
        text: '✏️ *Edit import draft*\nTap the field to change, then type the new value.',
        options: [
            { id: 'bizimport:edit:name', title: '🏷️ Name', description: 'Business name' },
            { id: 'bizimport:edit:about', title: 'ℹ️ About', description: 'Short description' },
            { id: 'bizimport:edit:location', title: '📍 Location', description: 'Where you are' },
            { id: 'bizimport:edit:contact', title: '📞 Contact', description: 'Phone / email' },
            { id: 'bizimport:edit:catalogue', title: '🛍️ Catalogue item', description: 'Add: name | price | desc' },
            { id: 'bizimport:edit:faq', title: '❓ FAQ', description: 'Add: question | answer' },
            { id: 'bizimport:back', title: '↩️ Back to draft', description: 'Approve / cancel' }
        ],
        quoted: message || null, buttonText: 'Choose a field',
        rawBody: true, hideOptionsList: true, plainText: true
    }, deps);
}

/* Owner taps on the import selector. Returns true if handled. */
async function handleBusinessImportSelection(sock, chatId, message, text, senderId, isOwner = false, deps = {}) {
    const low = String(text || '').trim().toLowerCase();
    const s = readState();
    const send = (body) => sock.sendMessage(chatId, plain(body), { quoted: message });

    // Typed answer to an edit prompt (owner, plain message).
    if (s.pendingImport?.editField && isOwner && !low.startsWith('bizimport:') && !low.startsWith('.')) {
        const field = s.pendingImport.editField;
        const d = s.pendingImport.draft;
        const value = String(text).trim();
        if (field === 'catalogue') {
            const [name, price = '', desc = ''] = value.split('|').map(x => (x || '').trim());
            if (name) d.catalogue.push({ name, price, desc });
        } else if (field === 'faq') {
            const [q, a] = value.split('|').map(x => (x || '').trim());
            if (q && a) d.faq.push({ q, a });
        } else {
            d[field] = value;
        }
        s.pendingImport.editField = null;
        writeState(s);
        await send(`✅ Draft ${field} updated.`);
        await sendImportSelector(sock, chatId, message, s, deps);
        return true;
    }

    if (!low.startsWith('bizimport:')) return false;
    if (!isOwner) { await send('💼 Business import is owner-only.'); return true; }
    if (!s.pendingImport) { await send('📥 No import draft waiting. Use .business import <link>'); return true; }

    if (low === 'bizimport:approve') {
        const d = s.pendingImport.draft;
        if (!d.name) { await send('⚠️ The draft has no business name yet. Tap Edit draft and set the name first.'); await sendImportSelector(sock, chatId, message, s, deps); return true; }
        s.name = d.name; s.about = d.about || s.about;
        s.location = d.location || s.location; s.contact = d.contact || s.contact;
        if (d.catalogue.length) s.catalogue = d.catalogue;
        if (d.faq.length) s.faq = d.faq;
        s.pendingImport = null;
        writeState(s);
        await send(`✅ *${s.name}* saved — profile, ${s.catalogue.length} catalogue item(s) and ${s.faq.length} FAQ(s) are live for the assistant.\nTurn it on with .business on if it is not already.`);
        return true;
    }
    if (low === 'bizimport:cancel') {
        s.pendingImport = null; writeState(s);
        await send('🗑️ Import draft discarded. Nothing was changed.');
        return true;
    }
    if (low === 'bizimport:edit') { await sendImportEditSelector(sock, chatId, message, deps); return true; }
    if (low === 'bizimport:back') { await sendImportSelector(sock, chatId, message, s, deps); return true; }
    const editM = low.match(/^bizimport:edit:(name|about|location|contact|catalogue|faq)$/);
    if (editM) {
        s.pendingImport.editField = editM[1]; writeState(s);
        const prompts = {
            name: '🏷️ Type the business name and send it.',
            about: 'ℹ️ Type the about/description and send it.',
            location: '📍 Type the location and send it.',
            contact: '📞 Type the contact (phone/email) and send it.',
            catalogue: '🛍️ Type the item as: name | price | description',
            faq: '❓ Type the FAQ as: question | answer'
        };
        await send(prompts[editM[1]]);
        return true;
    }
    return false;
}


async function notifyOwner(sock, text) {
    const jid = ownerJid();
    if (jid && sock?.sendMessage) { try { await sock.sendMessage(jid, plain(text)); } catch (_) {} }
}

async function aiReply(s, text) {
    try {
        const prompt = `You are the polite WhatsApp assistant for ${bizName(s)}. ${s.about || ''} Hours ${s.hours.open}-${s.hours.close}. ${s.location ? 'Location: ' + s.location + '.' : ''} Catalogue: ${s.catalogue.map(i => `${i.name} ${i.price || ''}`).join(', ') || 'none'}. Answer briefly and helpfully. Customer: ${text}`;
        const res = await fetch(`${AI_ENDPOINT}?text=${encodeURIComponent(prompt)}`, { signal: AbortSignal.timeout(12000) });
        const data = await res.json().catch(() => null);
        const out = data?.result || data?.response || data?.message;
        return typeof out === 'string' && out.trim() ? out.trim().slice(0, 900) : null;
    } catch (_) { return null; }
}

/* Public DM handler. Returns true if it replied. */
async function handleBusinessMessage(sock, chatId, message, text, senderId, now = new Date(), opts = {}) {
    const s = readState();
    if (!(opts.force ? s.enabled : assistantActive(s, now)) || !text || text.startsWith('.')) return false;
    if (chatId.endsWith('@g.us') || message?.key?.fromMe) return false;
    const t = text.trim(), low = t.toLowerCase();
    const send = async (body) => { await sock.sendMessage(chatId, plain(body), { quoted: message }); return true; };

    // Tappable selector choices come back as biz:* ids.
    if (low === 'biz:catalogue') { await sendCatalogueSelector(sock, chatId, message, s, opts.deps); return true; }
    if (low === 'biz:faq') { await sendFaqSelector(sock, chatId, message, s, opts.deps); return true; }
    if (low === 'biz:order') {
        pendingPrompt.set(chatId, { action: 'order', at: Date.now() });
        return send('🛒 *Place an order*\nWhat would you like to order? Type the item name and send it here.');
    }
    if (low === 'biz:book') {
        pendingPrompt.set(chatId, { action: 'book', at: Date.now() });
        return send('📅 *Book an appointment*\nSend the date, time and service — for example: *Tomorrow 10:00 haircut*');
    }
    const itemM = low.match(/^biz:item:(\d+)$/);
    if (itemM) {
        const item = s.catalogue[Number(itemM[1])];
        if (!item) { await sendBusinessMenu(sock, chatId, message, s, 'That item is no longer listed. Tap an option 👇', opts.deps); return true; }
        return placeOrder(sock, chatId, message, s, senderId, item.price ? `${item.name} (${item.price})` : item.name, now);
    }
    const faqItemM = low.match(/^biz:faqitem:(\d+)$/);
    if (faqItemM) {
        const f = s.faq[Number(faqItemM[1])];
        if (!f) { await sendFaqSelector(sock, chatId, message, s, opts.deps); return true; }
        await send(`❓ *${f.q}*\n${f.a}`);
        await sendBusinessMenu(sock, chatId, message, s, 'Anything else I can help with? Tap an option 👇', opts.deps);
        return true;
    }

    // Answer to the order/book prompt: next plain message is the detail.
    const pending = pendingPrompt.get(chatId);
    if (pending && Date.now() - pending.at < 15 * 60 * 1000) {
        pendingPrompt.delete(chatId);
        return pending.action === 'order'
            ? placeOrder(sock, chatId, message, s, senderId, t, now)
            : placeBooking(sock, chatId, message, s, senderId, t, now);
    }
    if (pending) pendingPrompt.delete(chatId);

    // Numbered reply only as text-fallback right after a menu was sent.
    if (/^[1-4]$/.test(low) && Date.now() - (menuSentAt.get(chatId) || 0) < 15 * 60 * 1000) {
        return handleBusinessMessage(sock, chatId, message, BUSINESS_OPTIONS[Number(low) - 1].id, senderId, now, opts);
    }

    // Typed words still work (fallback / habit), but the menu is the selector.
    if (/^(catalogue|catalog|products|services|price list)$/.test(low)) { await sendCatalogueSelector(sock, chatId, message, s, opts.deps); return true; }
    if (/^(faq|faqs|questions)$/.test(low)) { await sendFaqSelector(sock, chatId, message, s, opts.deps); return true; }
    const orderM = low.match(/^order\s+(.+)/) || low.match(/^i (?:want|need) to (?:buy|order)\s+(.+)/);
    if (orderM) return placeOrder(sock, chatId, message, s, senderId, orderM[1], now);
    const bookM = low.match(/^(?:book|appointment)\s+(.+)/);
    if (bookM) return placeBooking(sock, chatId, message, s, senderId, bookM[1], now);
    const faq = matchFaq(s, t);
    if (faq) return send(`❓ *${faq.q}*\n${faq.a}`);

    if (/\b(price|how much|buy|interested|available|in stock)\b/.test(low)) {
        s.leads.push({ from: senderId || chatId, text: t.slice(0, 200), at: now.toISOString() }); writeState(s);
        await notifyOwner(sock, `🎯 *New lead* — ${bizName(s)}\nFrom: ${String(senderId || chatId).split('@')[0]}\n"${t.slice(0, 200)}"`);
    }
    const last = replyCooldown.get(chatId) || 0;
    if (Date.now() - last < 60000) return false;
    replyCooldown.set(chatId, Date.now());
    if (s.ai) { const ai = await aiReply(s, t); if (ai) return send(ai); }
    await sendBusinessMenu(sock, chatId, message, s, null, opts.deps);
    return true;
}

/* Incoming calls: reject + instant assistant message. Returns true if handled. */
async function handleBusinessCall(sock, calls) {
    const s = readState();
    if (!s.enabled || !s.calls || !Array.isArray(calls)) return false;
    let handled = false;
    for (const call of calls) {
        if (!call || (call.status && call.status !== 'offer')) continue;
        const caller = call.from || call.peerJid || call.chatId;
        if (!caller) continue;
        handled = true;
        try { if (call.id && sock.rejectCall) await sock.rejectCall(call.id, caller); } catch (_) {}
        try {
            await sock.sendMessage(caller, plain(
                `📞 Hello, this is the assistant for *${bizName(s)}*. Sorry, we can't take your call right now.\n\n` +
                `🎙️ Please leave a *voice note* here (like voicemail) or type your message, and we will get back to you.\n\n` +
                `Or tap an option below and I'll help you right away 👇`));
            await sendBusinessMenu(sock, caller, null, s,
                `👋 I'm the assistant for *${bizName(s)}*. Tap *Choose an option* below 👇`);
        } catch (_) {}
        await notifyOwner(sock, `📞 *Missed call handled* — ${bizName(s)}\nCaller: ${String(caller).split('@')[0]} (assistant messaged them)`);
    }
    return handled;
}

const HELP = (p) => `💼 *Business Mode*\n\n` +
    `${p}business on/off — toggle\n${p}business away on/off — assistant replies while away\n` +
    `${p}business status | settings\n${p}business set name/about/location/contact/greeting/awaymsg <text>\n` +
    `${p}business hours 08:00-17:00\n${p}business reply always/away/off\n` +
    `${p}business ai on/off — AI assistant replies\n${p}business calls on/off — auto-reject calls + assistant message\n` +
    `${p}business faq add <question> | <answer>\n${p}business faq list / del <n>\n` +
    `${p}business catalogue add <name> | <price> | <desc>\n${p}business catalogue list / del <n>\n` +
    `${p}business orders | appointments | leads\n${p}business order done <n> | invoice <n>\n` +
    `${p}business import <website/Facebook link> — draft profile/catalogue/FAQ, approve before save\n` +
    `${p}business draft | profile | link — import draft, customer preview, wa.me order link\n` +
    `${p}business set payment <details> — shown on order confirmations/invoices\n\n` +
    `Customers tap the assistant menu: Catalogue / Place an order / Book appointment / FAQ (typed catalogue/order/book/faq still work as fallback)\n` +
    `📞 Note: WhatsApp bots cannot answer voice-call audio — calls are rejected and the caller instantly gets the assistant message.`;

async function businessCommand(sock, chatId, message, argsText, isOwner, prefix = '.', deps = {}) {
    const send = (text) => sock.sendMessage(chatId, plain(text), { quoted: message });
    const s = readState();
    const args = String(argsText || '').trim();
    const [sub = '', ...rest] = args.split(/\s+/);
    const restText = rest.join(' ').trim();
    const low = sub.toLowerCase();

    if (!isOwner) return send('💼 Business settings are owner-only. Customers tap the assistant menu options.');
    const save = (msg) => { writeState(s); return send(msg); };

    if (!low || low === 'help') return send(HELP(prefix));
    if (low === 'on') { s.enabled = true; return save(`💼 Business mode *ON* for ${bizName(s)}. Assistant replies: ${s.replyMode}. Calls: ${s.calls ? 'auto-reject + message' : 'off'}.`); }
    if (low === 'off') { s.enabled = false; return save('💼 Business mode *OFF*.'); }
    if (low === 'away') { s.away = restText.toLowerCase() !== 'off'; return save(`💼 Away mode *${s.away ? 'ON — assistant is replying for you' : 'OFF'}*.`); }
    if (low === 'status' || low === 'settings') return send(
        `💼 *Business status*\nMode: ${s.enabled ? 'ON' : 'OFF'} | Away: ${s.away ? 'ON' : 'OFF'} | Open now: ${isOpenNow(s) ? 'yes' : 'no'}\n` +
        `Name: ${bizName(s)}\nHours: ${s.hours.open}–${s.hours.close}\nReply mode: ${s.replyMode} | AI: ${s.ai ? 'on' : 'off'} | Calls: ${s.calls ? 'on' : 'off'}\n` +
        `Catalogue: ${s.catalogue.length} | FAQ: ${s.faq.length} | Orders: ${s.orders.filter(o => o.status === 'new').length} new | Appointments: ${s.appointments.filter(a => a.status === 'new').length} new | Leads: ${s.leads.length}`);
    if (low === 'set') {
        const [field = '', ...val] = rest; const value = val.join(' ').trim();
        const map = { name: 'name', about: 'about', location: 'location', contact: 'contact', greeting: 'greeting', awaymsg: 'awayMessage', payment: 'payment' };
        if (!map[field.toLowerCase()] || !value) return send(`Usage: ${prefix}business set name/about/location/contact/greeting/awaymsg/payment <text>`);
        s[map[field.toLowerCase()]] = value; return save(`✅ Business ${field} set.`);
    }
    if (low === 'hours') {
        const m = restText.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
        if (!m) return send(`Usage: ${prefix}business hours 08:00-17:00`);
        s.hours.open = m[1].padStart(5, '0'); s.hours.close = m[2].padStart(5, '0');
        return save(`🕐 Hours set ${s.hours.open}–${s.hours.close}. Outside hours the assistant replies automatically.`);
    }
    if (low === 'reply') {
        if (!['always', 'away', 'off'].includes(restText.toLowerCase())) return send(`Usage: ${prefix}business reply always/away/off`);
        s.replyMode = restText.toLowerCase(); return save(`💬 Assistant reply mode: *${s.replyMode}*.`);
    }
    if (low === 'ai') { s.ai = restText.toLowerCase() === 'on'; return save(`🤖 AI assistant replies *${s.ai ? 'ON' : 'OFF'}* (FAQ/catalogue still answer first).`); }
    if (low === 'calls') { s.calls = restText.toLowerCase() !== 'off'; return save(`📞 Call handling *${s.calls ? 'ON — calls auto-rejected, caller gets assistant message' : 'OFF'}*.`); }
    if (low === 'faq') {
        const action = (rest[0] || 'list').toLowerCase();
        if (action === 'add') {
            const [q, a] = rest.slice(1).join(' ').split('|').map(x => (x || '').trim());
            if (!q || !a) return send(`Usage: ${prefix}business faq add <question> | <answer>`);
            s.faq.push({ q, a }); return save(`✅ FAQ added (${s.faq.length}).`);
        }
        if (action === 'del') { const n = parseInt(rest[1], 10) - 1; if (!s.faq[n]) return send('❌ No such FAQ.'); s.faq.splice(n, 1); return save('🗑️ FAQ removed.'); }
        return send(faqText(s));
    }
    if (low === 'catalogue' || low === 'catalog') {
        const action = (rest[0] || 'list').toLowerCase();
        if (action === 'add') {
            const [name, price = '', desc = ''] = rest.slice(1).join(' ').split('|').map(x => (x || '').trim());
            if (!name) return send(`Usage: ${prefix}business catalogue add <name> | <price> | <desc>`);
            s.catalogue.push({ name, price, desc }); return save(`✅ Added *${name}* to catalogue (${s.catalogue.length}).`);
        }
        if (action === 'del') { const n = parseInt(rest[1], 10) - 1; if (!s.catalogue[n]) return send('❌ No such item.'); s.catalogue.splice(n, 1); return save('🗑️ Catalogue item removed.'); }
        return send(catalogueText(s));
    }
    if (low === 'orders') return send(s.orders.length ? '🛒 *Orders*\n\n' + s.orders.slice(-15).map((o, i) => `${i + 1}. [${o.status}] ${o.item} — ${String(o.from).split('@')[0]}`).join('\n') : '🛒 No orders yet.');
    if (low === 'order' && (rest[0] || '').toLowerCase() === 'done') {
        const list = s.orders.slice(-15); const o = list[parseInt(rest[1], 10) - 1];
        if (!o) return send('❌ No such order.'); o.status = 'done'; return save(`✅ Order done: ${o.item}`);
    }
    if (low === 'appointments') return send(s.appointments.length ? '📅 *Appointments*\n\n' + s.appointments.slice(-15).map((a, i) => `${i + 1}. [${a.status}] ${a.detail} — ${String(a.from).split('@')[0]}`).join('\n') : '📅 No appointments yet.');
    if (low === 'leads') return send(s.leads.length ? '🎯 *Leads*\n\n' + s.leads.slice(-15).map(l => `• ${String(l.from).split('@')[0]}: "${l.text}"`).join('\n') : '🎯 No leads yet.');

    if (low === 'import') {
        const url = restText.match(/https?:\/\/\S+/)?.[0] || (restText ? `https://${restText}` : '');
        if (!url) return send(`📥 Usage: ${prefix}business import <website or Facebook Page link>\nExample: ${prefix}business import https://facebook.com/YourPage`);
        await send('📥 Fetching public info from that link…');
        try {
            const { draft, source, isFacebook, loginWall } = await importBusinessFromUrl(url, deps.importOpts || {});
            s.pendingImport = { draft, source, at: new Date().toISOString(), editField: null };
            writeState(s);
            if (loginWall) await send('⚠️ Facebook showed a login wall, so only public tags (if any) were found. Edit the draft to fill the gaps, or import your website instead.');
            else if (isFacebook) await send('ℹ️ Imported from the public Facebook Page info available without login.');
            await sendImportSelector(sock, chatId, message, s, deps);
            return true;
        } catch (err) {
            return send(`❌ Import failed: ${err.message || err}\nCheck the link is public, or set fields manually with ${prefix}business set …`);
        }
    }
    if (low === 'draft') { await sendImportSelector(sock, chatId, message, s, deps); return true; }
    if (low === 'invoice') {
        const list = s.orders.slice(-15); const o = list[parseInt(restText, 10) - 1];
        if (!o) return send(`Usage: ${prefix}business invoice <order number from ${prefix}business orders>`);
        const item = s.catalogue.find(i => o.item.toLowerCase().includes(i.name.toLowerCase()));
        return send([
            `🧾 *INVOICE — ${bizName(s)}*`,
            s.location ? `📍 ${s.location}` : '', s.contact ? `📞 ${s.contact}` : '',
            `\nCustomer: ${String(o.from).split('@')[0]}`,
            `Item: ${o.item}`,
            item?.price ? `Amount: *${item.price}*` : 'Amount: to be confirmed',
            `Status: ${o.status}`,
            s.payment ? `\n💳 Payment: ${s.payment}` : '',
            '\nThank you for your business!'
        ].filter(Boolean).join('\n'));
    }
    if (low === 'link') {
        const num = String(settings?.ownerNumber || '').replace(/\D/g, '');
        if (!num) return send('❌ Owner number is not set in settings.');
        return send(`🔗 *${bizName(s)} order link*\nhttps://wa.me/${num}?text=${encodeURIComponent(`Hello ${bizName(s)}, I would like to order`)} \nShare it on your Page/status — customers tap and chat with the assistant.`);
    }
    if (low === 'profile') {
        await send(menuText(s));
        await sendBusinessMenu(sock, chatId, message, s, '👆 That is what customers see. Tap to preview an option:', deps);
        return true;
    }
    return send(HELP(prefix));
}

module.exports = { plain, businessCommand, handleBusinessMessage, handleBusinessCall, readState, writeState, isOpenNow, assistantActive, catalogueText, faqText, menuText, sendBusinessMenu, BUSINESS_OPTIONS, handleBusinessImportSelection, sendImportSelector, draftText };
