/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/vcf.js
 * Description : Exports group participants into a downloadable .vcf (vCard)
 *               file with persistent contact name caching, live updates on
 *               re-run, and automatic fallback to raw phone number when no
 *               public profile name is available.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

const CONTACTS_CACHE_PATH = path.join(__dirname, '../data/vcf_contacts.json');

function sanitizeVcardValue(val) {
    return String(val || '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/[;\\]/g, '')
        .trim();
}

function extractDigits(raw) {
    return String(raw || '').split('@')[0].split(':')[0].replace(/\D+/g, '');
}

function formatInternationalPhone(jidOrPhone) {
    const digits = extractDigits(jidOrPhone);
    return digits ? `+${digits}` : '';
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
            return { byDigits: {}, byJid: {} };
        }
        const parsed = JSON.parse(fs.readFileSync(CONTACTS_CACHE_PATH, 'utf8'));
        return {
            byDigits: parsed?.byDigits && typeof parsed.byDigits === 'object' ? parsed.byDigits : {},
            byJid: parsed?.byJid && typeof parsed.byJid === 'object' ? parsed.byJid : {}
        };
    } catch (_) {
        return { byDigits: {}, byJid: {} };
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
                if (digits && digits.length >= 6 && cache.byDigits[digits] !== rawName) {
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

function lookupContactName(sock, participant, digits, cache) {
    // 1. Direct participant profile/display name if provided by WhatsApp metadata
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

    // 2. Socket contact stores synced by Baileys
    const candidateKeys = [
        participant?.id,
        participant?.jid,
        participant?.lid,
        participant?.phoneNumber,
        digits ? `${digits}@s.whatsapp.net` : '',
        digits ? `${digits}@lid` : ''
    ].filter(Boolean);

    const stores = [sock?.contacts, sock?.store?.contacts].filter(Boolean);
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

    // 3. Persistent local cache saved from past messages/updates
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

async function vcfCommand(sock, chatId, message) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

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

        const metadata = await sock.groupMetadata(chatId);
        const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];
        const groupName = sanitizeVcardValue(metadata?.subject || 'Group');

        if (!participants.length) {
            await sock.sendMessage(
                chatId,
                { text: '❌ No participants found in this group.' },
                { quoted: message }
            );
            return;
        }

        const cache = loadNameCache();
        let cacheUpdated = false;
        const vcards = [];
        let namedCount = 0;
        let savedCount = 0;

        for (let i = 0; i < participants.length; i++) {
            const p = participants[i];
            const digits = await resolvePhoneDigits(sock, p);
            if (!digits) continue;

            const intlPhone = formatInternationalPhone(digits);
            const contactName = lookupContactName(sock, p, digits, cache);

            if (contactName) {
                namedCount++;
                if (cache.byDigits[digits] !== contactName) {
                    cache.byDigits[digits] = contactName;
                    cacheUpdated = true;
                }
            }

            // Use profile/contact name if set; otherwise save the phone number as-is
            const displayLabel = contactName || intlPhone;

            const card = [
                'BEGIN:VCARD',
                'VERSION:3.0',
                `FN:${displayLabel}`,
                `N:${displayLabel};;;;`,
                `TEL;TYPE=CELL,VOICE,WA:${intlPhone}`,
                'END:VCARD'
            ].join('\r\n');

            vcards.push(card);
            savedCount++;
        }

        if (cacheUpdated) {
            saveNameCache(cache);
        }

        if (!vcards.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: '⚠️ Could not extract phone numbers from group participants.'
                },
                { quoted: message }
            );
            return;
        }

        const vcfContent = vcards.join('\r\n');
        const vcfBuffer = Buffer.from(vcfContent, 'utf8');
        const safeFileName = `${groupName.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'group'}_contacts.vcf`;

        const caption = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 📇 𝐆𝐑𝐎𝐔𝐏 𝐂𝐎𝐍𝐓𝐀𝐂𝐓𝐒 (.𝐕𝐂𝐅)
┗━━━━━━━━━━━━━❥❥❥

✩ 𝐆𝐫𝐨𝐮𝐩     : ${groupName}
✩ 𝐂𝐨𝐧𝐭𝐚𝐜𝐭𝐬  : ${savedCount} (${namedCount} named, ${savedCount - namedCount} number-only)
✩ 𝐅𝐢𝐥𝐞      : ${safeFileName}
✩ 𝐓𝐢𝐦𝐞      : ${formatCatTime()}
✩ 𝐓𝐢𝐩       : Tap the .vcf file to import or update contacts on your phone & WhatsApp.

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
