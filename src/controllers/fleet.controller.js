import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';
import { calculatePoolLevel } from '../utils/loyalty.js';
import { adminStationQuery, apiRequestOptions, isAdminInNetworkView } from '../utils/stationContext.js';
import { handleApiFailure } from '../utils/controllerHelpers.js';
import { isManagerOrAbove } from '../utils/roles.js';
import logger from '../utils/logger.js';

const VALID_OWNER_TYPES = ['company', 'individual'];
const VALID_OPERATING_PATTERNS = ['daily', 'weekdays', 'haulage_trips', 'irregular'];
const VALID_VEHICLE_TYPES = ['car', 'bus', 'truck', 'tanker', 'other'];
const VALID_USAGE_CATEGORIES = ['road_transport', 'haulage', 'other'];
const VALID_PRODUCTS = ['PMS', 'AGO'];

export function createFleetController(apiClient = defaultApiClient) {
    return {
        /**
         * Step 1: Show Fleet Account details form (PRD 4.1 Step 1-2, F2-AC1, F2-AC7)
         * Supports pre-filling if converted from a prospect (?prospectId=...)
         */
        async showWizardStep1(req, res) {
            const token = getSessionToken(req);
            const prospectId = req.query.prospectId ? Number(req.query.prospectId) : null;

            let formData = req.session?.onboarding || {};
            let prefillError = null;

            if (prospectId && token && (!formData.companyName || formData.prospectId !== prospectId)) {
                try {
                    const prospectRes = await apiClient.prospects.getById(
                        token,
                        prospectId,
                        adminStationQuery(req),
                        apiRequestOptions(req),
                    );
                    const prospect = prospectRes?.data || prospectRes;
                    if (prospect) {
                        formData = {
                            ...formData,
                            prospectId: prospect.id,
                            companyName: prospect.companyName || '',
                            ownerName: prospect.contactName || '',
                            ownerPhone: prospect.phone || '',
                            vehicleCountDeclared: prospect.fleetSize || 1,
                            productsUsed: prospect.products || ['PMS', 'AGO'],
                        };
                    }
                } catch (err) {
                    if (err?.statusCode === 401 && handleApiFailure(req, res, err, 'fleet.showWizardStep1')) {
                        return undefined;
                    }
                    // Documented default (Rule 3): the wizard opens blank and says so, so the
                    // supervisor types the details instead of losing the onboarding.
                    logger.warn('onboarding: prospect prefill failed', { requestId: req.id, prospectId, err });
                    prefillError = 'Could not load the prospect details. Please enter them below.';
                }
            }

            res.render('fleets/wizard-step1', {
                title: 'New Fleet Onboarding | Step 1',
                formData,
                errorMessage: prefillError,
            });
        },

        /**
         * Step 1: Submit fleet info and trigger OTP (PRD F2-AC1, F2-AC2)
         */
        async handleWizardStep1(req, res) {
            if (isAdminInNetworkView(req)) {
                return res.status(400).render('fleets/wizard-step1', {
                    title: 'New Fleet Onboarding | Step 1',
                    errorMessage: 'Select a specific station in the header switcher before onboarding a new fleet account.',
                    formData: req.body,
                });
            }
            const token = getSessionToken(req);
            const {
                companyName,
                ownerName,
                ownerPhone,
                ownerType = 'company',
                operatingPattern = 'daily',
                vehicleCountDeclared = 1,
                productsUsed,
                prospectId,
            } = req.body;

            // Form validation
            if (!companyName || !companyName.trim()) {
                return res.status(400).render('fleets/wizard-step1', {
                    title: 'New Fleet Onboarding | Step 1',
                    errorMessage: 'Fleet or company name is required.',
                    formData: req.body,
                });
            }

            if (!ownerName || !ownerName.trim()) {
                return res.status(400).render('fleets/wizard-step1', {
                    title: 'New Fleet Onboarding | Step 1',
                    errorMessage: 'Fleet owner or representative name is required.',
                    formData: req.body,
                });
            }

            if (!ownerPhone || !ownerPhone.trim()) {
                return res.status(400).render('fleets/wizard-step1', {
                    title: 'New Fleet Onboarding | Step 1',
                    errorMessage: 'Owner mobile phone number is required.',
                    formData: req.body,
                });
            }

            if (!VALID_OWNER_TYPES.includes(ownerType)) {
                return res.status(400).render('fleets/wizard-step1', {
                    title: 'New Fleet Onboarding | Step 1',
                    errorMessage: `Invalid ownership type: ${ownerType}. Allowed: ${VALID_OWNER_TYPES.join(', ')}`,
                    formData: req.body,
                });
            }

            if (!VALID_OPERATING_PATTERNS.includes(operatingPattern)) {
                return res.status(400).render('fleets/wizard-step1', {
                    title: 'New Fleet Onboarding | Step 1',
                    errorMessage: `Invalid operating pattern: ${operatingPattern}. Allowed: ${VALID_OPERATING_PATTERNS.join(', ')}`,
                    formData: req.body,
                });
            }

            const parsedProducts = Array.isArray(productsUsed)
                ? productsUsed.filter((p) => VALID_PRODUCTS.includes(p))
                : (typeof productsUsed === 'string' && VALID_PRODUCTS.includes(productsUsed) ? [productsUsed] : []);

            if (parsedProducts.length === 0) {
                return res.status(400).render('fleets/wizard-step1', {
                    title: 'New Fleet Onboarding | Step 1',
                    errorMessage: 'At least one fuel product (PMS or AGO) must be selected.',
                    formData: req.body,
                });
            }

            try {
                const apiRes = await apiClient.fleets.create(
                    token,
                    {
                        companyName: companyName.trim(),
                        ownerName: ownerName.trim(),
                        ownerPhone: ownerPhone.trim(),
                        ownerType,
                        operatingPattern,
                        vehicleCountDeclared: Math.max(1, Number(vehicleCountDeclared) || 1),
                        productsUsed: parsedProducts,
                        prospectId: prospectId ? Number(prospectId) : undefined,
                    },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );

                const fleet = apiRes?.data?.fleet || apiRes?.data || apiRes;
                const devOtpCode = apiRes?.data?.otp?.code || null;

                req.session.onboarding = {
                    step: 2,
                    fleetId: fleet.id,
                    companyName: fleet.companyName,
                    ownerPhone: fleet.ownerPhone,
                    ownerType: fleet.ownerType,
                    operatingPattern: fleet.operatingPattern,
                    devOtpCode,
                };

                return res.redirect('/fleets/new/step-2');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'fleet.handleWizardStep1')) return undefined;
                const statusCode = err.statusCode || 400;
                return res.status(statusCode).render('fleets/wizard-step1', {
                    title: 'New Fleet Onboarding | Step 1',
                    errorMessage: err.message || 'Failed to create fleet account. Please check inputs and try again.',
                    formData: req.body,
                });
            }
        },

        /**
         * Step 2: Show OTP verification page (PRD F2-AC2)
         */
        showWizardStep2(req, res) {
            const onboarding = req.session?.onboarding;
            if (!onboarding || !onboarding.fleetId) {
                return res.redirect('/fleets/new');
            }

            return res.render('fleets/wizard-step2', {
                title: 'New Fleet Onboarding | Step 2 (Verify Phone)',
                onboarding,
            });
        },

        /**
         * Step 2: Verify owner OTP (PRD F2-AC2)
         */
        async handleWizardStep2(req, res) {
            const onboarding = req.session?.onboarding;
            if (!onboarding || !onboarding.fleetId) {
                return res.redirect('/fleets/new');
            }

            const token = getSessionToken(req);
            const { code } = req.body;

            if (!code || !code.trim() || !/^\d{6}$/.test(code.trim())) {
                return res.status(400).render('fleets/wizard-step2', {
                    title: 'New Fleet Onboarding | Step 2 (Verify Phone)',
                    errorMessage: 'Please enter a valid 6-digit numeric verification code.',
                    onboarding,
                });
            }

            try {
                await apiClient.fleets.verifyOtp(
                    token,
                    onboarding.fleetId,
                    { code: code.trim() },
                    apiRequestOptions(req),
                );

                req.session.onboarding.step = 3;
                req.session.onboarding.otpVerified = true;

                return res.redirect('/fleets/new/step-3');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'fleet.handleWizardStep2')) return undefined;
                return res.status(err.statusCode || 400).render('fleets/wizard-step2', {
                    title: 'New Fleet Onboarding | Step 2 (Verify Phone)',
                    errorMessage: err.message || 'Invalid or expired verification code.',
                    onboarding,
                });
            }
        },

        /**
         * Step 2: Resend verification OTP (PRG pattern - PRD F2-AC2)
         */
        async handleResendOtp(req, res) {
            const onboarding = req.session?.onboarding;
            if (!onboarding || !onboarding.fleetId) {
                return res.redirect('/fleets/new');
            }

            const token = getSessionToken(req);

            try {
                const apiRes = await apiClient.fleets.sendOtp(token, onboarding.fleetId, apiRequestOptions(req));
                const devOtpCode = apiRes?.data?.code || apiRes?.code || null;
                if (devOtpCode) {
                    req.session.onboarding.devOtpCode = devOtpCode;
                }

                req.session.flashSuccess = 'A new 6-digit verification code has been sent via SMS.';
                return res.redirect('/fleets/new/step-2');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'fleet.handleResendOtp')) return undefined;
                req.session.flashError = err.message || 'Failed to resend SMS code. Please wait a minute and try again.';
                return res.redirect('/fleets/new/step-2');
            }
        },

        /**
         * Step 3: Show NDPA Consent disclosure (PRD 4.1 Step 4, D19, F2-AC5)
         */
        showWizardStep3(req, res) {
            const onboarding = req.session?.onboarding;
            if (!onboarding || !onboarding.fleetId) {
                return res.redirect('/fleets/new');
            }
            if (!onboarding.otpVerified) {
                return res.redirect('/fleets/new/step-2');
            }

            return res.render('fleets/wizard-step3', {
                title: 'New Fleet Onboarding | Step 3 (NDPA Consent)',
                onboarding,
            });
        },

        /**
         * Step 3: Record NDPA Consent (PRD D19, F2-AC5)
         */
        async handleWizardStep3(req, res) {
            const onboarding = req.session?.onboarding;
            if (!onboarding || !onboarding.fleetId) {
                return res.redirect('/fleets/new');
            }
            if (!onboarding.otpVerified) {
                return res.redirect('/fleets/new/step-2');
            }

            const token = getSessionToken(req);
            const { consentGiven } = req.body;

            if (!consentGiven) {
                return res.status(400).render('fleets/wizard-step3', {
                    title: 'New Fleet Onboarding | Step 3 (NDPA Consent)',
                    errorMessage: 'NDPA statutory privacy consent must be confirmed to activate the fleet account.',
                    onboarding,
                });
            }

            try {
                await apiClient.fleets.recordConsent(
                    token,
                    onboarding.fleetId,
                    { consentVersion: '1.0' },
                    apiRequestOptions(req),
                );

                req.session.onboarding.step = 4;
                req.session.onboarding.consented = true;

                return res.redirect('/fleets/new/step-4');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'fleet.handleWizardStep3')) return undefined;
                return res.status(err.statusCode || 400).render('fleets/wizard-step3', {
                    title: 'New Fleet Onboarding | Step 3 (NDPA Consent)',
                    errorMessage: err.message || 'Failed to record NDPA consent.',
                    onboarding,
                });
            }
        },

        /**
         * Step 4: Show Vehicle registration form (PRD 4.1 Step 5, F2-AC6, F2-AC7, D2, D23)
         */
        showWizardStep4(req, res) {
            const onboarding = req.session?.onboarding;
            if (!onboarding || !onboarding.fleetId) {
                return res.redirect('/fleets/new');
            }
            if (!onboarding.consented) {
                return res.redirect('/fleets/new/step-3');
            }

            return res.render('fleets/wizard-step4', {
                title: 'New Fleet Onboarding | Step 4 (Register Vehicle)',
                onboarding,
                formData: req.session.vehicleFormData || {},
            });
        },

        /**
         * Step 4: Submit initial vehicle (PRD F2-AC6, F2-AC7, D2, D23)
         */
        async handleWizardStep4(req, res) {
            const onboarding = req.session?.onboarding;
            if (!onboarding || !onboarding.fleetId) {
                return res.redirect('/fleets/new');
            }
            if (!onboarding.consented) {
                return res.redirect('/fleets/new/step-3');
            }

            const token = getSessionToken(req);
            const {
                plateNumber,
                vehicleType = 'bus',
                usageCategory = 'road_transport',
                defaultProduct = 'AGO',
                tankCapacityLitres,
                make,
                colour,
            } = req.body;

            // Form validation
            if (!plateNumber || !plateNumber.trim()) {
                return res.status(400).render('fleets/wizard-step4', {
                    title: 'New Fleet Onboarding | Step 4 (Register Vehicle)',
                    errorMessage: 'Vehicle licence plate number is required.',
                    onboarding,
                    formData: req.body,
                });
            }

            if (!VALID_VEHICLE_TYPES.includes(vehicleType)) {
                return res.status(400).render('fleets/wizard-step4', {
                    title: 'New Fleet Onboarding | Step 4 (Register Vehicle)',
                    errorMessage: `Invalid vehicle type: ${vehicleType}. Allowed: ${VALID_VEHICLE_TYPES.join(', ')}`,
                    onboarding,
                    formData: req.body,
                });
            }

            if (!VALID_USAGE_CATEGORIES.includes(usageCategory)) {
                return res.status(400).render('fleets/wizard-step4', {
                    title: 'New Fleet Onboarding | Step 4 (Register Vehicle)',
                    errorMessage: `Invalid usage category: ${usageCategory}. Allowed: ${VALID_USAGE_CATEGORIES.join(', ')}`,
                    onboarding,
                    formData: req.body,
                });
            }

            if (!VALID_PRODUCTS.includes(defaultProduct)) {
                return res.status(400).render('fleets/wizard-step4', {
                    title: 'New Fleet Onboarding | Step 4 (Register Vehicle)',
                    errorMessage: `Invalid fuel product: ${defaultProduct}. Allowed: ${VALID_PRODUCTS.join(', ')}`,
                    onboarding,
                    formData: req.body,
                });
            }

            // PRD v1.5 D27 / F2-AC6: tank capacity is optional for ALL vehicle types (including trucks
            // and tankers). Validate 1..60,000 L only when a value is supplied.
            const rawCap = tankCapacityLitres !== undefined && tankCapacityLitres !== null
                ? String(tankCapacityLitres).trim()
                : '';
            const parsedCapacity = rawCap !== '' ? Number(rawCap) : null;

            if (parsedCapacity !== null && (!Number.isFinite(parsedCapacity) || parsedCapacity < 1 || parsedCapacity > 60000)) {
                return res.status(400).render('fleets/wizard-step4', {
                    title: 'New Fleet Onboarding | Step 4 (Register Vehicle)',
                    errorMessage: 'Tank capacity in litres must be between 1 and 60,000 L (or leave blank).',
                    onboarding,
                    formData: req.body,
                });
            }

            try {
                const apiRes = await apiClient.fleets.addVehicle(
                    token,
                    onboarding.fleetId,
                    {
                        plateNumber: plateNumber.trim().toUpperCase(),
                        vehicleType,
                        usageCategory,
                        defaultProduct,
                        tankCapacityLitres: parsedCapacity,
                        make: make ? make.trim() : undefined,
                        colour: colour ? colour.trim() : undefined,
                    },
                    apiRequestOptions(req),
                );

                const vehicle = apiRes?.data?.vehicleJson || apiRes?.data || apiRes;
                const poolLevel = vehicle.poolLevel || calculatePoolLevel(onboarding.ownerType, usageCategory);

                req.session.vehicleFormData = req.body;
                req.session.onboarding.step = 5;
                req.session.onboarding.vehicleId = vehicle.id;
                req.session.onboarding.plateNumber = vehicle.plateNumber;
                req.session.onboarding.poolLevel = poolLevel;

                return res.redirect('/fleets/new/step-5');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'fleet.handleWizardStep4')) return undefined;
                return res.status(err.statusCode || 400).render('fleets/wizard-step4', {
                    title: 'New Fleet Onboarding | Step 4 (Register Vehicle)',
                    errorMessage: err.message || 'Failed to register vehicle. Please check plate number.',
                    onboarding,
                    formData: req.body,
                });
            }
        },

        /**
         * Step 5: Show Driver creation & Sticker binding form (PRD 4.1 Step 6-7, F3-AC3)
         */
        showWizardStep5(req, res) {
            const onboarding = req.session?.onboarding;
            if (!onboarding || !onboarding.fleetId) {
                return res.redirect('/fleets/new');
            }
            if (!onboarding.vehicleId) {
                return res.redirect('/fleets/new/step-4');
            }

            return res.render('fleets/wizard-step5', {
                title: 'New Fleet Onboarding | Step 5 (Driver & Sticker)',
                onboarding,
                formData: {},
            });
        },

        /**
         * Step 5: Add Driver & Bind Sticker (PRD 4.1 Step 6-7, F3-AC3)
         */
        async handleWizardStep5(req, res) {
            const onboarding = req.session?.onboarding;
            if (!onboarding || !onboarding.fleetId) {
                return res.redirect('/fleets/new');
            }
            if (!onboarding.vehicleId) {
                return res.redirect('/fleets/new/step-4');
            }

            const token = getSessionToken(req);
            const { driverName, driverPhone, stickerNumber } = req.body;

            // Form validation
            if (!driverName || !driverName.trim()) {
                return res.status(400).render('fleets/wizard-step5', {
                    title: 'New Fleet Onboarding | Step 5 (Driver & Sticker)',
                    errorMessage: 'Primary driver full name is required.',
                    onboarding,
                    formData: req.body,
                });
            }

            if (!driverPhone || !driverPhone.trim()) {
                return res.status(400).render('fleets/wizard-step5', {
                    title: 'New Fleet Onboarding | Step 5 (Driver & Sticker)',
                    errorMessage: 'Driver mobile phone number is required.',
                    onboarding,
                    formData: req.body,
                });
            }

            if (!stickerNumber || !stickerNumber.trim()) {
                return res.status(400).render('fleets/wizard-step5', {
                    title: 'New Fleet Onboarding | Step 5 (Driver & Sticker)',
                    errorMessage: 'Physical sticker number is required.',
                    onboarding,
                    formData: req.body,
                });
            }

            const cleanSticker = stickerNumber.trim().replace(/^#/, '');

            try {
                const reqOpts = apiRequestOptions(req);
                // 1. Add Driver
                await apiClient.fleets.addDriver(token, onboarding.fleetId, {
                    fullName: driverName.trim(),
                    phone: driverPhone.trim(),
                    vehicleIds: [onboarding.vehicleId],
                    defaultVehicleId: onboarding.vehicleId,
                }, reqOpts);

                // 2. Bind Sticker
                await apiClient.stickers.bind(token, cleanSticker, {
                    vehicleId: onboarding.vehicleId,
                }, reqOpts);

                // 3. Save completion summary
                const formattedSticker = /^\d+$/.test(cleanSticker)
                    ? cleanSticker.padStart(3, '0')
                    : cleanSticker;

                req.session.onboardingSummary = {
                    fleetId: onboarding.fleetId,
                    companyName: onboarding.companyName,
                    ownerPhone: onboarding.ownerPhone,
                    vehicleId: onboarding.vehicleId,
                    plateNumber: onboarding.plateNumber,
                    poolLevel: onboarding.poolLevel,
                    driverName: driverName.trim(),
                    driverPhone: driverPhone.trim(),
                    stickerNumber: formattedSticker,
                };

                delete req.session.onboarding;
                delete req.session.vehicleFormData;

                return res.redirect('/fleets/new/success');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'fleet.handleWizardStep5')) return undefined;
                return res.status(err.statusCode || 400).render('fleets/wizard-step5', {
                    title: 'New Fleet Onboarding | Step 5 (Driver & Sticker)',
                    errorMessage: err.message || 'Failed to bind sticker or register driver. Please check sticker number.',
                    onboarding,
                    formData: req.body,
                });
            }
        },

        /**
         * Onboarding Success Page
         */
        showWizardSuccess(req, res) {
            const summary = req.session?.onboardingSummary;
            if (!summary) {
                return res.redirect('/fleets/new');
            }

            return res.render('fleets/wizard-success', {
                title: 'Fleet Onboarding Complete | Fuel Fleet Loyalty',
                summary,
            });
        },

        /**
         * Fleet Account Detail Page (PRD Section 9, F8, D2, D11, D23)
         * Displays company profile, vehicles, drivers, bound stickers, pooling status, and recent fills.
         */
        async showFleetDetail(req, res) {
            const token = getSessionToken(req);
            const rawId = req.params.id;
            const fleetId = Number(rawId);

            if (!rawId || !/^\d+$/.test(String(rawId).trim()) || fleetId <= 0) {
                return res.status(404).render('error', {
                    title: 'Fleet Not Found',
                    message: 'Invalid fleet account identifier.',
                    statusCode: 404,
                });
            }

            try {
                const reqOpts = apiRequestOptions(req);
                // Fetch fleet details from API (vehicles, drivers, status)
                const fleetRes = await apiClient.fleets.getById(token, fleetId, reqOpts);
                const fleet = fleetRes?.data || fleetRes;

                if (!fleet || !fleet.id) {
                    return res.status(404).render('error', {
                        title: 'Fleet Not Found',
                        message: `Fleet account #${fleetId} does not exist.`,
                        statusCode: 404,
                    });
                }

                // Ensure poolLevel is calculated for every vehicle (ADR-005, PRD D2)
                if (Array.isArray(fleet.vehicles)) {
                    fleet.vehicles = fleet.vehicles.map((v) => ({
                        ...v,
                        poolLevel: v.poolLevel || calculatePoolLevel(fleet, v),
                    }));
                }

                // PRD Section 7: GET /purchases requires Manager+ role. Only fetch recent fills for authorized roles.
                let recentFills = [];
                const userRole = req.session?.user?.role;
                const canViewPurchases = isManagerOrAbove(userRole);
                if (canViewPurchases) {
                    try {
                        const purchasesRes = await apiClient.purchases.listPurchases(
                            token,
                            adminStationQuery(req, { fleetAccountId: fleetId, limit: 10 }),
                            reqOpts,
                        );
                        recentFills = Array.isArray(purchasesRes?.data)
                            ? purchasesRes.data
                            : (Array.isArray(purchasesRes) ? purchasesRes : []);
                    } catch (err) {
                        if (err?.statusCode === 401 && handleApiFailure(req, res, err, 'fleet.showFleetDetail.purchases')) {
                            return undefined;
                        }
                        // Non-fatal: manager/admin can still inspect fleet details even if recent fills service is unavailable
                        logger.warn('fleet.showFleetDetail: failed to load recent fills', {
                            requestId: req.id,
                            fleetId,
                            statusCode: err?.statusCode ?? null,
                            err,
                        });
                        recentFills = [];
                    }
                }

                return res.render('fleets/detail', {
                    title: `${fleet.companyName} | Fleet Account #${fleet.id}`,
                    fleet,
                    recentFills,
                    user: req.session?.user || null,
                    canViewPurchases,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'fleet.showFleetDetail')) return undefined;
                const statusCode = err.statusCode || 500;
                return res.status(statusCode).render('error', {
                    title: statusCode === 404 ? 'Fleet Not Found' : 'Error Retrieving Fleet',
                    message: err.message || `Fleet account #${fleetId} could not be retrieved.`,
                    statusCode,
                });
            }
        },

        /**
         * Fleet Accounts Directory
         */
        async listFleets(req, res) {
            const token = getSessionToken(req);
            const { search = '', page = 1 } = req.query;

            try {
                const apiRes = await apiClient.fleets.list(token, { search, page }, apiRequestOptions(req));
                const data = apiRes?.data || apiRes || {};
                const fleets = Array.isArray(data.fleets) ? data.fleets : (Array.isArray(data) ? data : []);

                return res.render('fleets/index', {
                    title: 'Commercial Fleet Accounts | Fuel Fleet Loyalty',
                    fleets,
                    total: data.total || fleets.length,
                    page: Number(page) || 1,
                    pages: data.pages || 1,
                    search,
                    user: req.session?.user || null,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'fleet.listFleets')) return undefined;
                const statusCode = err.statusCode || 500;
                return res.status(statusCode).render('fleets/index', {
                    title: 'Commercial Fleet Accounts | Fuel Fleet Loyalty',
                    fleets: [],
                    total: 0,
                    page: 1,
                    pages: 1,
                    search,
                    errorMessage: err.message || 'Failed to retrieve fleet directory.',
                    user: req.session?.user || null,
                });
            }
        },
    };
}

export const defaultFleetController = createFleetController();
export default defaultFleetController;
