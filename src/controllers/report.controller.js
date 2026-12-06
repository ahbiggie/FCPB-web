import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';
import { adminStationQuery, apiRequestOptions, formatStationsList } from '../utils/stationContext.js';
import { handleApiFailure } from '../utils/controllerHelpers.js';
import { isAdminOrAbove } from '../utils/roles.js';

function formatNumber(num, decimals = 2) {
    return Number(num || 0).toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
}

function sanitizeCsvValue(val) {
    const str = String(val ?? '');
    // CWE-1236 mitigation: neutralize leading =, +, -, @, tab, or CR (even after leading whitespace)
    if (/^[\s]*[=+\-@\t\r]/.test(str)) {
        return `'${str.replace(/"/g, '""')}`;
    }
    return str.replace(/"/g, '""');
}

/**
 * RFC-4180 quote-aware single CSV row parser so removing a confidential column never
 * misaligns when quoted fields (e.g. "Acme Logistics, Ltd") contain commas.
 */
function parseCsvRow(line) {
    const cells = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (inQuotes) {
            if (ch === '"') {
                if (line[i + 1] === '"') {
                    current += '"';
                    i += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                current += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            cells.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    cells.push(current);
    return cells;
}

function serializeCsvCell(val) {
    const safe = sanitizeCsvValue(val);
    if (/[",\r\n]/.test(safe)) {
        return `"${safe}"`;
    }
    return safe;
}

function stripCsvColumn(csvText, columnRegex) {
    const lines = csvText.split(/\r?\n/);
    if (lines.length === 0) return csvText;
    const headerCols = parseCsvRow(lines[0]);
    const dropIdx = headerCols.findIndex((h) => columnRegex.test(h));
    if (dropIdx < 0) return csvText;

    return lines
        .map((line) => {
            if (line === '') return '';
            const cols = parseCsvRow(line);
            if (cols.length <= dropIdx) return line;
            const kept = [...cols.slice(0, dropIdx), ...cols.slice(dropIdx + 1)];
            return kept.map(serializeCsvCell).join(',');
        })
        .join('\n');
}

function generateCsv(customers, isAdmin) {
    // Matches API reportingService.topCustomersToCsv column order
    const headers = ['Rank', 'Name', 'Phone', 'Litres', 'Spend (NGN)', 'Fills', 'Last Fill Date', 'Change (%)'];
    if (isAdmin) {
        headers.push('Net Margin (NGN)');
    }
    headers.push('Stations');
    const lines = [headers.join(',')];

    for (const c of customers) {
        const stationsStr = formatStationsList(c.stationsFilledAt, '; ');
        const row = [
            c.rank || '',
            `"${sanitizeCsvValue(c.name)}"`,
            `"${sanitizeCsvValue(c.ownerPhone)}"`,
            Number(c.litres || 0).toFixed(2),
            Number(c.spend || 0).toFixed(2),
            c.fills || 0,
            c.lastFillDate || '',
            c.changePct !== null && c.changePct !== undefined ? `${c.changePct}%` : 'N/A',
        ];
        if (isAdmin) {
            row.push(Number(c.netMargin || 0).toFixed(2));
        }
        row.push(`"${sanitizeCsvValue(stationsStr)}"`);
        lines.push(row.join(','));
    }
    return lines.join('\n');
}

export function createReportController(apiClient = defaultApiClient) {
    return {
        /**
         * Top Customers Ranking Report & CSV Export (PRD F8-AC1..F8-AC3, Section 9)
         * Accessible to Supervisor, Manager, and Admin.
         * Net loyalty margin is confidential and strictly visible only to Admin (PRD F5-AC2, F8-AC2).
         */
        async showTopCustomers(req, res) {
            const token = getSessionToken(req);
            const {
                period = '30',
                product = 'all',
                groupBy = 'fleet',
                format = 'html',
            } = req.query;

            const validPeriods = ['7', '30', '90'];
            const selectedPeriod = validPeriods.includes(String(period)) ? String(period) : '30';

            const validProducts = ['all', 'PMS', 'AGO'];
            const selectedProduct = validProducts.includes(String(product)) ? String(product) : 'all';

            const validGroupBy = ['fleet', 'vehicle'];
            const selectedGroupBy = validGroupBy.includes(String(groupBy).toLowerCase()) ? String(groupBy).toLowerCase() : 'fleet';

            const isCsv = String(format).toLowerCase() === 'csv';
            const isAdmin = isAdminOrAbove(req.session?.user?.role);

            try {
                const apiRes = await apiClient.reports.getTopCustomers(
                    token,
                    adminStationQuery(req, {
                        period: Number(selectedPeriod),
                        product: selectedProduct === 'all' ? null : selectedProduct,
                        groupBy: selectedGroupBy,
                        format: isCsv ? 'csv' : 'json',
                    }),
                    apiRequestOptions(req),
                );

                if (isCsv) {
                    let csvOutput = '';
                    if (typeof apiRes === 'string' && apiRes.trim().length > 0) {
                        csvOutput = apiRes;
                        // Defense-in-depth (PRD F5-AC2, Rule 4): ensure non-admin users NEVER receive Net Margin in CSV
                        if (!isAdmin && /Net Margin/i.test(csvOutput)) {
                            csvOutput = stripCsvColumn(csvOutput, /Net Margin/i);
                        }
                    } else {
                        const reportObj = apiRes?.data || apiRes || {};
                        const customerList = Array.isArray(reportObj.customers) ? reportObj.customers : [];
                        csvOutput = generateCsv(customerList, isAdmin);
                    }

                    const asOfDate = new Date().toISOString().split('T')[0];
                    const filename = `top-customers-${selectedGroupBy}-${selectedPeriod}d-${asOfDate}.csv`;
                    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
                    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
                    return res.status(200).send(csvOutput);
                }

                const report = apiRes?.data || apiRes || { customers: [] };
                const customers = Array.isArray(report.customers) ? report.customers : [];

                const totalLitres = customers.reduce((sum, c) => sum + (Number(c.litres) || 0), 0);
                const totalSpend = customers.reduce((sum, c) => sum + (Number(c.spend) || 0), 0);
                const totalFills = customers.reduce((sum, c) => sum + (Number(c.fills) || 0), 0);
                const totalMargin = isAdmin
                    ? customers.reduce((sum, c) => sum + (Number(c.netMargin) || 0), 0)
                    : null;

                return res.render('reports/top-customers', {
                    title: 'Top Customers Ranking | Fuel Fleet Loyalty',
                    period: selectedPeriod,
                    product: selectedProduct,
                    groupBy: selectedGroupBy,
                    report,
                    customers,
                    totalLitres,
                    totalSpend,
                    totalFills,
                    totalMargin,
                    isAdmin,
                    user: req.session?.user || null,
                    formatNumber,
                    formatStationsList,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'report.showTopCustomers')) return undefined;
                const statusCode = err.statusCode || 500;
                return res.status(statusCode).render('reports/top-customers', {
                    title: 'Top Customers Ranking | Fuel Fleet Loyalty',
                    period: selectedPeriod,
                    product: selectedProduct,
                    groupBy: selectedGroupBy,
                    report: { customers: [] },
                    customers: [],
                    totalLitres: 0,
                    totalSpend: 0,
                    totalFills: 0,
                    totalMargin: null,
                    isAdmin,
                    errorMessage: err.message || 'Failed to retrieve top customers ranking.',
                    user: req.session?.user || null,
                    formatNumber,
                    formatStationsList,
                });
            }
        },
    };
}

export const defaultReportController = createReportController();
export default defaultReportController;