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
const greetedChats = new Map(); // chatId -> last full greeting (avoid repeating intro)
const conversationHistory = new Map(); // chatId -> recent customer/assistant turns
const handledCalls = new Map(); // call id/caller -> timestamp (dedupe duplicate call events)
// Tappable selector state: after tapping Place an order / Book, the
// customer's next plain message is the item / appointment detail.
// menuSentAt lets a typed number work only right after a text-fallback menu.
const pendingPrompt = new Map(); // chatId -> { action: 'order'|'book', at }
const menuSentAt = new Map(); // chatId -> timestamp
const lastMenuOptions = new Map(); // chatId -> option ids (numbered fallback)
const { sendOptionMenu } = require('../lib/downloadOptions');
const { importBusinessFromUrl } = require('../lib/businessImport');
const { resolveMention } = require('../lib/mentionTarget');
const { parseBooking, fmtWhen, money, parseInvoice, buildInvoicePdf } = require('../lib/businessTools');
// Business messages are normal plain text: no Unicode box/frame and no
// channel/newsletter context (owner instruction 2026-12-27). The
// plainText flag is internal — send wrappers strip it before sending.
const plain = (text, mentions) => ({ text, plainText: true, ...(mentions?.length ? { mentions } : {}) });
/* Instant typing presence so customers see activity immediately,
 * fire-and-forget — never blocks the reply. */
const typing = (sock, chatId) => { try { sock?.sendPresenceUpdate?.('composing', chatId)?.catch?.(() => {}); } catch (_) {} };
const aiAnswerCache = new Map(); // normalised question -> { at, text } (5 min)

const DEFAULTS = {
    enabled: false, away: false, replyMode: 'always', // always | away | off (always is the default when business mode is on)
    ai: true, calls: true,
    name: '', about: '', location: '', contact: '', payment: '', website: '', channel: '', socials: [],
    mobileMoney: { airtel: { name: '', number: '' }, mtn: { name: '', number: '' }, zamtel: { name: '', number: '' } },
    pendingImport: null, // draft awaiting owner approve/edit — never live until approved
    pendingSetup: null, // setup wizard progress { step }
    greeting: '', awayMessage: '', callMessage: '',
    hours: { open: '08:00', close: '17:00', days: [1, 2, 3, 4, 5, 6] }, // 0=Sun
    faq: [], catalogue: [], orders: [], appointments: [], leads: [], invoices: []
};

let stateCache = null, stateCacheMtime = 0;
function readState() {
    try {
        const mtime = fs.statSync(DATA_PATH).mtimeMs;
        if (stateCache && mtime === stateCacheMtime) return stateCache;
        const raw = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8') || '{}');
        const merged = { ...structuredClone(DEFAULTS), ...raw, hours: { ...DEFAULTS.hours, ...(raw.hours || {}) } };
        if (!Array.isArray(merged.socials)) merged.socials = [];
        merged.mobileMoney = { ...structuredClone(DEFAULTS.mobileMoney), ...(raw.mobileMoney || {}) };
        for (const k of Object.keys(DEFAULTS.mobileMoney)) merged.mobileMoney[k] = { ...DEFAULTS.mobileMoney[k], ...(raw.mobileMoney?.[k] || {}) };
        stateCache = merged; stateCacheMtime = mtime;
        return merged;
    } catch (_) { return stateCache || structuredClone(DEFAULTS); }
}
function writeState(state) {
    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    fs.writeFileSync(DATA_PATH, JSON.stringify(state, null, 2), 'utf8');
    stateCache = state;
    try { stateCacheMtime = fs.statSync(DATA_PATH).mtimeMs; } catch (_) {}
    return state;
}
const bizName = (s) => s.name || settings?.botOwner || 'the business';
const ownerJid = () => {
    const n = String(settings?.ownerNumber || '').replace(/\D/g, '');
    return n ? `${n}@s.whatsapp.net` : null;
};

/* Mobile-money checkout: each shop owner saves their OWN account
 * name + number per network. Nothing is hardcoded or shared. */
const PAYMENT_NETWORKS = {
    airtel: { label: 'Airtel Money', emoji: '🔴' },
    mtn: { label: 'MTN MoMo', emoji: '🟡' },
    zamtel: { label: 'Zamtel Money', emoji: '🟢' }
};
const paymentAccount = (s, network) => {
    const a = s.mobileMoney?.[network] || {};
    return a.name && a.number ? a : null;
};
const configuredNetworks = (s) => Object.keys(PAYMENT_NETWORKS).filter(n => paymentAccount(s, n));
function paymentInstructions(s, network, order) {
    const a = paymentAccount(s, network); if (!a) return '';
    const meta = PAYMENT_NETWORKS[network];
    return `${meta.emoji} *Pay with ${meta.label}*
Send payment to:
Name: *${a.name}*
Number: *${a.number}*${order ? `
Order: *${order.item}*` : ''}

After sending, tap *I've paid* below or reply with your transaction reference. We will confirm payment before your order is ready for dispatch.`;
}
function paymentOptionsText(s) {
    const nets = configuredNetworks(s);
    if (!nets.length) return s.payment ? `💳 Payment details: ${s.payment}` : '';
    return '💳 *Mobile money payment*\n' + nets.map(n => `${PAYMENT_NETWORKS[n].emoji} ${PAYMENT_NETWORKS[n].label}: ${s.mobileMoney[n].name} — ${s.mobileMoney[n].number}`).join('\n');
}

/* Customer identity for owner notifications (owner instruction
 * 2026-12-27): always mention the user / show their phone number,
 * never a raw @lid privacy UID. Candidates include the message-key
 * alt/PN fields WhatsApp sends alongside an @lid; resolveMention
 * then falls back to the Baileys LID->phone mapping. Only if WhatsApp
 * gives neither number nor name do we show a generic label — the raw
 * LID digits are never printed. */
async function customerIdentity(sock, { senderId = '', chatId = '', message = null, call = null } = {}) {
    const k = message?.key || {};
    const candidates = [
        senderId, k.participantPn, k.senderPn, k.participantAlt, k.remoteJidAlt,
        k.participant, message?.participant,
        call?.fromPn, call?.peerPn, call?.fromAlt, call?.peerAlt, call?.from, call?.peerJid, call?.chatId,
        chatId
    ].map(v => String(v || '').trim()).filter(Boolean);
    const name = String(message?.pushName || call?.pushName || '').trim();
    // Prefer an explicit phone JID candidate; else resolve the @lid.
    const phoneCand = candidates.find(c => c.endsWith('@s.whatsapp.net'));
    const source = phoneCand || candidates.find(c => c.endsWith('@lid')) || candidates[0] || '';
    const resolved = source ? await resolveMention(sock, name ? { id: source, pushName: name } : source) : null;
    if (resolved && !resolved.isLid) {
        const digits = resolved.jid.split('@')[0];
        return { from: resolved.jid, label: `@${digits}`, phone: `+${digits}`, mentions: [resolved.jid], name: resolved.name || name };
    }
    const displayName = resolved?.name || name;
    return {
        from: source || chatId,
        label: displayName || 'a customer (number hidden by WhatsApp privacy)',
        phone: '', mentions: resolved?.jid ? [resolved.jid] : [], name: displayName
    };
}
/* Display label for a stored from-field (orders/appointments/leads/
 * invoice), resolving old @lid entries through the mapping too. */
async function storedIdentity(sock, from) {
    return customerIdentity(sock, { senderId: from });
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/* Business clock in the owner's timezone (settings.timezone,
 * Africa/Lusaka) regardless of the server's timezone, so hours and
 * "when will he be available" answers use the right local time. */
function zonedNow(now = new Date()) {
    try {
        const parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: settings?.timezone || 'Africa/Lusaka',
            weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        }).formatToParts(now);
        const get = (type) => parts.find(p => p.type === type)?.value || '';
        const day = Math.max(0, DAY_SHORT.indexOf(get('weekday')));
        const hour = Number(get('hour')) % 24, minute = Number(get('minute')) || 0;
        return { day, minutes: hour * 60 + minute, time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, dayName: DAY_NAMES[day] };
    } catch (_) {
        return { day: now.getDay(), minutes: now.getHours() * 60 + now.getMinutes(), time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, dayName: DAY_NAMES[now.getDay()] };
    }
}
const toMinutes = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
function isOpenNow(s, now = new Date()) {
    const z = zonedNow(now);
    if (!s.hours.days.includes(z.day)) return false;
    const open = toMinutes(s.hours.open), close = toMinutes(s.hours.close);
    return close > open ? (z.minutes >= open && z.minutes < close) : (z.minutes >= open || z.minutes < close);
}
const assistantActive = (s, now) => s.enabled && s.replyMode !== 'off' &&
    (s.replyMode === 'always' || s.away || !isOpenNow(s, now));
function hoursDaysText(s) {
    const days = [...(s.hours.days || [])].sort((a, b) => a - b);
    if (!days.length) return '';
    // Compact consecutive runs, e.g. Mon–Sat.
    const runs = [];
    let start = days[0], prev = days[0];
    for (const d of days.slice(1)) {
        if (d === prev + 1) { prev = d; continue; }
        runs.push(start === prev ? DAY_SHORT[start] : `${DAY_SHORT[start]}–${DAY_SHORT[prev]}`);
        start = prev = d;
    }
    runs.push(start === prev ? DAY_SHORT[start] : `${DAY_SHORT[start]}–${DAY_SHORT[prev]}`);
    return runs.join(', ');
}
function nextOpening(s, now = new Date()) {
    const z = zonedNow(now), open = toMinutes(s.hours.open);
    for (let offset = 0; offset <= 7; offset++) {
        const day = (z.day + offset) % 7;
        if (!s.hours.days.includes(day)) continue;
        if (offset === 0 && z.minutes >= open) continue;
        const when = offset === 0 ? 'today' : offset === 1 ? 'tomorrow' : DAY_NAMES[day];
        return { offset, day, when, time: s.hours.open };
    }
    return null;
}
/* Factual availability answer from hours + away status + current
 * local time. Never invents an exact return time when away mode is
 * on — it says so honestly and offers help / message-taking. */
function availabilityText(s, now = new Date()) {
    const z = zonedNow(now);
    const hours = `${s.hours.open}–${s.hours.close}${hoursDaysText(s) ? ` (${hoursDaysText(s)})` : ''}`;
    const name = bizName(s);
    if (isOpenNow(s, now) && !s.away) {
        return `🕐 We're open right now — it's ${z.time} and business hours today are ${hours}, so *${name}* is available until ${s.hours.close}. I can help you right away here, or take a message for them. What do you need? 😊`;
    }
    if (s.away && isOpenNow(s, now)) {
        return `🕐 *${name}* is away right now, so I can't promise an exact time they'll be back. Business hours are ${hours} and it's currently ${z.time}. I can help you right away here, or take your message and make sure they get it. What can I do for you? 😊`;
    }
    const next = nextOpening(s, now);
    const nextText = next ? ` We next open ${next.when}${next.offset > 1 ? '' : ` (${DAY_NAMES[next.day]})`} at ${next.time}.` : '';
    return `🕐 We're currently closed — it's ${z.time} on ${z.dayName} and business hours are ${hours}.${nextText} I can still help you here right away, or take your message for *${name}*. What can I do for you? 😊`;
}

function businessLinks(s) {
    const links = [];
    if (s.website) links.push({ label: '🌐 Website', url: s.website });
    if (s.channel) links.push({ label: '📣 WhatsApp Channel', url: s.channel });
    for (const item of (s.socials || [])) {
        if (item?.url) links.push({ label: item.label || '🔗 Social', url: item.url });
    }
    return links;
}
function linksText(s) {
    const links = businessLinks(s);
    return links.length ? links.map(l => `${l.label}: ${l.url}`).join('\n') : '';
}
function isUnavailable(s, now = new Date()) { return Boolean(s.away || !isOpenNow(s, now)); }
function greetingText(s, now = new Date()) {
    if (s.greeting) return s.greeting;
    if (isUnavailable(s, now)) {
        return `Hello 👋 I'm the assistant for *${bizName(s)}*. They're currently unavailable, but I can assist you while they're away and take your message for them.`;
    }
    return `Hello 👋 I'm the assistant for *${bizName(s)}*. How may I assist you today?`;
}
function menuText(s, now = new Date()) {
    return [
        greetingText(s, now),
        isUnavailable(s, now) && s.awayMessage ? `\n${s.awayMessage}` : '',
        s.about ? `\n${s.about}` : '',
        `\n🕐 Hours: ${s.hours.open}–${s.hours.close}${hoursDaysText(s) ? ` (${hoursDaysText(s)})` : ''}`,
        s.location ? `📍 ${s.location}` : '',
        s.contact ? `📞 ${s.contact}` : '',
        linksText(s) ? `\n${linksText(s)}` : '',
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

/* Deterministic answers for questions the business info already
 * covers (owner instruction 2026-12-27): "when will he be available"
 * must be answered from hours/away/current time, not with a generic
 * "I've noted that". Runs before AI so it works even if AI is down. */
function directAnswer(s, text, now = new Date()) {
    const low = String(text || '').toLowerCase().trim();
    const name = bizName(s);
    if (/^(hi|hello|hey|hie|good (morning|afternoon|evening)|morning|afternoon|evening|yo|sup)[!. ]*$/.test(low)) {
        return greetingText(s, now);
    }
    if (/^(thanks|thank you|thx|okay|ok|alright|noted|great|perfect|cool)[!. ]*$/.test(low)) {
        return `You're welcome 😊 Anything else I can help you with?`;
    }
    if (/^(bye|goodbye|see you|later)[!. ]*$/.test(low)) {
        return `Goodbye 👋 Thanks for messaging *${name}*. We're here whenever you need us 😊`;
    }
    if (/\b(when|what time)\b[^?.!]*\b(available|open|opens|opening|back|return|returns|come|online|free|around|close|closes|closing)\b/.test(low) ||
        /\b(opening hours|business hours|working hours|hours of operation)\b/.test(low) ||
        /\b(are you|is he|is she|is the shop|is the business)\b[^?.!]*\b(open|available|around|there|online)\b/.test(low) ||
        /\bwhen can i\b[^?.!]*\b(talk|speak|call|reach|chat)\b/.test(low) ||
        /^(hours|open|available)\??$/.test(low.trim())) {
        return availabilityText(s, now);
    }
    if (/\b(where|location|address|located|directions)\b/.test(low) && s.location) {
        return `📍 We're located at ${s.location}. Anything else I can help with? 😊`;
    }
    if (/\b(phone number|contact number|how can i contact|contact details|call you|reach you)\b/.test(low) && s.contact) {
        return `📞 You can reach *${name}* on ${s.contact}. You can also just message here and I'll assist you right away 😊`;
    }
    if (/\b(price|how much|cost)\b/.test(low) && s.catalogue.length) {
        const item = s.catalogue.find(i => i.name && low.includes(i.name.toLowerCase()));
        if (item) return `🛍️ *${item.name}*${item.price ? ` is ${item.price}` : ''}${item.desc ? ` — ${item.desc}` : ''}. Would you like to order it? Tap *Choose an option* or just tell me 😊`;
    }
    if (/\b(website|facebook|instagram|tiktok|channel|socials?|links?)\b/.test(low) && linksText(s)) {
        return `🌐 *${name} online*\n${linksText(s)}\n\nAnything else I can help with? 😊`;
    }
    if (/\b(payment|pay|mobile money|airtel money|mtn money|mtn momo|zamtel money|bank transfer)\b/.test(low) && (configuredNetworks(s).length || s.payment)) {
        return `${paymentOptionsText(s)}\n\nPlace an order and you can choose your network. Anything else I can help with? 😊`;
    }
    if (/\b(what do you do|services|what do you offer|what do you sell|about (the )?business|who are you)\b/.test(low) && (s.about || s.catalogue.length)) {
        const services = s.catalogue.slice(0, 6).map(i => `• ${i.name}${i.price ? ` — ${i.price}` : ''}`).join('\n');
        return [`💼 *${name}*`, s.about || '', services ? `\n${services}` : '', `\nTap *Choose an option* below to see the full catalogue, order or book 👇`].filter(Boolean).join('\n');
    }
    return null;
}
const isMessageTaking = (text) => /\b(tell (him|her|them)|leave a message|pass (this|it|that) (on|to)|let (him|her|them) know|message for (him|her|them)|please inform)\b/i.test(String(text || ''));

/* Tappable assistant menu (owner instruction 2026-12-27): customers
 * SELECT from a WhatsApp list, they do not reply with commands.
 * 4 options -> single-select list via sendOptionMenu; ids come back as
 * the message text on tap. If interactive messages fail/unsupported,
 * sendOptionMenu falls back to a numbered plain-text menu. */
const BUSINESS_OPTIONS = [
    { id: 'biz:catalogue', title: '🛍️ Catalogue', description: 'See products/services' },
    { id: 'biz:order', title: '🛒 Place an order', description: 'Order an item' },
    { id: 'biz:book', title: '📅 Book appointment', description: 'Book a date & time' },
    { id: 'biz:faq', title: '❓ FAQ', description: 'Common questions' },
    { id: 'biz:links', title: '🌐 Website & socials', description: 'Website, channel and social links' }
];

async function sendBusinessMenu(sock, chatId, message, s, introText = null, deps = {}) {
    menuSentAt.set(chatId, Date.now());
    const options = businessLinks(s).length ? BUSINESS_OPTIONS : BUSINESS_OPTIONS.filter(o => o.id !== 'biz:links');
    lastMenuOptions.set(chatId, options.map(o => o.id));
    return sendOptionMenu(sock, chatId, {
        text: introText || menuText(s),
        options,
        quoted: message || null,
        buttonText: 'Choose an option',
        rawBody: true, hideOptionsList: true, plainText: true
    }, deps);
}

async function sendCatalogueSelector(sock, chatId, message, s, deps = {}) {
    // ONE response only: catalogue content + selector attached.
    // Never send the catalogue first and an "anything else" menu second.
    if (!s.catalogue.length) {
        return sendBusinessMenu(sock, chatId, message, s,
            `${catalogueText(s)}\n\nAnything else I can help with? Tap an option 👇`, deps);
    }
    const nav = businessLinks(s).length ? BUSINESS_OPTIONS : BUSINESS_OPTIONS.filter(o => o.id !== 'biz:links');
    const options = [
        ...s.catalogue.slice(0, 30 - nav.length).map((i, n) => ({
            id: `biz:item:${n}`, title: `🛒 ${i.name}`,
            description: [i.price, i.desc].filter(Boolean).join(' — ') || 'Tap to order'
        })),
        ...nav
    ];
    menuSentAt.set(chatId, Date.now());
    lastMenuOptions.set(chatId, options.map(o => o.id));
    return sendOptionMenu(sock, chatId, {
        text: catalogueText(s),
        options,
        quoted: message || null, buttonText: 'Choose an option',
        rawBody: true, hideOptionsList: true, plainText: true
    }, deps);
}

async function sendFaqSelector(sock, chatId, message, s, deps = {}) {
    // ONE response only: FAQ content + selector attached.
    if (!s.faq.length) {
        return sendBusinessMenu(sock, chatId, message, s,
            `${faqText(s)}\n\nAnything else I can help with? Tap an option 👇`, deps);
    }
    const nav = businessLinks(s).length ? BUSINESS_OPTIONS : BUSINESS_OPTIONS.filter(o => o.id !== 'biz:links');
    const options = [
        ...s.faq.slice(0, 30 - nav.length).map((f, n) => ({
            id: `biz:faqitem:${n}`, title: f.q, description: 'Tap for the answer'
        })),
        ...nav
    ];
    menuSentAt.set(chatId, Date.now());
    lastMenuOptions.set(chatId, options.map(o => o.id));
    return sendOptionMenu(sock, chatId, {
        text: '❓ *Frequently asked questions*\nTap a question below 👇',
        options,
        quoted: message || null, buttonText: 'Choose an option',
        rawBody: true, hideOptionsList: true, plainText: true
    }, deps);
}

async function sendPaymentSelector(sock, chatId, message, s, order, deps = {}) {
    const nets = configuredNetworks(s);
    const options = [
        ...nets.map(n => ({ id: `bizpay:${n}`, title: `${PAYMENT_NETWORKS[n].emoji} ${PAYMENT_NETWORKS[n].label}`, description: `${s.mobileMoney[n].name} — ${s.mobileMoney[n].number}` })),
        { id: 'biz:catalogue', title: '🛍️ Catalogue', description: 'See products/services' },
        { id: 'biz:faq', title: '❓ FAQ', description: 'Common questions' }
    ];
    menuSentAt.set(chatId, Date.now());
    lastMenuOptions.set(chatId, options.map(o => o.id));
    return sendOptionMenu(sock, chatId, {
        text: `✅ Order received: *${order.item}*\n\n💳 *Choose how to pay*\nTap Airtel Money, MTN MoMo or Zamtel Money below and I will show you this shop's payment details. Your order stays unconfirmed until payment is confirmed.`,
        options, quoted: message || null, buttonText: 'Choose payment',
        rawBody: true, hideOptionsList: true, plainText: true
    }, deps);
}

async function placeOrder(sock, chatId, message, s, senderId, item, now, deps = {}) {
    const who = await customerIdentity(sock, { senderId, chatId, message });
    const order = { id: Date.now(), from: who.from, chatId, item: String(item).trim(), status: 'awaiting-payment', paymentStatus: 'unconfirmed', paymentNetwork: '', dispatchReady: false, at: now.toISOString() };
    s.orders.push(order); writeState(s);
    const notifyP = notifyOwner(sock, `🛒 *New order* — ${bizName(s)}\nFrom: ${who.label}${who.phone ? ` (${who.phone})` : ''}\nItem: ${order.item}\nPayment: unconfirmed — confirm with .business order confirm ${s.orders.slice(-15).length} after payment arrives.`, who.mentions);
    if (configuredNetworks(s).length) {
        await sendPaymentSelector(sock, chatId, message, s, order, deps);
    } else {
        await sendBusinessMenu(sock, chatId, message, s,
            `✅ Order received: *${order.item}*\nWe will confirm payment details shortly. Your order stays unconfirmed until payment is confirmed.${s.payment ? `\n\n💳 Payment: ${s.payment}` : ''}\n\nAnything else I can help with? Tap an option 👇`, deps);
    }
    notifyP.catch(() => {});
    return true;
}

async function handlePaymentSelection(sock, chatId, message, s, senderId, network, deps = {}) {
    const who = await customerIdentity(sock, { senderId, chatId, message });
    const order = [...s.orders].reverse().find(o => (o.chatId === chatId || o.from === who.from) && o.paymentStatus !== 'confirmed' && o.status !== 'dispatched');
    if (!order) {
        await sendBusinessMenu(sock, chatId, message, s, 'I could not find an unpaid order for you yet. Place an order first, then choose how to pay 👇', deps);
        return true;
    }
    if (network === 'paid') {
        order.paymentStatus = 'claimed'; order.status = 'awaiting-payment-confirmation'; writeState(s);
        const idx = s.orders.slice(-15).indexOf(order) + 1;
        notifyOwner(sock, `💳 *Payment claimed* — ${bizName(s)}\nFrom: ${who.label}${who.phone ? ` (${who.phone})` : ''}\nOrder: ${order.item}\nNetwork: ${PAYMENT_NETWORKS[order.paymentNetwork]?.label || 'not chosen'}\nCheck your account, then confirm: .business order confirm ${idx}`, who.mentions).catch(() => {});
        await sendBusinessMenu(sock, chatId, message, s,
            `✅ Thank you! We have told *${bizName(s)}* you have paid for *${order.item}*. Your order will be marked ready for dispatch once they confirm the payment.\n\nAnything else I can help with? Tap an option 👇`, deps);
        return true;
    }
    if (!paymentAccount(s, network)) {
        await sendPaymentSelector(sock, chatId, message, s, order, deps);
        return true;
    }
    order.paymentNetwork = network; order.status = 'awaiting-payment-confirmation'; writeState(s);
    const options = [
        { id: 'bizpay:paid', title: "✅ I've paid", description: 'Tell the shop payment is sent' },
        ...configuredNetworks(s).filter(n => n !== network).map(n => ({ id: `bizpay:${n}`, title: `${PAYMENT_NETWORKS[n].emoji} ${PAYMENT_NETWORKS[n].label}`, description: 'Use this network instead' })),
        { id: 'biz:catalogue', title: '🛍️ Catalogue', description: 'See products/services' }
    ];
    menuSentAt.set(chatId, Date.now()); lastMenuOptions.set(chatId, options.map(o => o.id));
    await sendOptionMenu(sock, chatId, {
        text: paymentInstructions(s, network, order), options,
        quoted: message || null, buttonText: 'Choose an option',
        rawBody: true, hideOptionsList: true, plainText: true
    }, deps);
    return true;
}

async function placeBooking(sock, chatId, message, s, senderId, detail, now, deps = {}) {
    const parsed = parseBooking(detail, now, settings?.timezone || 'Africa/Lusaka');
    if (!parsed) {
        pendingPrompt.set(chatId, { action: 'book', at: Date.now() });
        await sendBusinessMenu(sock, chatId, message, s,
            '📅 Send it like: *Tomorrow 10:00 haircut* or *2026-12-31 14:30 consultation* — date, time, then the service 👇', deps);
        return true;
    }
    if (parsed.at <= now) {
        await sendBusinessMenu(sock, chatId, message, s, '📅 That time has already passed — send a future date and time, e.g. *Tomorrow 10:00 haircut* 👇', deps);
        return true;
    }
    const clash = s.appointments.find(a => a.atISO && Math.abs(new Date(a.atISO) - parsed.at) < 30 * 60000 && ['new', 'confirmed'].includes(a.status));
    if (clash) {
        await sendBusinessMenu(sock, chatId, message, s,
            `📅 *${fmtWhen(parsed.at.toISOString(), settings?.timezone)}* is already booked. Please choose another time (30+ minutes apart) 👇`, deps);
        return true;
    }
    const who = await customerIdentity(sock, { senderId, chatId, message });
    const appt = { id: Date.now(), from: who.from, chatId, detail: String(detail).trim(), service: parsed.service, atISO: parsed.at.toISOString(), status: 'new', reminded: false, at: now.toISOString() };
    s.appointments.push(appt); writeState(s); startBookingReminders(sock);
    const n = s.appointments.slice(-15).length;
    const notifyP = notifyOwner(sock, `📅 *New appointment request* — ${bizName(s)}\nFrom: ${who.label}${who.phone ? ` (${who.phone})` : ''}\n${parsed.service} — ${fmtWhen(appt.atISO, settings?.timezone)}\nConfirm: .business appointment confirm ${n} | Cancel: .business appointment cancel ${n}`, who.mentions);
    await sendBusinessMenu(sock, chatId, message, s,
        `📅 Booking received: *${parsed.service}* on *${fmtWhen(appt.atISO, settings?.timezone)}*. We will confirm your slot shortly. See yours anytime with .mybookings\n\nAnything else I can help with? Tap an option 👇`, deps);
    notifyP.catch(() => {});
    return true;
}
/* Reminder sweep: confirmed bookings get a customer reminder ~1h before.
 * One unref'd interval per process; sock ref refreshes on each call. */
let reminderTimer = null, reminderSock = null;
function startBookingReminders(sock) {
    if (sock) reminderSock = sock;
    if (reminderTimer) return;
    reminderTimer = setInterval(async () => {
        try {
            if (!reminderSock) return;
            const s = readState(); const now = Date.now(); let changed = false;
            for (const a of s.appointments) {
                if (a.status !== 'confirmed' || a.reminded || !a.atISO || !a.chatId) continue;
                const diff = new Date(a.atISO).getTime() - now;
                if (diff > 0 && diff <= 3600e3) {
                    a.reminded = true; changed = true;
                    await reminderSock.sendMessage(a.chatId, plain(`⏰ Reminder: your *${a.service || a.detail}* appointment with *${bizName(s)}* is at *${fmtWhen(a.atISO, settings?.timezone)}*. See you soon!`)).catch(() => {});
                }
            }
            if (changed) writeState(s);
        } catch (_) {}
    }, 60000);
    reminderTimer.unref?.();
}
async function myBookingsCommand(sock, chatId, message, senderId) {
    const s = readState();
    const who = await customerIdentity(sock, { senderId, chatId, message });
    const mine = s.appointments.filter(a => (a.chatId === chatId || a.from === who.from) && ['new', 'confirmed'].includes(a.status));
    const text = mine.length
        ? '📅 *Your bookings*\n\n' + mine.map((a, i) => `${i + 1}. [${a.status === 'new' ? 'pending confirmation' : 'confirmed'}] ${a.service || a.detail}${a.atISO ? ` — ${fmtWhen(a.atISO, settings?.timezone)}` : ''}`).join('\n') + '\n\nCancel one: .cancelbooking <number>'
        : '📅 You have no upcoming bookings. Book with .book Tomorrow 10:00 <service>';
    return sock.sendMessage(chatId, plain(text), { quoted: message });
}
async function cancelBookingCommand(sock, chatId, message, senderId, argsText) {
    const s = readState();
    const who = await customerIdentity(sock, { senderId, chatId, message });
    const mine = s.appointments.filter(a => (a.chatId === chatId || a.from === who.from) && ['new', 'confirmed'].includes(a.status));
    const a = mine[parseInt(argsText, 10) - 1];
    if (!a) return sock.sendMessage(chatId, plain('Usage: .cancelbooking <number from .mybookings>'), { quoted: message });
    a.status = 'cancelled'; writeState(s);
    notifyOwner(sock, `📅 Booking cancelled by customer: ${a.service || a.detail}${a.atISO ? ` — ${fmtWhen(a.atISO, settings?.timezone)}` : ''} (${who.label})`, who.mentions).catch(() => {});
    return sock.sendMessage(chatId, plain(`✅ Cancelled: *${a.service || a.detail}*${a.atISO ? ` on ${fmtWhen(a.atISO, settings?.timezone)}` : ''}.`), { quoted: message });
}
/* .invoice Customer | Item x2 @150 ; Item2 @50 | tax 16%  (owner-only)
 * Sends a real PDF document + text summary, stored with a number. */
async function invoiceCommand(sock, chatId, message, argsText, isOwner) {
    const send = (text) => sock.sendMessage(chatId, plain(text), { quoted: message });
    if (!isOwner) return send('🧾 Invoices are owner-only.');
    const inv = parseInvoice(argsText);
    if (!inv) return send('🧾 Usage: .invoice <Customer> | <Item> x<qty> @<price> ; <Item2> @<price> | tax 16%\nExample: .invoice John Banda | Website design x1 @1500 ; Hosting x2 @250');
    const s = readState();
    if (!Array.isArray(s.invoices)) s.invoices = [];
    const number = `INV-${String(s.invoices.length + 1).padStart(4, '0')}`;
    const record = { number, ...inv, at: new Date().toISOString(), status: 'unpaid' };
    s.invoices.push(record); writeState(s);
    const date = fmtWhen(record.at, settings?.timezone);
    const notes = [s.location, s.contact, paymentOptionsText(s).replace(/[*]/g, '')].filter(Boolean);
    const pdf = buildInvoicePdf({ business: bizName(s), number, date, customer: inv.customer, items: inv.items, subtotal: inv.subtotal, tax: inv.tax, taxRate: inv.taxRate, total: inv.total, notes });
    await sock.sendMessage(chatId, { document: pdf, mimetype: 'application/pdf', fileName: `${number}.pdf`, caption: `🧾 *${number}* — ${inv.customer}\nTotal due: *${money(inv.total)}*` }, { quoted: message });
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

async function sendImportSelector(sock, chatId, message, s, deps = {}, intro = '') {
    const d = s.pendingImport?.draft;
    if (!d) return sock.sendMessage(chatId, plain('📥 No import draft waiting. Use .business import <website or Facebook Page link>'), { quoted: message });
    return sendOptionMenu(sock, chatId, {
        text: intro ? `${intro}\n\n${draftText(d, s.pendingImport.source)}` : draftText(d, s.pendingImport.source),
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
        await sendImportSelector(sock, chatId, message, s, deps, `✅ Draft ${field} updated.`);
        return true;
    }

    if (!low.startsWith('bizimport:')) return false;
    if (!isOwner) { await send('💼 Business import is owner-only.'); return true; }
    if (!s.pendingImport) { await send('📥 No import draft waiting. Use .business import <link>'); return true; }

    if (low === 'bizimport:approve') {
        const d = s.pendingImport.draft;
        if (!d.name) { await sendImportSelector(sock, chatId, message, s, deps, '⚠️ The draft has no business name yet. Tap Edit draft and set the name first.'); return true; }
        s.name = d.name; s.about = d.about || s.about;
        s.location = d.location || s.location; s.contact = d.contact || s.contact;
        if (d.catalogue.length) s.catalogue = d.catalogue;
        if (d.faq.length) s.faq = d.faq;
        if (s.pendingImport.source && /facebook\.com/i.test(s.pendingImport.source)) {
            if (!s.socials.some(x => x.url === s.pendingImport.source)) s.socials.push({ label: 'Facebook', url: s.pendingImport.source });
        } else if (s.pendingImport.source) s.website = s.pendingImport.source;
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


/* ---- Easy setup wizard: .business setup ----
 * Selector-driven, step by step: import OR manual
 * name -> about -> hours -> catalogue -> socials -> messages -> test.
 * Type "skip" at optional steps. Owner only. */
function setupProgress(s) {
    const done = [
        ['Business name', Boolean(s.name)],
        ['About', Boolean(s.about)],
        ['Hours', Boolean(s.hours?.open)],
        ['Catalogue item', s.catalogue.length > 0],
        ['Website/socials', businessLinks(s).length > 0],
        ['Custom messages', Boolean(s.greeting || s.awayMessage || s.callMessage)],
        ['Mobile money', configuredNetworks(s).length > 0]
    ];
    return done.map(([label, ok]) => `${ok ? '✅' : '⬜'} ${label}`).join('\n');
}
async function sendSetupMenu(sock, chatId, message, s, deps = {}, intro = '') {
    return sendOptionMenu(sock, chatId, {
        text: `${intro ? `${intro}\n\n` : ''}💼 *Business setup*\nLet's set up your assistant step by step.\n\n${setupProgress(s)}\n\nMode: ${s.enabled ? 'ON' : 'OFF'} — ${bizName(s)}\n\nTap how you want to start 👇`,
        options: [
            { id: 'bizsetup:import', title: '📥 Import website / Facebook', description: 'Paste a link, bot drafts everything' },
            { id: 'bizsetup:manual', title: '✏️ Manual setup', description: 'Name, about, hours, catalogue…' },
            { id: 'bizsetup:test', title: '🧪 Test assistant', description: 'See what customers see' },
            { id: 'bizsetup:turnon', title: '✅ Turn business mode ON', description: 'Assistant replies to every customer' },
            { id: 'bizsetup:cancel', title: '🗑️ Cancel setup', description: 'Stop the wizard' }
        ],
        quoted: message || null, buttonText: 'Choose an option',
        rawBody: true, hideOptionsList: true, plainText: true
    }, deps);
}
const SETUP_STEPS = [
    { step: 'name', prompt: (s) => `*Step 1/6 — Business name* 🏷️\nType your business name and send it.${s.name ? `\nCurrent: ${s.name} (send "skip" to keep)` : ''}` },
    { step: 'about', prompt: () => `*Step 2/6 — About* ℹ️\nType a short description of what your business does, or send "skip".` },
    { step: 'hours', prompt: (s) => `*Step 3/6 — Opening hours* 🕐\nType hours like *08:00-17:00*, or send "skip" to keep ${s.hours.open}–${s.hours.close}.` },
    { step: 'catalogue', prompt: () => `*Step 4/6 — Catalogue* 🛍️\nAdd an item like: *Website design | K1,500 | Business website*\nSend one item per message, then send "done". Or "skip".` },
    { step: 'socials', prompt: () => `*Step 5/6 — Website & socials* 🌐\nSend a link (website, Facebook, WhatsApp channel…), one per message, then "done". Or "skip".` },
    { step: 'messages', prompt: () => `*Step 6/6 — Messages* 💬\nType your greeting message for customers, or "skip" for the warm default.\n(You can customise away/call messages later: .business set awaymsg / callmsg)` }
];
async function sendSetupStep(sock, chatId, message, s, deps = {}) {
    const idx = SETUP_STEPS.findIndex(x => x.step === s.pendingSetup?.step);
    if (idx < 0) { s.pendingSetup = null; writeState(s); return sendSetupMenu(sock, chatId, message, s, deps); }
    await sock.sendMessage(chatId, plain(SETUP_STEPS[idx].prompt(s)), { quoted: message });
    return true;
}
async function finishSetup(sock, chatId, message, s, deps = {}) {
    s.pendingSetup = null; writeState(s);
    return sendSetupMenu(sock, chatId, message, s, deps,
        '🎉 *Setup complete!* Next: tap Test assistant to preview, then Turn business mode ON.');
}
async function handleBusinessSetupSelection(sock, chatId, message, text, senderId, isOwner = false, deps = {}) {
    const raw = String(text || '').trim();
    const low = raw.toLowerCase();
    const s = readState();
    const send = (body) => sock.sendMessage(chatId, plain(body), { quoted: message });

    // Typed answer inside the manual wizard.
    if (s.pendingSetup?.step && isOwner && !low.startsWith('bizsetup:') && !low.startsWith('.')) {
        const step = s.pendingSetup.step;
        const skip = low === 'skip';
        if (step === 'name' && !skip) s.name = raw;
        if (step === 'about' && !skip) s.about = raw;
        if (step === 'hours' && !skip) {
            const m = raw.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
            if (!m) { await send('⚠️ Hours must look like *08:00-17:00* — try again, or send "skip".'); return true; }
            s.hours.open = m[1].padStart(5, '0'); s.hours.close = m[2].padStart(5, '0');
        }
        if (step === 'catalogue') {
            if (low !== 'done' && !skip) {
                const [name, price = '', desc = ''] = raw.split('|').map(x => (x || '').trim());
                if (name) { s.catalogue.push({ name, price, desc }); writeState(s); await send(`✅ Added *${name}* (${s.catalogue.length} item(s)). Add another, or send "done".`); return true; }
            }
        }
        if (step === 'socials') {
            if (low !== 'done' && !skip) {
                const urlMatch = raw.match(/https?:\/\/\S+/) || raw.match(/(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?/i);
                if (!urlMatch) { await send('⚠️ That does not look like a link. Send a website/Facebook/channel link, "done", or "skip".'); return true; }
                const url = /^https?:\/\//i.test(urlMatch[0]) ? urlMatch[0] : `https://${urlMatch[0]}`;
                if (/facebook\.com/i.test(url)) { if (!s.socials.some(x => x.url === url)) s.socials.push({ label: 'Facebook', url }); }
                else if (/whatsapp\.com\/channel/i.test(url)) s.channel = url;
                else if (!s.website) s.website = url;
                else if (!s.socials.some(x => x.url === url)) s.socials.push({ label: 'Social', url });
                writeState(s); await send(`✅ Link saved: ${url}\nAdd another, or send "done".`); return true;
            }
        }
        if (step === 'messages' && !skip) s.greeting = raw;
        const idx = SETUP_STEPS.findIndex(x => x.step === step);
        const next = SETUP_STEPS[idx + 1];
        if (!next) return finishSetup(sock, chatId, message, s, deps);
        s.pendingSetup = { step: next.step };
        writeState(s);
        await sendSetupStep(sock, chatId, message, s, deps);
        return true;
    }

    if (!low.startsWith('bizsetup:')) return false;
    if (!isOwner) { await send('💼 Business setup is owner-only.'); return true; }
    if (low === 'bizsetup:cancel') { s.pendingSetup = null; writeState(s); await send('🗑️ Setup cancelled. Run .business setup anytime to continue.'); return true; }
    if (low === 'bizsetup:import') {
        s.pendingSetup = { step: 'import-link' }; writeState(s);
        await send('📥 *Import setup*\nSend your website or Facebook Page link and I will draft your profile, catalogue and FAQ for you to approve.\nExample: https://anicadetech.xyz');
        return true;
    }
    if (low === 'bizsetup:manual') {
        s.pendingSetup = { step: 'name' }; writeState(s);
        await sendSetupStep(sock, chatId, message, s, deps);
        return true;
    }
    if (low === 'bizsetup:test') {
        await sendBusinessMenu(sock, chatId, message, s, `${menuText(s)}\n\n👆 That is exactly what customers see. Tap Catalogue to test it.`, deps);
        return true;
    }
    if (low === 'bizsetup:turnon') {
        s.enabled = true; s.replyMode = 'always'; s.ai = true; s.pendingSetup = null; writeState(s);
        await send(`💼 Business mode *ON* for ${bizName(s)} ✅\nAssistant replies to every customer message, calls get one assistant message with options.\nTest it: .catalog — or message this number from another phone.`);
        return true;
    }
    return false;
}
/* Import-link answer inside setup: reuse the import draft flow. */
async function handleSetupImportLink(sock, chatId, message, text, isOwner, deps = {}) {
    const s = readState();
    if (s.pendingSetup?.step !== 'import-link' || !isOwner) return false;
    const raw = String(text || '').trim();
    if (raw.startsWith('.') || raw.toLowerCase().startsWith('bizsetup:')) return false;
    const url = raw.match(/https?:\/\/\S+/)?.[0] || (/^[^\s]+\.[a-z]{2,}/i.test(raw) ? `https://${raw}` : '');
    const send = (body) => sock.sendMessage(chatId, plain(body), { quoted: message });
    if (!url) { await send('⚠️ Send a valid website or Facebook Page link, or run .business setup and choose Manual.'); return true; }
    try {
        const { draft, source, loginWall } = await importBusinessFromUrl(url, deps.importOpts || {});
        s.pendingImport = { draft, source, at: new Date().toISOString(), editField: null };
        s.pendingSetup = null; writeState(s);
        await sendImportSelector(sock, chatId, message, s, deps,
            loginWall ? '⚠️ Facebook showed a login wall, so only public tags (if any) were found. Edit the draft to fill the gaps, or import your website instead.' : '');
    } catch (err) {
        await send(`❌ Import failed: ${err.message || err}\nTry another link, or run .business setup for manual setup.`);
    }
    return true;
}


async function notifyOwner(sock, text, mentions) {
    const jid = ownerJid();
    if (jid && sock?.sendMessage) { try { await sock.sendMessage(jid, plain(text, mentions)); } catch (_) {} }
}

async function aiReply(s, text, chatId = '', opts = {}, now = new Date()) {
    try {
        const history = (conversationHistory.get(chatId) || []).slice(-4)
            .map(h => `${h.role}: ${h.text}`).join('\n');
        const z = zonedNow(now);
        const prompt = [
            `You are the friendly human-like WhatsApp assistant for ${bizName(s)}. Chat naturally like a helpful person, not a robot or command menu.`,
            `Do NOT introduce yourself again and do not say "I'm the assistant" in this reply. Answer the customer's actual message directly, briefly and warmly.`,
            `Answer questions about availability, hours, location, contact, links, catalogue, prices and FAQ DIRECTLY from the facts below. Never reply "I've noted that" or "they'll get back to you" to a question the facts below can answer. Only offer to pass a message to ${bizName(s)} when the customer asks to leave a message, or asks something only the owner can decide. Never invent prices, stock, times or policies.`,
            `Current local time: ${z.dayName} ${z.time} (${settings?.timezone || 'Africa/Lusaka'}). Business is currently ${isOpenNow(s, now) ? 'OPEN' : 'CLOSED'}${s.away ? ' and the owner is AWAY right now (no exact return time is set — do not promise one)' : ''}.`,
            `Availability fact: ${availabilityText(s, now).replace(/\*/g, '')}`,
            s.about ? `About: ${s.about}` : '',
            `Hours: ${s.hours.open}-${s.hours.close}${hoursDaysText(s) ? ` (${hoursDaysText(s)})` : ''}.`,
            paymentOptionsText(s) ? `Payment: ${paymentOptionsText(s).replace(/\n/g, '; ')}. Payment is sent by the customer to that number outside WhatsApp; never claim WhatsApp Pay or in-chat payment processing.` : (s.payment ? `Payment: ${s.payment}.` : ''),
            s.location ? `Location: ${s.location}.` : '',
            s.contact ? `Contact: ${s.contact}.` : '',
            linksText(s) ? `Links:\n${linksText(s)}` : '',
            `Catalogue: ${s.catalogue.map(i => `${i.name}${i.price ? ' ' + i.price : ''}${i.desc ? ' - ' + i.desc : ''}`).join('; ') || 'none listed'}.`,
            s.faq.length ? `FAQ: ${s.faq.map(f => `${f.q} => ${f.a}`).join('; ')}` : '',
            history ? `Recent conversation:\n${history}` : '',
            `Customer: ${text}`
        ].filter(Boolean).join('\n');
        if (typeof opts.aiFetch === 'function') {
            const out = await opts.aiFetch(prompt);
            return typeof out === 'string' && out.trim() ? out.trim().slice(0, 900) : null;
        }
        const cacheKey = `${bizName(s)}|${String(text).toLowerCase().trim()}`;
        const hit = aiAnswerCache.get(cacheKey);
        if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.text;
        const res = await fetch(`${AI_ENDPOINT}?text=${encodeURIComponent(prompt)}`, { signal: AbortSignal.timeout(6000) });
        const data = await res.json().catch(() => null);
        const out = data?.result || data?.response || data?.message;
        if (typeof out === 'string' && out.trim()) {
            const clean = out.trim().slice(0, 900);
            aiAnswerCache.set(cacheKey, { at: Date.now(), text: clean });
            if (aiAnswerCache.size > 200) aiAnswerCache.delete(aiAnswerCache.keys().next().value);
            return clean;
        }
        return null;
    } catch (_) { return null; }
}
function rememberTurn(chatId, role, text) {
    const rows = conversationHistory.get(chatId) || [];
    rows.push({ role, text: String(text).slice(0, 500) });
    conversationHistory.set(chatId, rows.slice(-12));
}

/* Public DM handler. Returns true if it replied. */
async function handleBusinessMessage(sock, chatId, message, text, senderId, now = new Date(), opts = {}) {
    const s = readState();
    if (!(opts.force ? s.enabled : assistantActive(s, now)) || !text || text.startsWith('.')) return false;
    if (chatId.endsWith('@g.us')) return false;
    // Owner testing from their own number (fromMe) must still work for
    // explicit previews like .catalog — that was the '.catalog says off
    // after .business on' bug. Normal customer flow still skips fromMe.
    if (message?.key?.fromMe && !opts.allowFromMe) return false;
    const t = text.trim(), low = t.toLowerCase();
    typing(sock, chatId);
    // Every customer response is ONE message with the selector attached.
    // Tappable selector choices come back as biz:* ids.
    const payM = low.match(/^bizpay:(airtel|mtn|zamtel|paid)$/);
    if (payM) return handlePaymentSelection(sock, chatId, message, s, senderId, payM[1], opts.deps);
    if (low === 'biz:catalogue') { await sendCatalogueSelector(sock, chatId, message, s, opts.deps); return true; }
    if (low === 'biz:faq') { await sendFaqSelector(sock, chatId, message, s, opts.deps); return true; }
    if (low === 'biz:links') {
        const links = linksText(s);
        await sendBusinessMenu(sock, chatId, message, s, links ? `🌐 *${bizName(s)} online*\n${links}\n\nAnything else I can help with? Tap an option 👇` : 'No website or social links have been added yet. Anything else I can help with? Tap an option 👇', opts.deps);
        return true;
    }
    if (low === 'biz:order') {
        pendingPrompt.set(chatId, { action: 'order', at: Date.now() });
        await sendBusinessMenu(sock, chatId, message, s,
            '🛒 *Place an order*\nWhat would you like to order? Type the item name and send it here — or tap another option 👇', opts.deps);
        return true;
    }
    if (low === 'biz:book') {
        pendingPrompt.set(chatId, { action: 'book', at: Date.now() });
        await sendBusinessMenu(sock, chatId, message, s,
            '📅 *Book an appointment*\nSend the date, time and service — for example: *Tomorrow 10:00 haircut* — or tap another option 👇', opts.deps);
        return true;
    }
    const itemM = low.match(/^biz:item:(\d+)$/);
    if (itemM) {
        const item = s.catalogue[Number(itemM[1])];
        if (!item) { await sendBusinessMenu(sock, chatId, message, s, 'That item is no longer listed. Tap an option 👇', opts.deps); return true; }
        return placeOrder(sock, chatId, message, s, senderId, item.price ? `${item.name} (${item.price})` : item.name, now, opts.deps);
    }
    const faqItemM = low.match(/^biz:faqitem:(\d+)$/);
    if (faqItemM) {
        const f = s.faq[Number(faqItemM[1])];
        if (!f) { await sendFaqSelector(sock, chatId, message, s, opts.deps); return true; }
        await sendBusinessMenu(sock, chatId, message, s,
            `❓ *${f.q}*\n${f.a}\n\nAnything else I can help with? Tap an option 👇`, opts.deps);
        return true;
    }

    // Answer to the order/book prompt: next plain message is the detail.
    const pending = pendingPrompt.get(chatId);
    if (pending && Date.now() - pending.at < 15 * 60 * 1000) {
        pendingPrompt.delete(chatId);
        return pending.action === 'order'
            ? placeOrder(sock, chatId, message, s, senderId, t, now, opts.deps)
            : placeBooking(sock, chatId, message, s, senderId, t, now, opts.deps);
    }
    if (pending) pendingPrompt.delete(chatId);

    // Numbered reply only as text-fallback right after a menu was sent.
    if (/^\d{1,2}$/.test(low) && Date.now() - (menuSentAt.get(chatId) || 0) < 15 * 60 * 1000) {
        const ids = lastMenuOptions.get(chatId) || BUSINESS_OPTIONS.map(o => o.id);
        const id = ids[Number(low) - 1];
        if (id) return handleBusinessMessage(sock, chatId, message, id, senderId, now, opts);
    }

    // Typed words still work (fallback / habit), but the menu is the selector.
    if (/^(catalogue|catalog|products|services|price list)$/.test(low)) { await sendCatalogueSelector(sock, chatId, message, s, opts.deps); return true; }
    if (/^(website|socials|social|channel|links)$/.test(low)) return handleBusinessMessage(sock, chatId, message, 'biz:links', senderId, now, opts);
    if (/^(faq|faqs|questions)$/.test(low)) { await sendFaqSelector(sock, chatId, message, s, opts.deps); return true; }
    const orderM = low.match(/^order\s+(.+)/) || low.match(/^i (?:want|need) to (?:buy|order)\s+(.+)/);
    if (orderM) return placeOrder(sock, chatId, message, s, senderId, orderM[1], now, opts.deps);
    const bookM = low.match(/^(?:book|appointment)\s+(.+)/);
    if (bookM) return placeBooking(sock, chatId, message, s, senderId, bookM[1], now, opts.deps);
    const faq = matchFaq(s, t);
    if (faq) {
        await sendBusinessMenu(sock, chatId, message, s,
            `❓ *${faq.q}*\n${faq.a}\n\nAnything else I can help with? Tap an option 👇`, opts.deps);
        return true;
    }

    if (/\b(price|how much|buy|interested|available|in stock)\b/.test(low)) {
        const who = await customerIdentity(sock, { senderId, chatId, message });
        s.leads.push({ from: who.from, text: t.slice(0, 200), at: now.toISOString() }); writeState(s);
        notifyOwner(sock, `🎯 *New lead* — ${bizName(s)}\nFrom: ${who.label}${who.phone ? ` (${who.phone})` : ''}\n"${t.slice(0, 200)}"`, who.mentions).catch(() => {});
    }
    // Respond to every customer message like a person. Only a tiny
    // anti-loop guard for duplicate events arriving in the same second.
    const last = replyCooldown.get(chatId) || 0;
    if (Date.now() - last < 300 && opts.dedupe !== false) return false;
    replyCooldown.set(chatId, Date.now());
    rememberTurn(chatId, 'Customer', t);
    const greetedAt = greetedChats.get(chatId) || 0;
    const needsGreeting = Date.now() - greetedAt > 12 * 60 * 60 * 1000;
    // Questions the business info covers are answered directly from
    // hours/away/location/etc. — never a generic "I've noted that",
    // and they work even when the AI endpoint is down.
    const direct = directAnswer(s, t, now);
    if (direct) {
        rememberTurn(chatId, 'Assistant', direct);
        greetedChats.set(chatId, Date.now());
        await sendBusinessMenu(sock, chatId, message, s,
            `${needsGreeting && direct !== greetingText(s, now) ? `${greetingText(s, now)}\n\n` : ''}${direct}\n\nTap an option below, or just keep chatting 👇`, opts.deps);
        return true;
    }
    if (s.ai) {
        const ai = await aiReply(s, t, chatId, opts, now);
        if (ai) {
            rememberTurn(chatId, 'Assistant', ai);
            greetedChats.set(chatId, Date.now());
            await sendBusinessMenu(sock, chatId, message, s,
                `${needsGreeting ? `${greetingText(s, now)}\n\n` : ''}${ai}\n\nTap an option below, or just keep chatting 👇`, opts.deps);
            return true;
        }
    }
    if (needsGreeting) {
        greetedChats.set(chatId, Date.now());
        await sendBusinessMenu(sock, chatId, message, s, null, opts.deps);
        return true;
    }
    // "Noted" is only for actual message-taking — and then the message
    // really is stored and the owner notified. Other unknown questions
    // get an honest answer plus the selector, not a fake note.
    if (isMessageTaking(t)) {
        const who = await customerIdentity(sock, { senderId, chatId, message });
        s.leads.push({ from: who.from, text: t.slice(0, 300), at: now.toISOString() }); writeState(s);
        await notifyOwner(sock, `✉️ *Message for you* — ${bizName(s)}\nFrom: ${who.label}${who.phone ? ` (${who.phone})` : ''}\n"${t.slice(0, 300)}"`, who.mentions);
        const noted = `Thanks 😊 I've passed that to *${bizName(s)}* and they'll get back to you. Is there anything else I can help you with in the meantime?`;
        rememberTurn(chatId, 'Assistant', noted);
        await sendBusinessMenu(sock, chatId, message, s, `${noted}\n\nTap an option below 👇`, opts.deps);
        return true;
    }
    const fallback = `I don't have that detail here yet 😊 I can help with our hours, catalogue, prices, orders and bookings — tap *Choose an option* below, or tell me a bit more about what you need.`;
    rememberTurn(chatId, 'Assistant', fallback);
    await sendBusinessMenu(sock, chatId, message, s, fallback, opts.deps);
    return true;
}

/* Incoming calls: reject + ONE assistant message with selector attached. */
async function handleBusinessCall(sock, calls, deps = {}) {
    const s = readState();
    if (!s.enabled || !s.calls || !Array.isArray(calls)) return false;
    let handled = false;
    for (const call of calls) {
        if (!call || (call.status && call.status !== 'offer')) continue;
        const caller = call.from || call.peerJid || call.chatId;
        if (!caller) continue;
        const dedupeKey = String(call.id || caller);
        if (Date.now() - (handledCalls.get(dedupeKey) || 0) < 60000) { handled = true; continue; }
        handledCalls.set(dedupeKey, Date.now());
        handled = true;
        typing(sock, caller);
        try { if (call.id && sock.rejectCall) await sock.rejectCall(call.id, caller); } catch (_) {}
        const callText = s.callMessage || [
            `📞 Hello 👋 I'm the assistant for *${bizName(s)}*. They're currently unavailable to take your call, but I can assist you while they're away.`,
            `🎙️ Please leave a *voice note* here (like voicemail) or type your message, and I'll make sure they get it.`,
            linksText(s) ? `\n${linksText(s)}` : '',
            `Or tap an option below and I'll help you right away 👇`
        ].filter(Boolean).join('\n\n');
        try {
            greetedChats.set(caller, Date.now());
            await sendBusinessMenu(sock, caller, null, s, callText, deps);
        } catch (_) {}
        const who = await customerIdentity(sock, { senderId: caller, chatId: caller, call });
        await notifyOwner(sock, `📞 *Missed call handled* — ${bizName(s)}\nCaller: ${who.label}${who.phone ? ` (${who.phone})` : ''} (assistant messaged them)`, who.mentions);
    }
    return handled;
}

const HELP = (p) => `💼 *Business Mode*\n\n` +
    `🚀 *Easiest start:* ${p}business setup — step-by-step wizard (import link or manual)\n\n` +
    `${p}business on/off — toggle\n${p}business away on/off — assistant replies while away\n` +
    `${p}business status | settings\n${p}business set name/about/location/contact/payment <text>\n` +
    `${p}business set website/channel <link> | social add <label> | <link> | social list/del <n>\n` +
    `${p}business set greeting/awaymsg/callmsg <text> — customise messages\n` +
    `${p}business hours 08:00-17:00\n${p}business reply always/away/off — always (default) answers every customer message\n` +
    `${p}business ai on/off — AI assistant replies\n${p}business calls on/off — auto-reject calls + assistant message\n` +
    `${p}business faq add <question> | <answer>\n${p}business faq list / del <n>\n` +
    `${p}business catalogue add <name> | <price> | <desc>\n${p}business catalogue list / del <n>\n` +
    `${p}business pay airtel/mtn/zamtel <account name> | <number> — your own mobile-money details\n` +
    `${p}business pay list | pay clear airtel/mtn/zamtel\n` +
    `${p}business orders | appointments | leads\n${p}business order confirm <n> | order dispatch <n> | invoice <n> (PDF)\n${p}business appointment confirm/cancel <n> — customers: ${p}book <date time service>, ${p}mybookings, ${p}cancelbooking <n>\n${p}invoice <Customer> | <Item> x<qty> @<price> — PDF invoice generator\n` +
    `${p}business import <website/Facebook link> — draft profile/catalogue/FAQ, approve before save\n` +
    `${p}business draft | profile | link — import draft, customer preview, wa.me order link\n` +
    `${p}business set payment <details> — extra payment note (mobile money above is the checkout)\n\n` +
    `Customers tap the assistant menu: Catalogue / Place an order / Book appointment / FAQ / Website & socials (typed catalogue/order/book/faq still work as fallback)\n` +
    `📞 Note: WhatsApp bots cannot answer voice-call audio — calls are rejected and the caller instantly gets the assistant message.`;

async function businessCommand(sock, chatId, message, argsText, isOwner, prefix = '.', deps = {}) {
    const send = (text, mentions) => sock.sendMessage(chatId, plain(text, mentions), { quoted: message });
    const s = readState();
    const args = String(argsText || '').trim();
    const [sub = '', ...rest] = args.split(/\s+/);
    const restText = rest.join(' ').trim();
    const low = sub.toLowerCase();

    if (!isOwner) return send('💼 Business settings are owner-only. Customers tap the assistant menu options.');
    const save = (msg) => { writeState(s); return send(msg); };

    if (!low || low === 'help' || low === 'setup' || low === 'start') {
        if (low === 'setup' || low === 'start' || !low) { await sendSetupMenu(sock, chatId, message, s, deps); return true; }
        return send(HELP(prefix));
    }
    if (low === 'on') { s.enabled = true; s.replyMode = 'always'; s.ai = true; return save(`💼 Business mode *ON* for ${bizName(s)}. Assistant will reply to every customer message like a person. Change anytime: ${prefix}business reply away/off or ${prefix}business ai off. Calls: ${s.calls ? 'auto-reject + one assistant message with options' : 'off'}. Test: ${prefix}catalog | Setup wizard: ${prefix}business setup`); }
    if (low === 'off') { s.enabled = false; return save('💼 Business mode *OFF*.'); }
    if (low === 'away') { s.away = restText.toLowerCase() !== 'off'; return save(`💼 Away mode *${s.away ? 'ON — assistant is replying for you' : 'OFF'}*.`); }
    if (low === 'status' || low === 'settings') return send(
        `💼 *Business status*\nMode: ${s.enabled ? 'ON' : 'OFF'} | Away: ${s.away ? 'ON' : 'OFF'} | Open now: ${isOpenNow(s) ? 'yes' : 'no'}\n` +
        `Name: ${bizName(s)}\nHours: ${s.hours.open}–${s.hours.close}\nReply mode: ${s.replyMode} | AI: ${s.ai ? 'on' : 'off'} | Calls: ${s.calls ? 'on' : 'off'}\n` +
        `Website: ${s.website || 'not set'} | Channel: ${s.channel || 'not set'} | Socials: ${(s.socials || []).length}\n` +
        `Custom messages: greeting ${s.greeting ? 'yes' : 'default'}, away ${s.awayMessage ? 'yes' : 'default'}, call ${s.callMessage ? 'yes' : 'default'}\n` +
        `Mobile money: ${configuredNetworks(s).map(n => PAYMENT_NETWORKS[n].label).join(', ') || 'not set — .business pay airtel/mtn/zamtel Name | Number'}\n` +
        `Catalogue: ${s.catalogue.length} | FAQ: ${s.faq.length} | Orders: ${s.orders.filter(o => o.status === 'new').length} new | Appointments: ${s.appointments.filter(a => a.status === 'new').length} new | Leads: ${s.leads.length}`);
    if (low === 'set') {
        const [field = '', ...val] = rest; const value = val.join(' ').trim();
        const map = { name: 'name', about: 'about', location: 'location', contact: 'contact', greeting: 'greeting', awaymsg: 'awayMessage', away: 'awayMessage', callmsg: 'callMessage', call: 'callMessage', payment: 'payment', website: 'website', channel: 'channel' };
        if (!map[field.toLowerCase()] || !value) return send(`Usage: ${prefix}business set name/about/location/contact/payment/website/channel/greeting/awaymsg/callmsg <text>`);
        const key = map[field.toLowerCase()]; s[key] = ['website', 'channel'].includes(key) && !/^https?:\/\//i.test(value) ? `https://${value}` : value; return save(`✅ Business ${field} set.`);
    }
    if (low === 'pay') {
        const action = (rest[0] || 'list').toLowerCase();
        if (action === 'list') return send(paymentOptionsText(s) || `💳 No mobile money set yet.\nAdd yours: ${prefix}business pay airtel Your Name | 097xxxxxxx\nSame for mtn and zamtel.`);
        if (action === 'clear') {
            const n = (rest[1] || '').toLowerCase();
            if (!PAYMENT_NETWORKS[n]) return send(`Usage: ${prefix}business pay clear airtel/mtn/zamtel`);
            s.mobileMoney[n] = { name: '', number: '' }; return save(`🗑️ ${PAYMENT_NETWORKS[n].label} details removed.`);
        }
        if (!PAYMENT_NETWORKS[action]) return send(`Usage: ${prefix}business pay airtel/mtn/zamtel <account name> | <number>`);
        const [name, number] = rest.slice(1).join(' ').split('|').map(x => (x || '').trim());
        if (!name || !number) return send(`Usage: ${prefix}business pay ${action} <account name> | <number>\nExample: ${prefix}business pay ${action} ${bizName(s)} | 097xxxxxxx`);
        s.mobileMoney[action] = { name, number };
        return save(`✅ ${PAYMENT_NETWORKS[action].label} saved: ${name} — ${number}\nCustomers ordering will see these details when they choose ${PAYMENT_NETWORKS[action].label}.`);
    }
    if (low === 'social' || low === 'socials') {
        const action = (rest[0] || 'list').toLowerCase();
        if (action === 'add') {
            const raw = rest.slice(1).join(' ');
            const [labelPart, urlPart] = raw.split('|').map(x => (x || '').trim());
            const urlMatch = raw.match(/https?:\/\/\S+/) || raw.match(/(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?/i);
            const url = urlPart || (urlMatch ? urlMatch[0] : '');
            const label = urlPart ? labelPart : raw.replace(url, '').trim();
            if (!url) return send(`Usage: ${prefix}business social add Facebook | https://facebook.com/YourPage`);
            s.socials.push({ label: label || 'Social', url: /^https?:\/\//i.test(url) ? url : `https://${url}` });
            return save(`✅ Social link added: ${label || 'Social'} — ${s.socials[s.socials.length - 1].url}`);
        }
        if (action === 'del' || action === 'delete' || action === 'remove') {
            const n = parseInt(rest[1], 10) - 1;
            if (!s.socials[n]) return send('❌ No such social link.');
            const [removed] = s.socials.splice(n, 1);
            return save(`🗑️ Removed ${removed.label}: ${removed.url}`);
        }
        if (action === 'clear') { s.socials = []; return save('🗑️ All social links removed.'); }
        return send(s.socials.length ? '🔗 *Social links*\n\n' + s.socials.map((x, i) => `${i + 1}. ${x.label}: ${x.url}`).join('\n') : `🔗 No social links yet. Add one: ${prefix}business social add Facebook | https://facebook.com/YourPage`);
    }
    if (low === 'links') return send(linksText(s) ? `🌐 *${bizName(s)} online*\n${linksText(s)}` : '🌐 No website/channel/social links set yet.');
    if (low === 'hours') {
        const m = restText.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
        if (!m) return send(`Usage: ${prefix}business hours 08:00-17:00`);
        s.hours.open = m[1].padStart(5, '0'); s.hours.close = m[2].padStart(5, '0');
        return save(`🕐 Hours set ${s.hours.open}–${s.hours.close}. Outside hours the assistant replies automatically.`);
    }
    if (low === 'reply') {
        if (!['always', 'away', 'off'].includes(restText.toLowerCase())) return send(`Usage: ${prefix}business reply always/away/off`);
        s.replyMode = restText.toLowerCase(); if (s.replyMode === 'always') s.ai = true; return save(`💬 Assistant reply mode: *${s.replyMode}*${s.replyMode === 'always' ? ' — it will chat with every customer message' : ''}.`);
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
    if (low === 'orders') {
        if (!s.orders.length) return send('🛒 No orders yet.');
        const rows = [], mentions = [];
        for (const [i, o] of s.orders.slice(-15).entries()) { const who = await storedIdentity(sock, o.from); mentions.push(...who.mentions); rows.push(`${i + 1}. [${o.status}] ${o.item} — ${who.label}\n   Payment: ${o.paymentStatus || 'unconfirmed'}${o.paymentNetwork ? ` via ${PAYMENT_NETWORKS[o.paymentNetwork]?.label || o.paymentNetwork}` : ''}${o.dispatchReady ? ' — ready to dispatch' : ''}`); }
        return send(`🛒 *Orders*\nConfirm payment first: ${prefix}business order confirm <n>, then ${prefix}business order dispatch <n>\n\n` + rows.join('\n'), [...new Set(mentions)]);
    }
    if (low === 'order' && ['confirm', 'dispatch', 'done'].includes((rest[0] || '').toLowerCase())) {
        const action = rest[0].toLowerCase();
        const list = s.orders.slice(-15); const o = list[parseInt(rest[1], 10) - 1];
        if (!o) return send('❌ No such order.');
        if (action === 'confirm') {
            if (o.paymentStatus === 'confirmed') return send(`✅ Payment already confirmed: ${o.item} is ready to dispatch.`);
            o.paymentStatus = 'confirmed'; o.status = 'ready-to-dispatch'; o.dispatchReady = true; o.paymentConfirmedAt = new Date().toISOString();
            writeState(s);
            if (o.chatId) sock.sendMessage(o.chatId, plain(`✅ Payment confirmed for *${o.item}*. Your order is now ready for dispatch. Thank you!`)).catch(() => {});
            return send(`✅ Payment confirmed: ${o.item}\nOrder is now *ready to dispatch*. Mark it sent with ${prefix}business order dispatch ${rest[1]}.`);
        }
        if (o.paymentStatus !== 'confirmed' || !o.dispatchReady) {
            return send(`⛔ Cannot dispatch yet: payment for *${o.item}* is ${o.paymentStatus || 'unconfirmed'}. Confirm payment first with ${prefix}business order confirm ${rest[1]}.`);
        }
        o.status = 'dispatched'; o.dispatchedAt = new Date().toISOString();
        if (o.chatId) sock.sendMessage(o.chatId, plain(`🚚 Your order *${o.item}* has been dispatched. Thank you for shopping with *${bizName(s)}*!`)).catch(() => {});
        return save(`🚚 Order dispatched: ${o.item}`);
    }
    if (low === 'appointments') {
        if (!s.appointments.length) return send('📅 No appointments yet.');
        const rows = [], mentions = [];
        for (const [i, a] of s.appointments.slice(-15).entries()) { const who = await storedIdentity(sock, a.from); mentions.push(...who.mentions); rows.push(`${i + 1}. [${a.status}] ${a.service || a.detail}${a.atISO ? ` — ${fmtWhen(a.atISO, settings?.timezone)}` : ''} — ${who.label}`); }
        return send(`📅 *Appointments*\nConfirm: ${prefix}business appointment confirm <n> | Cancel: ${prefix}business appointment cancel <n>\n\n` + rows.join('\n'), [...new Set(mentions)]);
    }
    if (low === 'appointment' && ['confirm', 'cancel'].includes((rest[0] || '').toLowerCase())) {
        const action = rest[0].toLowerCase();
        const a = s.appointments.slice(-15)[parseInt(rest[1], 10) - 1];
        if (!a) return send('❌ No such appointment. See .business appointments');
        a.status = action === 'confirm' ? 'confirmed' : 'cancelled'; writeState(s); startBookingReminders(sock);
        if (a.chatId) sock.sendMessage(a.chatId, plain(action === 'confirm'
            ? `✅ Booking confirmed: *${a.service || a.detail}*${a.atISO ? ` on *${fmtWhen(a.atISO, settings?.timezone)}*` : ''} with *${bizName(s)}*. We will remind you an hour before.`
            : `📅 Sorry, your booking *${a.service || a.detail}*${a.atISO ? ` on ${fmtWhen(a.atISO, settings?.timezone)}` : ''} was cancelled. Reply to choose another time.`)).catch(() => {});
        return send(`${action === 'confirm' ? '✅ Confirmed' : '🗑️ Cancelled'}: ${a.service || a.detail}${a.atISO ? ` — ${fmtWhen(a.atISO, settings?.timezone)}` : ''}. Customer notified.`);
    }
    if (low === 'leads') {
        if (!s.leads.length) return send('🎯 No leads yet.');
        const rows = [], mentions = [];
        for (const l of s.leads.slice(-15)) { const who = await storedIdentity(sock, l.from); mentions.push(...who.mentions); rows.push(`• ${who.label}: "${l.text}"`); }
        return send('🎯 *Leads*\n\n' + rows.join('\n'), [...new Set(mentions)]);
    }

    if (low === 'import') {
        const url = restText.match(/https?:\/\/\S+/)?.[0] || (restText ? `https://${restText}` : '');
        if (!url) return send(`📥 Usage: ${prefix}business import <website or Facebook Page link>\nExample: ${prefix}business import https://facebook.com/YourPage`);
        try {
            const { draft, source, isFacebook, loginWall } = await importBusinessFromUrl(url, deps.importOpts || {});
            s.pendingImport = { draft, source, at: new Date().toISOString(), editField: null };
            writeState(s);
            await sendImportSelector(sock, chatId, message, s, deps,
                loginWall ? '⚠️ Facebook showed a login wall, so only public tags (if any) were found. Edit the draft to fill the gaps, or import your website instead.'
                    : isFacebook ? 'ℹ️ Imported from the public Facebook Page info available without login.' : '');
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
        const who = await storedIdentity(sock, o.from);
        const priceNum = Number(String(item?.price || '').replace(/[^\d.]/g, ''));
        if (priceNum > 0) {
            const number = `INV-${String((s.invoices || []).length + 1).padStart(4, '0')}`;
            if (!Array.isArray(s.invoices)) s.invoices = [];
            s.invoices.push({ number, customer: who.label, items: [{ name: o.item, qty: 1, price: priceNum, amount: priceNum }], taxRate: 0, subtotal: priceNum, tax: 0, total: priceNum, at: new Date().toISOString(), status: o.paymentStatus || 'unpaid' });
            writeState(s);
            const pdf = buildInvoicePdf({ business: bizName(s), number, date: fmtWhen(new Date().toISOString(), settings?.timezone), customer: who.label, items: [{ name: o.item, qty: 1, price: priceNum, amount: priceNum }], subtotal: priceNum, total: priceNum, notes: [s.location, s.contact].filter(Boolean) });
            await sock.sendMessage(chatId, { document: pdf, mimetype: 'application/pdf', fileName: `${number}.pdf`, caption: `🧾 *${number}* — ${o.item}: *${money(priceNum)}*` }, { quoted: message });
        }
        return send([
            `🧾 *INVOICE — ${bizName(s)}*`,
            s.location ? `📍 ${s.location}` : '', s.contact ? `📞 ${s.contact}` : '',
            `\nCustomer: ${who.label}${who.phone ? ` (${who.phone})` : ''}`,
            `Item: ${o.item}`,
            item?.price ? `Amount: *${item.price}*` : 'Amount: to be confirmed',
            `Status: ${o.status}`,
            o.paymentNetwork && paymentAccount(s, o.paymentNetwork) ? `\n${paymentInstructions(s, o.paymentNetwork, o)}` : (paymentOptionsText(s) ? `\n${paymentOptionsText(s)}` : (s.payment ? `\n💳 Payment: ${s.payment}` : '')),
            `Payment status: ${o.paymentStatus || 'unconfirmed'}`,
            '\nThank you for your business!'
        ].filter(Boolean).join('\n'), who.mentions);
    }
    if (low === 'link') {
        const num = String(settings?.ownerNumber || '').replace(/\D/g, '');
        if (!num) return send('❌ Owner number is not set in settings.');
        return send(`🔗 *${bizName(s)} order link*\nhttps://wa.me/${num}?text=${encodeURIComponent(`Hello ${bizName(s)}, I would like to order`)} \nShare it on your Page/status — customers tap and chat with the assistant.`);
    }
    if (low === 'profile') {
        await sendBusinessMenu(sock, chatId, message, s, `${menuText(s)}\n\n👆 That is what customers see.`, deps);
        return true;
    }
    return send(HELP(prefix));
}

module.exports = { plain, invoiceCommand, myBookingsCommand, cancelBookingCommand, startBookingReminders, placeBooking, handleBusinessSetupSelection, handleSetupImportLink, sendSetupMenu, setupProgress, customerIdentity, businessCommand, handleBusinessMessage, handleBusinessCall, readState, writeState, isOpenNow, assistantActive, catalogueText, faqText, menuText, sendBusinessMenu, BUSINESS_OPTIONS, handleBusinessImportSelection, sendImportSelector, draftText, businessLinks, linksText, greetingText, availabilityText, directAnswer, nextOpening, zonedNow, PAYMENT_NETWORKS, configuredNetworks, paymentInstructions, paymentOptionsText, handlePaymentSelection, sendPaymentSelector };
