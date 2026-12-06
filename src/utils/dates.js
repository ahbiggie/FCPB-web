/**
 * Shared Africa/Lagos date helpers (PRD Section 11, F18-AC3).
 */

export function getTodayLagosDate() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
}

export function isValidDateString(str) {
    if (!str || typeof str !== 'string') return false;
    const trimmed = str.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const dt = new Date(Date.UTC(year, month - 1, day));
    return (
        dt.getUTCFullYear() === year
        && dt.getUTCMonth() === month - 1
        && dt.getUTCDate() === day
    );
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

// Africa/Lagos (WAT) is permanently UTC+01:00 with no Daylight Saving Time (PRD Section 11).
const LAGOS_OFFSET_MS = 60 * 60 * 1000;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Formats an ISO timestamp or Date in Africa/Lagos (WAT) as compact `22 Nov, 15:35`
 * so table date cells never wrap across multiple lines (Fix v1.6.1 Bug 3).
 * Returns `'-'` when missing or invalid (Rule 3: never mask missing timestamps).
 *
 * @param {string|Date|null|undefined} value
 * @returns {string}
 */
export function formatLagosDateTime(value) {
    if (!value || (!(value instanceof Date) && typeof value !== 'string' && typeof value !== 'number')) return '-';
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return '-';
    const shifted = new Date(d.getTime() + LAGOS_OFFSET_MS);
    const day = shifted.getUTCDate();
    const month = SHORT_MONTHS[shifted.getUTCMonth()];
    const hours = String(shifted.getUTCHours()).padStart(2, '0');
    const minutes = String(shifted.getUTCMinutes()).padStart(2, '0');
    return `${day} ${month}, ${hours}:${minutes}`;
}
