/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/time.js
 * Description : Formats dates and times in Central Africa Time (CAT).
 * ============================================================================ */

const settings = require('../settings');

const CAT_TIMEZONE = settings?.timezone || 'Africa/Lusaka';

function formatCatTime(date = new Date(), options = {}) {
    const targetDate = date instanceof Date ? date : new Date(date);
    return targetDate.toLocaleString('en-GB', {
        timeZone: CAT_TIMEZONE,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
        ...options
    });
}

module.exports = {
    CAT_TIMEZONE,
    formatCatTime
};
