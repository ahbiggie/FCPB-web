import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';

function formatNumber(num, decimals = 2) {
    return Number(num || 0).toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
}

function sanitizeCsvValue(val) {
    const str = String(val ?? '');
    // CWE-1236 mitigation: if string starts with formula trigger =, +, -, @, prepend '
    if (/^[=+\-@]/.test(str)) {
        return `'${str.replace(/"/g, '""')}`;
    }
    return str.replace(/"/g, '""');
}

function generateCsv(customers, isAdmin) {
    const headers = ['Rank', 'Name', 'Phone', 'Litres', 'Spend (NGN)', 'Fills', 'Last Fill Date', 'Change (%)'];
    if (isAdmin) {
        headers.push('Net Margin (NGN)');
    }
    const lines = [headers.join(',')];

    for (const c of customers) {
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
            const isAdmin = req.session?.user?.role === 'admin';

            try {
                const apiRes = await apiClient.reports.getTopCustomers(token, {
                    period: Number(selectedPeriod),
                    product: selectedProduct === 'all' ? null : selectedProduct,
                    groupBy: selectedGroupBy,
                    format: isCsv ? 'csv' : 'json',
                });

                if (isCsv) {
                    let csvOutput = '';
                    if (typeof apiRes === 'string' && apiRes.trim().length > 0) {
                        csvOutput = apiRes;
                        // Defense-in-depth (PRD F5-AC2, Rule 4): ensure non-admin users NEVER receive Net Margin in CSV
                        if (!isAdmin && csvOutput.includes('Net Margin')) {
                            const lines = csvOutput.split('\n');
                            csvOutput = lines.map((line) => {
                                const parts = line.split(',');
                                return parts.length > 8 ? parts.slice(0, 8).join(',') : line;
                            }).join('\n');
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
                });
            } catch (err) {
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
                });
            }
        },
    };
}

export const defaultReportController = createReportController();
export default defaultReportController;