// fetchPricingInputs on the price algorithms that never read the price history.
//
// Lowest sell listing (2) and Highest buy order (3) price from the order book alone, so the
// history is not asked for: the pass reports it as null, counts no failure for it, and lets
// the order book's cache flag stand for the pair.

import { afterEach, beforeEach, test, vi } from 'vitest';
import assert from 'node:assert';
import $ from 'jquery';
import { fetchPricingInputs } from '../src/pricing/inputs.ts';
import { request } from '../src/net/request.ts';
import { storageSessionInstance } from '../src/storage/session.ts';

const orderBookResponse = {
    data: {
        success: true,
        data: {
            amtMinSellOrder: '100',
            amtMaxBuyOrder: '80',
            rgCompactBuyOrders: [],
            rgCompactSellOrders: [],
        },
    },
};

const anItem = {
    appid: 730,
    contextid: '2',
    description: { market_hash_name: 'Inputs Item', name: 'Inputs Item' },
};

let realAjax: any;
let urls: string[];

beforeEach(async () => {
    vi.useFakeTimers();
    realAjax = ($ as any).ajax;

    request.pending = false;
    request.queue = [];
    request.errors = 0;

    await storageSessionInstance().clear();

    urls = [];
    ($ as any).ajax = (settings: any) => {
        urls.push(settings.url);

        const xhr = { status: 200, responseText: '' };
        settings.success(orderBookResponse, 'success', xhr);
        settings.complete(xhr, 'success');

        return { done: () => undefined, fail: () => undefined, always: () => undefined };
    };
});

afterEach(() => {
    ($ as any).ajax = realAjax;
    localStorage.removeItem('SETTING_PRICE_ALGORITHM');
    vi.useRealTimers();
});

for (const algorithm of ['2', '3']) {
    test(`algorithm ${algorithm} asks for the order book only and reports no history`, async () => {
        localStorage.setItem('SETTING_PRICE_ALGORITHM', algorithm);

        const reports: any[] = [];
        fetchPricingInputs(anItem, { history: true, name: 'Inputs Item' }, (inputs) =>
            reports.push(inputs),
        );
        await vi.advanceTimersByTimeAsync(10000);

        assert.strictEqual(reports.length, 1);
        assert.strictEqual(reports[0].history, null);
        assert.strictEqual(reports[0].failed, 0);
        assert.strictEqual(reports[0].cached, false, 'the live order book decides the flag');
        assert.ok(urls.every((url) => !url.includes('/market/pricehistory/')));
        assert.strictEqual(urls.length, 1);
    });
}

test('algorithm 1 asks for the price history as well', async () => {
    localStorage.setItem('SETTING_PRICE_ALGORITHM', '1');

    fetchPricingInputs(anItem, { history: true, name: 'Inputs Item' }, () => undefined);
    await vi.advanceTimersByTimeAsync(10000);

    assert.ok(urls.some((url) => url.includes('/market/pricehistory/')));
});
