// Relisting on the legacy market page.
//
// The worker removes the listing, waits for the item to come back to the inventory, finds it
// there under its new asset id and sells it. On the legacy page the hash name is read from the
// row's market link and the inventory comes from Steam's own RequestFullInventory. The
// redesigned page's path is covered in test/market-panel.test.ts.

import { afterEach, beforeEach, test, vi } from 'vitest';
import assert from 'node:assert';
import $ from 'jquery';
import List from 'list.js';
import { COLOR_ERROR, COLOR_SUCCESS } from '../src/constants.ts';
import { marketListingsRelistedAssets } from '../src/market/listings.ts';
import { marketOverpricedQueueWorker } from '../src/market/relist.ts';
import { getListingFromLists, marketLists } from '../src/market/rows.ts';
import { request } from '../src/net/request.ts';

const steamWindow: any = (globalThis as any).unsafeWindow;
const realAjax = ($ as any).ajax;
const realRequestFullInventory = steamWindow.RequestFullInventory;

// A sell listing row as Steam's legacy page draws it, registered the way addMarketListings does.
function registerLegacyRow(listingId: string, href: string | null) {
    document.body.innerHTML = `
        <div id="legacy">
            <div class="list">
                <div class="market_listing_row" id="mylisting_${listingId}">
                    <div class="market_listing_edit_buttons actual_content"></div>
                    <span class="market_listing_item_name" id="mylisting_${listingId}_name">
                        <a class="market_listing_item_name_link" ${href == null ? '' : `href="${href}"`}>Item</a>
                    </span>
                </div>
            </div>
        </div>`;

    marketLists.push(
        new List('legacy', { valueNames: [{ name: 'market_listing_item_name', attr: 'id' }] }),
    );
}

// Answers removelisting and sellitem, and records every request.
function answerSteam() {
    const calls: any[] = [];

    ($ as any).ajax = (settings: any) => {
        calls.push(settings);

        const xhr = { status: 200, responseText: '' };

        settings.success(settings.url.includes('/market/sellitem/') ? { success: true } : {});
        settings.complete(xhr, 'success');

        return { done: () => undefined, fail: () => undefined, always: () => undefined };
    };

    return calls;
}

function answerInventory(response: unknown) {
    const urls: string[] = [];

    steamWindow.RequestFullInventory = (url: string, _a, _b, _c, callback) => {
        urls.push(url);
        callback({ responseJSON: response });
    };

    return urls;
}

const task = () => ({
    listing: '555',
    appid: '753',
    contextid: '6',
    assetid: 'listed-asset',
    amount: 1,
    sellPrice: 123,
});

function runWorker(item: any): Promise<boolean> {
    return new Promise((resolve) => marketOverpricedQueueWorker(item, false, resolve));
}

const background = (colour: string) => $('<div>').css('background', colour).css('background');
const rowBackground = () => $('#mylisting_555 .actual_content').css('background');

beforeEach(() => {
    vi.useFakeTimers();
    request.pending = false;
    request.queue = [];
    request.errors = 0;
});

afterEach(() => {
    ($ as any).ajax = realAjax;
    steamWindow.RequestFullInventory = realRequestFullInventory;
    marketLists.length = 0;
    marketListingsRelistedAssets.length = 0;
    document.body.innerHTML = '';
    vi.useRealTimers();
});

test('a legacy listing is removed, found in the inventory by its hash name and sold at the queued price', async () => {
    registerLegacyRow('555', 'https://steamcommunity.com/market/listings/753/2280430-The%20Family');
    marketListingsRelistedAssets.push('900');

    const calls = answerSteam();
    const inventoryUrls = answerInventory({
        success: true,
        rgInventory: {
            '900': { appid: 753, market_hash_name: '2280430-The Family' },
            '901': { appid: 753, market_hash_name: '2280430-Someone Else' },
            '902': { appid: 753, market_hash_name: '2280430-The Family' },
        },
    });

    const item = task();
    const result = runWorker(item);

    await vi.advanceTimersByTimeAsync(10000);

    assert.strictEqual(await result, true);
    assert.deepStrictEqual(
        calls.map((settings) => settings.url),
        [
            'https://steamcommunity.com/market/removelisting/555',
            'https://steamcommunity.com/market/sellitem/',
        ],
    );
    assert.deepStrictEqual(inventoryUrls, [
        'https://steamcommunity.com/id/test/inventory/json/753/6/',
    ]);

    const sold = calls[1].data;

    assert.strictEqual(sold.assetid, '902', 'the copy already relisted in this run is passed over');
    assert.strictEqual(sold.price, 123);
    assert.strictEqual(sold.appid, '753');
    assert.strictEqual(sold.contextid, '6');
    assert.strictEqual(sold.amount, 1);
    assert.deepStrictEqual(marketListingsRelistedAssets, ['900', '902']);
    assert.strictEqual(getListingFromLists('555'), undefined, 'the row leaves the list afterwards');
});

test('a legacy listing whose item is not in the inventory fails after the removal, with nothing sold', async () => {
    registerLegacyRow('555', '/market/listings/753/2280430-The%20Family');

    const calls = answerSteam();
    answerInventory({
        success: true,
        rgInventory: { '901': { appid: 753, market_hash_name: '2280430-Someone Else' } },
    });

    const item: any = task();
    const result = runWorker(item);

    await vi.advanceTimersByTimeAsync(10000);

    assert.strictEqual(await result, false);
    assert.deepStrictEqual(
        calls.map((settings) => settings.url),
        ['https://steamcommunity.com/market/removelisting/555'],
    );
    assert.strictEqual(item.listingRemoved, true);
    assert.strictEqual(rowBackground(), background(COLOR_ERROR));
    assert.notStrictEqual(getListingFromLists('555'), undefined);
});

test('a legacy listing fails when the inventory does not load or the row has no market link', async () => {
    registerLegacyRow('555', '/market/listings/753/2280430-The%20Family');

    let calls = answerSteam();
    answerInventory({ success: false });

    let result = runWorker(task());

    await vi.advanceTimersByTimeAsync(10000);

    assert.strictEqual(await result, false);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(rowBackground(), background(COLOR_ERROR));

    marketLists.length = 0;
    registerLegacyRow('555', null);
    calls = answerSteam();

    const inventoryUrls = answerInventory({ success: true, rgInventory: {} });

    result = runWorker(task());
    await vi.advanceTimersByTimeAsync(10000);

    assert.strictEqual(await result, false);
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(inventoryUrls, []);
    assert.strictEqual(rowBackground(), background(COLOR_ERROR));
});

test('the forced retry of a legacy relist does not remove the listing a second time', async () => {
    registerLegacyRow('555', '/market/listings/753/2280430-The%20Family');

    const calls = answerSteam();
    answerInventory({
        success: true,
        rgInventory: { '902': { appid: 753, market_hash_name: '2280430-The Family' } },
    });

    const item: any = { ...task(), listingRemoved: true };
    const result = runWorker(item);

    // Long enough for the sell, short of the three seconds after which the row is taken away.
    await vi.advanceTimersByTimeAsync(4000);

    assert.strictEqual(await result, true);
    assert.deepStrictEqual(
        calls.map((settings) => settings.url),
        ['https://steamcommunity.com/market/sellitem/'],
    );
    assert.strictEqual(calls[0].data.assetid, '902');
    assert.strictEqual(rowBackground(), background(COLOR_SUCCESS));
});
