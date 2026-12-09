/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/uiFormat.js
 * Description : Centralized message and error formatter so commands, cards,
 *               and error notices share a consistent TRESFOR-XD layout.
 * ============================================================================ */

const settings = require('../settings');

function getBrandName() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatCard(tag = '✨ 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃', lines = [], options = {}) {
    const brand = getBrandName();
    const includeFooterEmoji = options.includeFooterEmoji !== false;
    const footerEmoji = options.footerEmoji || '🚘';
    const body = (Array.isArray(lines) ? lines : [String(lines || '')])
        .map((line) => (line === '' ? '' : `✩ ${line}`))
        .join('\n');

    const parts = [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ ❄️🌹${brand}🌹❄️`,
        `┃ ${tag}`,
        '┗━━━━━━━━━━━━━❥❥❥'
    ];

    if (body) {
        parts.push('', body);
    }

    parts.push(
        '',
        '━━━━━━━━━━━━━━━━━━━━',
        '',
        '✩ Brought to you by ANICADE Tech'
    );

    if (includeFooterEmoji) {
        parts.push('', `${footerEmoji} ❄️🌹${brand}🌹❄️`);
    } else {
        parts.push('', `❄️🌹${brand}🌹❄️`);
    }

    return parts.join('\n').trim();
}

function formatError(titleOrMessage, detail = '', options = {}) {
    const hasDetail = Boolean(detail);
    const header = hasDetail ? titleOrMessage : '⚠️ 𝐂𝐎𝐌𝐌𝐀𝐍𝐃 𝐄𝐑𝐑𝐎𝐑';
    const lines = hasDetail
        ? [titleOrMessage, detail]
        : [titleOrMessage || 'Something went wrong while processing your request.'];

    return formatCard(header, lines, options);
}

function formatInfo(title, lines = [], options = {}) {
    return formatCard(title || 'ℹ️ 𝐈𝐍𝐅𝐎', lines, options);
}

module.exports = {
    getBrandName,
    formatCard,
    formatError,
    formatInfo
};
