/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/logger.js
 * Description : Formats clean, single-line console logs with timestamps,
 *               module tags, and concise error/status messages.
 * ============================================================================ */

function getTimestamp() {
    const now = new Date();
    const time = now.toTimeString().split(' ')[0]; // HH:MM:SS
    return time;
}

function extractErrorSummary(err) {
    if (!err) return '';
    if (typeof err === 'string') return err.replace(/\s+/g, ' ').trim();
    const status = err?.response?.status ? `HTTP ${err.response.status}` : '';
    const code = err?.code ? `[${err.code}]` : '';
    const msg = String(err?.message || err).replace(/\s+/g, ' ').trim();
    return [status, code, msg].filter(Boolean).join(' ').slice(0, 180);
}

function writeLog(level, tag, message, err) {
    const ts = getTimestamp();
    const cleanTag = String(tag || 'BOT').toUpperCase();
    const cleanMsg = String(message || '').replace(/\s+/g, ' ').trim();
    const errPart = err ? ` -> ${extractErrorSummary(err)}` : '';
    const line = `[${ts}] [${level}] [${cleanTag}] ${cleanMsg}${errPart}`;

    if (level === 'ERROR') {
        console.error(line);
    } else if (level === 'WARN') {
        console.warn(line);
    } else {
        console.log(line);
    }
}

const logger = {
    info: (tag, msg) => writeLog('INFO', tag, msg),
    ok: (tag, msg) => writeLog('OK', tag, msg),
    warn: (tag, msg, err) => writeLog('WARN', tag, msg, err),
    error: (tag, msg, err) => writeLog('ERROR', tag, msg, err)
};

module.exports = logger;
