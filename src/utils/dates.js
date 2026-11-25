/**
 * Shared Africa/Lagos date helpers (PRD Section 11, F18-AC3).
 */

export function getTodayLagosDate() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
}

export function isValidDateString(str) {
    return Boolean(str && typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str.trim()));
}

/**
 * Formats a bare YYYY-MM-DD string or ISO-8601 timestamp into YYYY-MM-DD in Africa/Lagos.
 * Bare dates are returned verbatim; full ISO timestamps (e.g. UTC 23:00Z = next day 00:00+01:00)
 * are converted via Africa/Lagos so dates never shift backward by one day.
 */
export function toLagosDateInputValue(val) {
    if (!val) return '';
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        return str;
    }
    const d = new Date(str);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(d);
}
