/**
 * Forecourt Offline Cache, Queue & Sync (PRD F15, D13, D17, D22)
 * Pure vanilla JavaScript (< 15 kb target).
 */
(function () {
    'use strict';

    const DB_NAME = 'FuelFleetOfflineDB';
    const DB_VER = 1;
    const ST_STICKERS = 'stickers';
    const ST_QUEUE = 'queuedFills';
    const ST_META = 'meta';

    let dbPromise = null;
    let isSyncing = false;
    let currentOfflineCard = null;

    const $ = (id) => document.getElementById(id);
    const qs = (sel) => document.querySelector(sel);
    const setTxt = (id, val) => { const el = $(id); if (el) el.textContent = val; };
    const uuid = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => ((c === 'x' ? Math.random() * 16 : (Math.random() * 4) | 8) | 0).toString(16)));

    function getDB() {
        if (dbPromise) return dbPromise;
        return (dbPromise = new Promise((res, rej) => {
            if (!('indexedDB' in window)) return rej(new Error('IndexedDB unsupported'));
            const req = indexedDB.open(DB_NAME, DB_VER);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(ST_STICKERS)) db.createObjectStore(ST_STICKERS, { keyPath: 'stickerNumber' });
                if (!db.objectStoreNames.contains(ST_QUEUE)) db.createObjectStore(ST_QUEUE, { keyPath: 'clientUuid' });
                if (!db.objectStoreNames.contains(ST_META)) db.createObjectStore(ST_META, { keyPath: 'key' });
            };
            req.onsuccess = (e) => res(e.target.result);
            req.onerror = (e) => rej(e.target.error);
        }));
    }

    function reqPromise(req) {
        return new Promise((res, rej) => {
            req.onsuccess = () => res(req.result);
            req.onerror = () => rej(req.error);
        });
    }

    function getCsrfToken() {
        return qs('input[name="_csrf"]')?.value || '';
    }

    function updateOnlineStatus() {
        const on = navigator.onLine;
        const bar = $('forecourt-offline-bar');
        const dot = qs('.status-dot');
        const txt = qs('.status-text');

        if (bar) bar.classList.toggle('hidden', on);
        if (dot) {
            dot.className = on ? 'status-dot status-online' : 'status-dot status-offline';
            dot.setAttribute('aria-label', on ? 'Status: Online' : 'Status: Offline');
        }
        if (txt) txt.textContent = on ? 'Online' : 'Offline';

        // Hide vouchers when offline (PRD D17)
        const v = $('applyVoucher');
        if (v) {
            const c = v.closest('.voucher-toggle-section') || v.closest('.form-group') || v;
            c.style.display = on ? '' : 'none';
            if (!on) v.checked = false;
        }

        if (on) syncQueuedFills();
    }

    async function updateQueuedCount() {
        try {
            const db = await getDB();
            const tx = db.transaction(ST_QUEUE, 'readonly');
            const count = await reqPromise(tx.objectStore(ST_QUEUE).count());
            const badge = $('offline-queued-count');
            if (badge) badge.textContent = String(count || 0);
        } catch (err) {
            // eslint-disable-next-line no-console
            console.warn('[OfflineDB] Count error:', err.message || err);
        }
    }

    async function refreshStickerCache() {
        if (!navigator.onLine) return;
        try {
            const db = await getDB();
            const metaTx = db.transaction(ST_META, 'readonly');
            const etagRecord = await reqPromise(metaTx.objectStore(ST_META).get('sticker_etag')).catch(() => null);
            const headers = etagRecord?.value ? { 'If-None-Match': etagRecord.value } : {};

            const res = await fetch('/offline/sticker-cache', { headers });
            if (res.status === 304 || !res.ok) return;

            const json = await res.json();
            const stickers = json?.data?.stickers;
            const etag = res.headers.get('ETag');

            if (Array.isArray(stickers)) {
                const tx = db.transaction([ST_STICKERS, ST_META], 'readwrite');
                const sStore = tx.objectStore(ST_STICKERS);
                sStore.clear();
                stickers.forEach((s) => sStore.put({ ...s, stickerNumber: Number(s.stickerNumber) }));
                if (etag) tx.objectStore(ST_META).put({ key: 'sticker_etag', value: etag });
                tx.objectStore(ST_META).put({ key: 'last_cache_update', value: new Date().toISOString() });
            }
        } catch (err) {
            // eslint-disable-next-line no-console
            console.warn('[OfflineDB] Cache error:', err.message || err);
        }
    }

    async function lookupStickerOffline(num) {
        try {
            const db = await getDB();
            const tx = db.transaction(ST_STICKERS, 'readonly');
            return await reqPromise(tx.objectStore(ST_STICKERS).get(Number(num)));
        } catch (err) {
            // eslint-disable-next-line no-console
            console.warn('[OfflineDB] Lookup error:', err.message || err);
            return null;
        }
    }

    async function queueFillOffline(data) {
        const db = await getDB();
        const tx = db.transaction(ST_QUEUE, 'readwrite');
        const fillRecord = { ...data, clientUuid: uuid(), capturedAt: new Date().toISOString(), source: 'offline_sync' };
        await reqPromise(tx.objectStore(ST_QUEUE).put(fillRecord));
        updateQueuedCount();
        return fillRecord;
    }

    async function syncQueuedFills() {
        if (!navigator.onLine || isSyncing) return;
        try {
            const db = await getDB();
            const tx = db.transaction(ST_QUEUE, 'readonly');
            const fills = await reqPromise(tx.objectStore(ST_QUEUE).getAll());
            if (!fills || !fills.length) return;

            isSyncing = true;
            const csrf = getCsrfToken();
            const batch = fills.slice(0, 50);

            const res = await fetch('/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
                body: JSON.stringify({ items: batch, _csrf: csrf }),
            });

            if (res.ok) {
                const json = await res.json();
                const results = json?.data?.results || [];
                const delTx = db.transaction(ST_QUEUE, 'readwrite');
                const store = delTx.objectStore(ST_QUEUE);

                results.forEach((r) => {
                    if (r.clientUuid && (r.status === 'success' || r.status === 'duplicate' || r.status === 'pending_review')) {
                        store.delete(r.clientUuid);
                    }
                });

                delTx.oncomplete = () => {
                    updateQueuedCount();
                    isSyncing = false;
                    if (fills.length > 50) syncQueuedFills();
                };
            } else {
                isSyncing = false;
            }
        } catch (err) {
            // eslint-disable-next-line no-console
            console.warn('[OfflineDB] Sync error:', err.message || err);
            isSyncing = false;
        }
    }

    async function clearOfflineCache() {
        try {
            const db = await getDB();
            const tx = db.transaction([ST_STICKERS, ST_QUEUE, ST_META], 'readwrite');
            [ST_STICKERS, ST_QUEUE, ST_META].forEach((s) => tx.objectStore(s).clear());
        } catch (err) {
            // eslint-disable-next-line no-console
            console.warn('[OfflineDB] Clear error:', err.message || err);
        }
    }

    function showOfflineFillForm(card) {
        currentOfflineCard = card;
        qs('.sticker-keypad-container')?.classList.add('hidden');
        $('offline-receipt-section')?.classList.add('hidden');

        const num = card.formattedNumber || String(card.stickerNumber).padStart(3, '0');
        setTxt('offline-card-sticker', `#${num}`);
        setTxt('offline-card-plate', card.plateNumber || '---');
        setTxt('offline-card-fleet', card.companyName || card.fleetName || 'Fleet Account');
        setTxt('offline-card-capacity', `Tank: ${card.tankCapacityLitres || 50} L`);

        const isAgo = card.defaultProduct === 'AGO';
        if ($('offProductAgo')) $('offProductAgo').checked = isAgo;
        if ($('offProductPms')) $('offProductPms').checked = !isAgo;

        const p = $('offPlateConfirm');
        if (p) { p.value = ''; p.focus(); }
        if ($('offLitres')) $('offLitres').value = '';
        if ($('offOverrideReason')) $('offOverrideReason').value = '';

        $('offline-fill-section')?.classList.remove('hidden');
    }

    function showOfflineReceipt(card, fillData) {
        $('offline-fill-section')?.classList.add('hidden');
        setTxt('offline-rec-plate', card.plateNumber || '---');
        setTxt('offline-rec-litres', `${Number(fillData.litres).toFixed(2)} L (${fillData.product})`);
        setTxt('offline-rec-fleet', card.companyName || card.fleetName || 'Fleet Account');
        setTxt('offline-rec-time', new Date().toLocaleTimeString('en-GB'));
        $('offline-receipt-section')?.classList.remove('hidden');
    }

    function returnToKeypad() {
        currentOfflineCard = null;
        $('offline-fill-section')?.classList.add('hidden');
        $('offline-receipt-section')?.classList.add('hidden');
        const keypad = qs('.sticker-keypad-container');
        if (keypad) {
            keypad.classList.remove('hidden');
            const d = $('sticker-display');
            if (d) { d.value = ''; d.focus(); }
        }
    }

    async function processFillSubmission(form, card) {
        const q = (sel) => form.querySelector(sel);
        const plateInput = q('input[name="plateConfirm"]');
        const prodRadio = q('input[name="product"]:checked');
        const prodSelect = q('select[name="product"]');
        const litresInput = q('input[name="litres"]');
        const pumpSelect = q('select[name="pumpNumber"]') || q('select[name="pumpId"]');
        const attSelect = q('select[name="attendantId"]');
        const drvSelect = q('select[name="driverId"]');
        const ovrInput = q('input[name="overrideReason"]');

        const plateConfirm = (plateInput?.value || '').trim().toUpperCase();
        const product = prodRadio ? prodRadio.value : (prodSelect ? prodSelect.value : (card.defaultProduct || 'PMS'));
        const litres = Number(litresInput?.value || 0);
        const pumpNumber = Number(pumpSelect?.value || 1);
        const attendantId = Number(attSelect?.value || 1);
        const driverId = drvSelect && drvSelect.value ? Number(drvSelect.value) : null;
        const overrideReason = (ovrInput?.value || '').trim() || null;

        if (!litres || litres <= 0) {
            alert('⚠️ Please enter a valid fuel volume in litres.');
            return;
        }

        if (card.plateConfirmChars && plateConfirm !== card.plateConfirmChars.toUpperCase()) {
            if (!confirm(`⚠️ Plate mismatch:\nEntered "${plateConfirm}" does not match "${card.plateNumber}".\nQueue fill for manager review?`)) return;
        }

        const lookupDurationMs = card.lookedUpAt ? Math.max(0, Date.now() - card.lookedUpAt) : 0;
        const fillData = {
            stationId: card.stationId || 1,
            vehicleId: card.vehicleId || null,
            stickerNumber: card.stickerNumber,
            plateConfirm,
            plateNumber: card.plateNumber,
            product,
            litres,
            pumpNumber,
            attendantId,
            driverId,
            overrideReason,
            lookupDurationMs,
        };

        await queueFillOffline(fillData);
        showOfflineReceipt(card, fillData);
    }

    function setupLookupInterception() {
        const form = qs('form[action="/lookup"]');
        if (form) {
            form.addEventListener('submit', async (e) => {
                if (navigator.onLine) return;
                e.preventDefault();
                const num = (form.querySelector('input[name="stickerNumber"]')?.value || '').trim();
                if (!num) return;
                const card = await lookupStickerOffline(num);
                if (!card) return alert(`⚠️ Sticker #${num} was not found in offline cache or is inactive.`);
                card.lookedUpAt = Date.now();
                sessionStorage.setItem('offline_card', JSON.stringify(card));
                showOfflineFillForm(card);
            });
        }

        $('offline-cancel-lookup')?.addEventListener('click', returnToKeypad);
        $('offline-next-fill-btn')?.addEventListener('click', returnToKeypad);
        $('offlineRenderedFillForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (currentOfflineCard) await processFillSubmission(e.target, currentOfflineCard);
        });
    }

    function setupFillInterception() {
        const form = qs('form[action="/fill"]');
        if (!form) return;

        if (!navigator.onLine) {
            const v = $('applyVoucher');
            if (v) {
                const c = v.closest('.voucher-toggle-section') || v.closest('.form-group') || v;
                c.style.display = 'none';
                v.checked = false;
            }
        }

        form.addEventListener('submit', async (e) => {
            if (navigator.onLine) return;
            e.preventDefault();
            const raw = sessionStorage.getItem('offline_card');
            const card = raw ? JSON.parse(raw) : currentOfflineCard;
            if (!card) return alert('⚠️ Vehicle details not found in offline session. Return to Lookup.');
            await processFillSubmission(form, card);
        });
    }

    function init() {
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw.js').catch((err) => {
                // eslint-disable-next-line no-console
                console.warn('[ServiceWorker] Registration failed:', err.message || err);
            });
        }

        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.has('logout') || window.location.pathname === '/login') {
            sessionStorage.removeItem('offline_card');
            if (urlParams.has('logout')) clearOfflineCache();
        }

        window.addEventListener('online', updateOnlineStatus);
        window.addEventListener('offline', updateOnlineStatus);

        updateOnlineStatus();
        updateQueuedCount();
        refreshStickerCache();

        setupLookupInterception();
        setupFillInterception();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
