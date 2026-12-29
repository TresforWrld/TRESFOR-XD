/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/vcf.js
 * Description : Exports group participants into a downloadable .vcf (vCard)
 *               file with profile names and photos, persistent contact
 *               name caching, preview list before saving, export batch
 *               tracking, and cleanup/delete support for previously
 *               generated vCard contact lists.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const settings = require('../settings');
const { formatCatTime } = require('../lib/time');
let contactStore = null;
try { contactStore = require('../lib/lightweight_store'); } catch (_) {}

const CONTACTS_CACHE_PATH = path.join(__dirname, '../data/vcf_contacts.json');
const PHOTO_FETCH_TIMEOUT_MS = 8000;
const PHOTO_DOWNLOAD_TIMEOUT_MS = 6000;
const PHOTO_MAX_DOWNLOAD_BYTES = 3 * 1024 * 1024;
const PHOTO_MAX_EMBED_BYTES = 256 * 1024;
const PHOTO_CONCURRENCY = 5;

function sanitizeVcardValue(val) {
    return String(val || '')
        .replace(/[\r\n]+/g, ' ')
        .trim();
}

// vCard 3.0 text escaping (RFC 2426): backslash, semicolon, comma, newline.
function escapeVcardText(val) {
    return String(val || '')
        .replace(/\\/g, '\\\\')
        .replace(/\r\n|\r|\n/g, '\\n')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .trim();
}

// Fold long lines at 75 octets (continuation lines start with one space),
// never splitting a multi-byte UTF-8 character.
function foldVcardLine(line) {
    const buf = Buffer.from(String(line), 'utf8');
    if (buf.length <= 75) return String(line);
    const parts = [];
    let start = 0;
    let limit = 75;
    while (start < buf.length) {
        let end = Math.min(start + limit, buf.length);
        while (end > start && end < buf.length && (buf[end] & 0xc0) === 0x80) end--;
        parts.push(buf.slice(start, end).toString('utf8'));
        start = end;
        limit = 74; // continuation lines carry a leading space
    }
    return parts.join('\r\n ');
}

// Stable identity for one phone number across every export, so importing a
// newer .vcf updates the existing contact (new profile name wins) instead
// of creating a duplicate. Same number -> same UID, forever.
function contactUid(digits) {
    return `urn:tresfor-xd:contact:+${digits}`;
}

function buildVcard({ digits, intlPhone, contactName, photo }, revIso) {
    const displayName = contactName || intlPhone;
    const words = displayName.split(/\s+/).filter(Boolean);
    const family = words.length > 1 ? words[words.length - 1] : displayName;
    const given = words.length > 1 ? words.slice(0, -1).join(' ') : '';
    const lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `UID:${contactUid(digits)}`,
        `FN:${escapeVcardText(displayName)}`,
        `N:${escapeVcardText(family)};${escapeVcardText(given)};;;`,
        `TEL;TYPE=CELL,VOICE:${intlPhone}`
    ];
    const photoBase64 = String(photo?.base64 || '').replace(/\s+/g, '');
    const photoType = String(photo?.type || 'JPEG').toUpperCase().replace(/[^A-Z]/g, '') || 'JPEG';
    if (photoBase64) {
        lines.push(`PHOTO;ENCODING=b;TYPE=${photoType}:${photoBase64}`);
    }
    lines.push(`REV:${revIso}`, 'END:VCARD');
    return lines.map(foldVcardLine).join('\r\n');
}

function extractDigits(raw) {
    return String(raw || '').split('@')[0].split(':')[0].replace(/\D+/g, '');
}

function formatInternationalPhone(jidOrPhone) {
    const digits = extractDigits(jidOrPhone);
    return digits ? `+${digits}` : '';
}

function normalizePhotoJid(raw) {
    const value = String(raw || '').trim();
    if (!value) return '';
    if (value.includes('@')) return value.replace(/:\d+@/, '@');
    const digits = extractDigits(value);
    return digits ? `${digits}@s.whatsapp.net` : '';
}

function photoJidCandidates(participant, digits) {
    const raw = [
        digits ? `${digits}@s.whatsapp.net` : '',
        participant?.phoneNumber,
        participant?.jid,
        participant?.id,
        participant?.lid
    ];
    return [...new Set(raw.map(normalizePhotoJid).filter(Boolean))];
}

function withTimeout(promise, timeoutMs) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    });
    return Promise.race([Promise.resolve(promise), timeout])
        .finally(() => clearTimeout(timer));
}

function detectPhotoType(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) return '';
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'JPEG';
    if (buffer.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'PNG';
    return '';
}

async function processProfilePhoto(buffer) {
    if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > PHOTO_MAX_DOWNLOAD_BYTES) {
        return null;
    }

    // Prefer a compact contact-sized JPEG. Sharp is already a project
    // dependency, but load it lazily so a missing native binary can never
    // stop the VCF command itself from loading.
    try {
        const sharp = require('sharp');
        const resized = await sharp(buffer, { failOn: 'none' })
            .rotate()
            .resize(320, 320, { fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: 82, mozjpeg: true })
            .toBuffer();
        if (resized.length && resized.length <= PHOTO_MAX_EMBED_BYTES) {
            return { base64: resized.toString('base64'), type: 'JPEG', bytes: resized.length };
        }
    } catch (_) {}

    const type = detectPhotoType(buffer);
    if (type && buffer.length <= PHOTO_MAX_EMBED_BYTES) {
        return { base64: buffer.toString('base64'), type, bytes: buffer.length };
    }
    return null;
}

async function downloadProfilePhoto(url, deps = {}) {
    if (typeof deps.httpGet === 'function') {
        const result = await deps.httpGet(url, {
            responseType: 'arraybuffer',
            timeout: PHOTO_DOWNLOAD_TIMEOUT_MS,
            maxContentLength: PHOTO_MAX_DOWNLOAD_BYTES,
            maxBodyLength: PHOTO_MAX_DOWNLOAD_BYTES
        });
        return Buffer.from(result?.data || result || []);
    }

    const axios = require('axios');
    const response = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: PHOTO_DOWNLOAD_TIMEOUT_MS,
        maxContentLength: PHOTO_MAX_DOWNLOAD_BYTES,
        maxBodyLength: PHOTO_MAX_DOWNLOAD_BYTES,
        maxRedirects: 3,
        validateStatus: (status) => status === 200
    });
    return Buffer.from(response.data || []);
}

async function fetchProfilePhoto(sock, entry, deps = {}) {
    if (typeof sock?.profilePictureUrl !== 'function') return null;
    const candidates = Array.isArray(entry?.photoJids) && entry.photoJids.length
        ? entry.photoJids
        : photoJidCandidates(entry, entry?.digits);
    const processPhoto = typeof deps.processPhoto === 'function'
        ? deps.processPhoto
        : processProfilePhoto;

    for (const jid of candidates) {
        try {
            const url = await withTimeout(
                sock.profilePictureUrl(jid, 'image'),
                deps.timeoutMs || PHOTO_FETCH_TIMEOUT_MS
            );
            if (!url || typeof url !== 'string') continue;
            const buffer = await withTimeout(
                downloadProfilePhoto(url, deps),
                deps.timeoutMs || PHOTO_FETCH_TIMEOUT_MS
            );
            const photo = await processPhoto(buffer);
            if (photo?.base64) return photo;
        } catch (_) {
            // Privacy-hidden, missing, timed-out, or oversized photos are
            // skipped; the contact itself must still export normally.
        }
    }
    return null;
}

async function attachProfilePhotos(sock, entries, deps = {}) {
    let nextIndex = 0;
    let photoCount = 0;
    const workerCount = Math.min(PHOTO_CONCURRENCY, entries.length);

    async function worker() {
        while (nextIndex < entries.length) {
            const entry = entries[nextIndex++];
            const photo = await fetchProfilePhoto(sock, entry, deps);
            if (photo) {
                entry.photo = photo;
                photoCount++;
            }
        }
    }

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return photoCount;
}

function ensureCacheDir() {
    const dir = path.dirname(CONTACTS_CACHE_PATH);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

function loadNameCache() {
    try {
        if (!fs.existsSync(CONTACTS_CACHE_PATH)) {
            return { byDigits: {}, byJid: {}, exportedLists: {} };
        }
        const parsed = JSON.parse(fs.readFileSync(CONTACTS_CACHE_PATH, 'utf8'));
        return {
            byDigits: parsed?.byDigits && typeof parsed.byDigits === 'object' ? parsed.byDigits : {},
            byJid: parsed?.byJid && typeof parsed.byJid === 'object' ? parsed.byJid : {},
            exportedLists: parsed?.exportedLists && typeof parsed.exportedLists === 'object' ? parsed.exportedLists : {}
        };
    } catch (_) {
        return { byDigits: {}, byJid: {}, exportedLists: {} };
    }
}

function saveNameCache(cache) {
    try {
        ensureCacheDir();
        fs.writeFileSync(CONTACTS_CACHE_PATH, JSON.stringify(cache, null, 2), 'utf8');
    } catch (err) {
        console.error('[VCF] Failed saving contact cache:', err?.message || err);
    }
}

function isPhoneLikeName(name, digits) {
    const cleaned = String(name || '').replace(/\D+/g, '');
    if (!cleaned) return false;
    return digits && cleaned === digits;
}

// Call this from main.js on incoming messages or contact updates to cache profile names
function recordContactName(sock, source) {
    try {
        if (!source) return;
        const cache = loadNameCache();
        let changed = false;

        const rawName = sanitizeVcardValue(
            source?.pushName ||
            source?.notify ||
            source?.verifiedName ||
            source?.verifiedBizName ||
            source?.name ||
            source?.username ||
            ''
        );

        const candidateJids = [
            source?.key?.participant,
            source?.key?.participantAlt,
            source?.key?.remoteJidAlt,
            source?.participant,
            source?.sender,
            source?.id,
            source?.jid,
            source?.phoneNumber,
            !String(source?.key?.remoteJid || '').endsWith('@g.us') ? source?.key?.remoteJid : ''
        ].filter(Boolean);

        for (const jid of candidateJids) {
            const digits = extractDigits(jid);
            if (rawName && !isPhoneLikeName(rawName, digits)) {
                if (cache.byJid[jid] !== rawName) {
                    cache.byJid[jid] = rawName;
                    changed = true;
                }
                const isLid = String(jid).endsWith('@lid');
                if (!isLid && digits && digits.length >= 6 && digits.length <= 15 && cache.byDigits[digits] !== rawName) {
                    cache.byDigits[digits] = rawName;
                    changed = true;
                }
            }
        }

        if (changed) {
            saveNameCache(cache);
        }
    } catch (_) {}
}

async function resolvePhoneDigits(sock, participant) {
    const directCandidates = [
        participant?.phoneNumber,
        participant?.jid,
        participant?.id
    ];

    for (const candidate of directCandidates) {
        const str = String(candidate || '');
        if (!str) continue;
        if (!str.endsWith('@lid')) {
            const digits = extractDigits(str);
            if (digits.length >= 6) return digits;
        }
    }

    const lidJid = [participant?.lid, participant?.id].find((v) => String(v || '').endsWith('@lid'));
    if (lidJid && sock?.signalRepository?.lidMapping?.getPNForLID) {
        try {
            const pn = await sock.signalRepository.lidMapping.getPNForLID(lidJid);
            const digits = extractDigits(pn);
            if (digits.length >= 6) return digits;
        } catch (_) {}
    }

    const fallbackDigits = extractDigits(participant?.id || '');
    return fallbackDigits.length >= 6 ? fallbackDigits : '';
}

async function lookupContactName(sock, participant, digits, cache) {
    const directName = sanitizeVcardValue(
        participant?.notify ||
        participant?.verifiedName ||
        participant?.name ||
        participant?.pushName ||
        participant?.username ||
        ''
    );
    if (directName && !isPhoneLikeName(directName, digits)) {
        return directName;
    }

    const candidateKeys = [
        participant?.id,
        participant?.jid,
        participant?.lid,
        participant?.phoneNumber,
        digits ? `${digits}@s.whatsapp.net` : '',
        digits ? `${digits}@lid` : ''
    ].filter(Boolean);

    const stores = [sock?.contacts, sock?.store?.contacts, contactStore?.contacts].filter(Boolean);
    for (const store of stores) {
        for (const key of candidateKeys) {
            const entry = typeof store.get === 'function' ? store.get(key) : store[key];
            const cachedName = sanitizeVcardValue(
                entry?.name || entry?.notify || entry?.verifiedName || entry?.pushName || ''
            );
            if (cachedName && !isPhoneLikeName(cachedName, digits)) {
                return cachedName;
            }
        }
    }

    // Baileys contact store via getName (returns a formatted number when
    // the name is unknown; phone-like results are rejected).
    if (typeof sock?.getName === 'function') {
        for (const key of candidateKeys) {
            try {
                const got = sanitizeVcardValue(await sock.getName(key));
                if (got && !isPhoneLikeName(got, digits) && !/^\+?[\d\s()-]+$/.test(got)) {
                    return got;
                }
            } catch (_) {}
        }
    }

    if (digits && cache.byDigits[digits]) {
        return sanitizeVcardValue(cache.byDigits[digits]);
    }
    for (const key of candidateKeys) {
        if (cache.byJid[key]) {
            return sanitizeVcardValue(cache.byJid[key]);
        }
    }

    return '';
}

async function buildGroupContacts(sock, chatId, cache) {
    const metadata = await sock.groupMetadata(chatId);
    const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];
    const groupName = sanitizeVcardValue(metadata?.subject || 'Group');
    const entries = [];
    const seenDigits = new Set();
    let cacheUpdated = false;

    for (let i = 0; i < participants.length; i++) {
        const p = participants[i];
        const digits = await resolvePhoneDigits(sock, p);
        if (!digits || seenDigits.has(digits)) continue;
        seenDigits.add(digits);

        const intlPhone = formatInternationalPhone(digits);
        const contactName = await lookupContactName(sock, p, digits, cache);

        if (contactName && cache.byDigits[digits] !== contactName) {
            cache.byDigits[digits] = contactName;
            cacheUpdated = true;
        }

        const displayLabel = contactName || intlPhone;
        entries.push({
            digits,
            intlPhone,
            contactName,
            hasName: Boolean(contactName),
            displayLabel,
            photoJids: photoJidCandidates(p, digits)
        });
    }

    return { groupName, entries, cacheUpdated };
}

function getSubcommand(message) {
    const raw =
        message?.message?.conversation ||
        message?.message?.extendedTextMessage?.text ||
        message?.message?.imageMessage?.caption ||
        message?.message?.videoMessage?.caption ||
        '';
    const parts = String(raw).trim().split(/\s+/);
    return String(parts[1] || '').toLowerCase();
}

async function handlePreview(sock, chatId, message, brand, prefix) {
    const cache = loadNameCache();
    const { groupName, entries, cacheUpdated } = await buildGroupContacts(sock, chatId, cache);
    if (cacheUpdated) saveNameCache(cache);

    if (!entries.length) {
        await sock.sendMessage(
            chatId,
            { text: '⚠️ Could not extract phone numbers from group participants.' },
            { quoted: message }
        );
        return;
    }

    const namedCount = entries.filter((e) => e.hasName).length;
    const maxPreview = 40;
    const shown = entries.slice(0, maxPreview).map((item, idx) => {
        return item.hasName
            ? `${idx + 1}. ${item.contactName} (${item.intlPhone})`
            : `${idx + 1}. ${item.intlPhone}`;
    });

    if (entries.length > maxPreview) {
        shown.push(`...and ${entries.length - maxPreview} more contact(s).`);
    }

    const previewText = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 👁️ 𝐕𝐂𝐅 𝐂𝐎𝐍𝐓𝐀𝐂𝐓 𝐏𝐑𝐄𝐕𝐈𝐄𝐖
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐆𝐫𝐨𝐮𝐩     : ${groupName}
✩ 𝐓𝐨𝐭𝐚𝐥     : ${entries.length} (${namedCount} named, ${entries.length - namedCount} number-only)
✩ 𝐏𝐡𝐨𝐭𝐨𝐬    : Visible profile photos are embedded during export.
✩ 𝐍𝐞𝐱𝐭      : Run *${prefix}vcf* to generate & download the .vcf file.

${shown.join('\n')}

🚘 ❄️🌹${brand}🌹❄️
`.trim();

    await sock.sendMessage(chatId, { text: previewText }, { quoted: message });
}

async function handleDeleteExistingVcardList(sock, chatId, message, brand, prefix) {
    const cache = loadNameCache();
    const savedList = cache.exportedLists?.[chatId];

    if (!savedList || !Array.isArray(savedList.digits) || !savedList.digits.length) {
        await sock.sendMessage(
            chatId,
            {
                text: `⚠️ No previously generated vCard contact list found for this group.\n\nUse *${prefix}vcf preview* first or *${prefix}vcf* to create one.`
            },
            { quoted: message }
        );
        return;
    }

    let removedCacheCount = 0;
    let socketRemovedCount = 0;

    for (const digits of savedList.digits) {
        const cleanDigits = extractDigits(digits);
        if (!cleanDigits) continue;

        if (cache.byDigits[cleanDigits]) {
            delete cache.byDigits[cleanDigits];
            removedCacheCount++;
        }

        const jid = `${cleanDigits}@s.whatsapp.net`;
        if (cache.byJid[jid]) {
            delete cache.byJid[jid];
        }

        if (typeof sock?.removeContact === 'function') {
            try {
                await sock.removeContact(jid);
                socketRemovedCount++;
            } catch (_) {}
        }
    }

    delete cache.exportedLists[chatId];
    saveNameCache(cache);

    const text = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🗑️ 𝐕𝐂𝐀𝐑𝐃 𝐋𝐈𝐒𝐓 𝐑𝐄𝐌𝐎𝐕𝐄𝐃
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐆𝐫𝐨𝐮𝐩        : ${savedList.groupName || 'Group'}
✩ 𝐋𝐢𝐬𝐭 𝐒𝐢𝐳𝐞   : ${savedList.digits.length} contact(s)
✩ 𝐂𝐚𝐜𝐡𝐞 𝐂𝐥𝐞𝐚𝐫𝐞𝐝 : ${removedCacheCount} entry(ies)
✩ 𝐒𝐨𝐜𝐤𝐞𝐭 𝐃𝐞𝐥𝐬 : ${socketRemovedCount}
✩ 𝐍𝐨𝐭𝐞        : If already imported onto your phone's address book, delete the "${savedList.groupName || 'Group'}" batch inside your phone's Contacts app.

🚘 ❄️🌹${brand}🌹❄️
`.trim();

    await sock.sendMessage(chatId, { text }, { quoted: message });
}

async function vcfCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const prefix = settings?.prefix || '.';

        if (!chatId.endsWith('@g.us')) {
            await sock.sendMessage(
                chatId,
                {
                    text: '❌ This command can only be used inside a group chat.\n\nBrought to you by ANICADE Tech'
                },
                { quoted: message }
            );
            return;
        }

        const subcmd = getSubcommand(message);

        if (subcmd === 'preview' || subcmd === 'list' || subcmd === 'view') {
            await handlePreview(sock, chatId, message, brand, prefix);
            return;
        }

        if (subcmd === 'delete' || subcmd === 'del' || subcmd === 'remove' || subcmd === 'clear') {
            await handleDeleteExistingVcardList(sock, chatId, message, brand, prefix);
            return;
        }

        const cache = loadNameCache();
        const { groupName, entries, cacheUpdated } = await buildGroupContacts(sock, chatId, cache);

        if (!entries.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: '⚠️ Could not extract phone numbers from group participants.'
                },
                { quoted: message }
            );
            return;
        }

        const photoCount = await attachProfilePhotos(sock, entries);
        const vcards = [];
        let namedCount = 0;
        const revIso = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

        for (const item of entries) {
            if (item.hasName) namedCount++;

            vcards.push(buildVcard(item, revIso));
        }

        const previousBatch = cache.exportedLists?.[chatId];
        cache.exportedLists[chatId] = {
            groupName,
            digits: entries.map((e) => e.digits),
            updatedAt: new Date().toISOString()
        };
        saveNameCache(cache);
        if (cacheUpdated) {
            // Already saved above with exportedLists
        }

        const vcfContent = vcards.join('\r\n') + '\r\n';
        const vcfBuffer = Buffer.from(vcfContent, 'utf8');
        const safeFileName = `${groupName.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'group'}_contacts.vcf`;

        const caption = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 📇 𝐆𝐑𝐎𝐔𝐏 𝐂𝐎𝐍𝐓𝐀𝐂𝐓𝐒 (.𝐕𝐂𝐅)
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐆𝐫𝐨𝐮𝐩     : ${groupName}
✩ 𝐂𝐨𝐧𝐭𝐚𝐜𝐭𝐬  : ${entries.length} (${namedCount} named, ${entries.length - namedCount} number-only)
✩ 𝐏𝐡𝐨𝐭𝐨𝐬    : ${photoCount}/${entries.length} profile photos embedded
✩ 𝐅𝐢𝐥𝐞      : ${safeFileName}
✩ 𝐓𝐢𝐦𝐞      : ${formatCatTime()}
✩ 𝐔𝐩𝐝𝐚𝐭𝐞𝐬   : Re-importing updates names and photos for numbers already saved.
✩ 𝐏𝐫𝐞𝐯𝐢𝐞𝐰   : ${prefix}vcf preview
✩ 𝐃𝐞𝐥𝐞𝐭𝐞    : ${prefix}vcf delete
${previousBatch ? '✩ 𝐔𝐩𝐝𝐚𝐭𝐞    : Replaced previous vCard batch record for this group.' : ''}

✩ Brought to you by ANICADE Tech

🚘 ❄️🌹${brand}🌹❄️
`.trim();

        await sock.sendMessage(
            chatId,
            {
                document: vcfBuffer,
                mimetype: 'text/vcard',
                fileName: safeFileName,
                caption
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[VCF] Error creating VCF file:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: '❌ Failed to generate group .vcf contacts file.' },
            { quoted: message }
        );
    }
}

module.exports = vcfCommand;
module.exports.recordContactName = recordContactName;
module.exports.buildVcard = buildVcard;
module.exports.contactUid = contactUid;
module.exports.attachProfilePhotos = attachProfilePhotos;
module.exports.fetchProfilePhoto = fetchProfilePhoto;
module.exports.processProfilePhoto = processProfilePhoto;
