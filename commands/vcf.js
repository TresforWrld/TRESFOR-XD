/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/vcf.js
 * Description : Exports all group participants with names and phone numbers
 *               into a downloadable .vcf (vCard) file for easy saving.
 * ============================================================================ */

const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

function sanitizeVcardValue(val) {
    return String(val || '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/[;\\]/g, '')
        .trim();
}

function formatInternationalPhone(jidOrPhone) {
    const digits = String(jidOrPhone || '').split('@')[0].replace(/\D+/g, '');
    return digits ? `+${digits}` : '';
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

        const vcards = [];
        let savedCount = 0;

        for (let i = 0; i < participants.length; i++) {
            const p = participants[i];
            const rawId = p?.phoneNumber || p?.id || '';
            const digits = String(rawId).split('@')[0].replace(/\D+/g, '');
            if (!digits || digits.length < 6) continue;

            // Skip @lid internal IDs that don't represent real dialable phone numbers
            if (String(p?.id || '').endsWith('@lid') && !p?.phoneNumber) continue;

            const intlPhone = formatInternationalPhone(digits);
            const pushName = sanitizeVcardValue(p?.notify || p?.name || `Member ${i + 1}`);
            const fullName = sanitizeVcardValue(`${pushName} (${groupName})`);

            const card = [
                'BEGIN:VCARD',
                'VERSION:3.0',
                `FN:${fullName}`,
                `N:${fullName};;;;`,
                `ORG:${groupName}`,
                `TEL;TYPE=CELL,VOICE,WA:${intlPhone}`,
                'END:VCARD'
            ].join('\r\n');

            vcards.push(card);
            savedCount++;
        }

        if (!vcards.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: '⚠️ Could not extract phone numbers from group participants (some accounts may use hidden LIDs).'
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
✩ 𝐂𝐨𝐧𝐭𝐚𝐜𝐭𝐬  : ${savedCount}
✩ 𝐅𝐢𝐥𝐞      : ${safeFileName}
✩ 𝐓𝐢𝐦𝐞      : ${formatCatTime()}
✩ 𝐓𝐢𝐩       : Tap the .vcf file to import all contacts to your phone & WhatsApp.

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
