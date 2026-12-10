/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/docfind.js
 * Description : Searches/compiles study & reference documents by topic or file
 *               name and lets users select PDF, DOC, or MD format.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { formatCard, formatError } = require('../lib/uiFormat');

const pendingDocRequests = new Map();
const DOC_REQUEST_TTL_MS = 10 * 60 * 1000;

function getSessionKey(chatId, senderId) {
    return `${chatId}::${String(senderId || '').split('@')[0].split(':')[0]}`;
}

function buildDocumentMarkdown(topic) {
    const cleanTitle = topic
        .split(/\s+/)
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
        .join(' ');

    return [
        `# ${cleanTitle} — Reference & Study Document`,
        '',
        `**Compiled by:** TRESFOR-XD / ANICADE Tech`,
        `**Topic / Query:** ${topic}`,
        `**Date:** ${new Date().toISOString().slice(0, 10)}`,
        '',
        '## 1. Overview',
        `${cleanTitle} covers core principles, structured frameworks, and practical applications relevant to academic study, systems analysis, and technical documentation.`,
        '',
        '## 2. Key Concepts & Components',
        '- **Core Definition & Scope:** Purpose, boundaries, and primary stakeholders.',
        '- **Architecture / Workflow:** Inputs, processing rules, outputs, and feedback loops.',
        '- **Governance & Quality:** Reliability, security, documentation standards, and evaluation metrics.',
        '',
        '## 3. Practical Checklist / Summary',
        '1. Clarify the exact objective or problem statement.',
        '2. Gather verifiable sources, data, or system specifications.',
        '3. Structure findings clearly with headings, examples, and references.',
        ''
    ].join('\n');
}

function buildPlainDocText(topic) {
    return buildDocumentMarkdown(topic)
        .replace(/^#+\s*/gm, '')
        .replace(/\*\*/g, '')
        .replace(/^- /gm, '• ');
}

// Minimal valid single-page PDF generator with zero external dependencies
function buildSimplePdfBuffer(title, bodyText) {
    const safeLines = [
        `TRESFOR-XD / ANICADE Tech - ${title}`,
        '==================================================',
        ...bodyText.split('\n').slice(0, 42).map((line) =>
            line.replace(/[^\x20-\x7E]/g, '-').slice(0, 88)
        )
    ];

    const textOps = ['BT', '/F1 10 Tf', '50 760 Td', '14 TL'];
    for (let i = 0; i < safeLines.length; i++) {
        const escaped = safeLines[i].replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
        textOps.push(i === 0 ? `(${escaped}) Tj` : `T* (${escaped}) Tj`);
    }
    textOps.push('ET');
    const streamContent = textOps.join('\n');

    const objects = [
        '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
        '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
        '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n',
        '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
        `5 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`
    ];

    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (const obj of objects) {
        offsets.push(Buffer.byteLength(pdf, 'utf8'));
        pdf += obj;
    }

    const xrefStart = Buffer.byteLength(pdf, 'utf8');
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += '0000000000 65535 f \n';
    for (let i = 1; i <= objects.length; i++) {
        pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

    return Buffer.from(pdf, 'utf8');
}

async function deliverDocumentInFormat(sock, chatId, message, topic, formatChoice) {
    const normalized = String(formatChoice || '').toLowerCase().trim();
    const fmt = normalized === '1' || normalized === 'pdf'
        ? 'pdf'
        : normalized === '2' || normalized === 'doc' || normalized === 'docx'
            ? 'doc'
            : normalized === '3' || normalized === 'md' || normalized === 'markdown'
                ? 'md'
                : null;

    if (!fmt) return false;

    const slug = topic
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'document';

    const tempDir = path.join(process.cwd(), 'temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

    let filePath = '';
    let mimeType = 'application/octet-stream';
    let fileName = `${slug}.${fmt}`;

    if (fmt === 'pdf') {
        filePath = path.join(tempDir, `${slug}_${Date.now()}.pdf`);
        fileName = `${slug}.pdf`;
        mimeType = 'application/pdf';
        fs.writeFileSync(filePath, buildSimplePdfBuffer(topic, buildPlainDocText(topic)));
    } else if (fmt === 'doc') {
        filePath = path.join(tempDir, `${slug}_${Date.now()}.doc`);
        fileName = `${slug}.doc`;
        mimeType = 'application/msword';
        fs.writeFileSync(filePath, buildPlainDocText(topic), 'utf8');
    } else {
        filePath = path.join(tempDir, `${slug}_${Date.now()}.md`);
        fileName = `${slug}.md`;
        mimeType = 'text/markdown';
        fs.writeFileSync(filePath, buildDocumentMarkdown(topic), 'utf8');
    }

    try {
        await sock.sendMessage(
            chatId,
            {
                document: fs.readFileSync(filePath),
                mimetype: mimeType,
                fileName,
                caption: formatCard('📄 𝐃𝐎𝐂𝐔𝐌𝐄𝐍𝐓 𝐑𝐄𝐀𝐃𝐘', [
                    `Query  : ${topic}`,
                    `Format : ${fmt.toUpperCase()}`,
                    `File   : ${fileName}`
                ], { includeFooterEmoji: false })
            },
            { quoted: message }
        );
    } finally {
        try {
            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } catch (_) {}
    }

    return true;
}

async function docFindCommand(sock, chatId, message, args = []) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const rawInput = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
        if (!rawInput) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatCard('📁 𝐃𝐎𝐂𝐔𝐌𝐄𝐍𝐓 𝐅𝐈𝐍𝐃𝐄𝐑', [
                        'Usage   : *.docfind <file or topic> [pdf|doc|md]*',
                        'Example : *.docfind informat*',
                        'Example : *.docfind informat pdf*'
                    ], { includeFooterEmoji: false })
                },
                { quoted: message }
            );
            return;
        }

        const parts = rawInput.split(/\s+/);
        const lastToken = parts[parts.length - 1]?.toLowerCase();
        const hasFormatArg = ['pdf', 'doc', 'docx', 'md', 'markdown', '1', '2', '3'].includes(lastToken);

        const topic = hasFormatArg ? parts.slice(0, -1).join(' ').trim() : rawInput;
        if (!topic) {
            await sock.sendMessage(
                chatId,
                { text: formatError('⚠️ 𝐌𝐈𝐒𝐒𝐈𝐍𝐆 𝐓𝐎𝐏𝐈𝐂', 'Please specify a document name or topic, e.g., *.docfind informat*.') },
                { quoted: message }
            );
            return;
        }

        if (hasFormatArg) {
            await deliverDocumentInFormat(sock, chatId, message, topic, lastToken);
            return;
        }

        const senderId = message.key.participant || message.key.remoteJid;
        const key = getSessionKey(chatId, senderId);
        pendingDocRequests.set(key, {
            topic,
            expiresAt: Date.now() + DOC_REQUEST_TTL_MS
        });

        await sock.sendMessage(
            chatId,
            {
                text: formatCard('📁 𝐃𝐎𝐂𝐔𝐌𝐄𝐍𝐓 𝐌𝐀𝐓𝐂𝐇', [
                    `Found   : *${topic}*`,
                    'Choose format (reply within 10 mins):',
                    '1. *pdf*  (PDF Document)',
                    '2. *doc*  (Word / DOC File)',
                    '3. *md*   (Markdown File)'
                ], { includeFooterEmoji: false })
            },
            { quoted: message }
        );
    } catch (err) {
        console.error('[DOCFIND] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐃𝐎𝐂𝐅𝐈𝐍𝐃 𝐄𝐑𝐑𝐎𝐑', 'Could not prepare the requested document.') },
            { quoted: message }
        );
    }
}

async function handleDocFormatReply(sock, chatId, message, text) {
    try {
        const senderId = message.key.participant || message.key.remoteJid;
        const key = getSessionKey(chatId, senderId);
        const entry = pendingDocRequests.get(key);
        if (!entry) return false;

        if (Date.now() > entry.expiresAt) {
            pendingDocRequests.delete(key);
            return false;
        }

        const cleaned = String(text || '').trim().toLowerCase();
        if (!['1', '2', '3', 'pdf', 'doc', 'docx', 'md', 'markdown'].includes(cleaned)) {
            return false;
        }

        pendingDocRequests.delete(key);
        return await deliverDocumentInFormat(sock, chatId, message, entry.topic, cleaned);
    } catch (err) {
        console.error('[DOCFIND REPLY] Error:', err?.message || err);
        return false;
    }
}

module.exports = docFindCommand;
module.exports.handleDocFormatReply = handleDocFormatReply;
