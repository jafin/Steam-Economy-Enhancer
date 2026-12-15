// The script's own listings panel on the redesigned market page.
//
// The panel draws its rows from SellListing records and everything downstream -- the pricing
// worker, the sort, the asset lookup -- reads the record rather than the markup. These tests
// run the real list.js, queue and worker against rows built from the captured response in
// test/fixtures/query-my-listings.json.

import { afterEach, beforeEach, test, vi } from 'vitest';
import assert from 'node:assert';
import $ from 'jquery';
import '../src/vendor/jquery-observe.js';
import '../src/vendor/jquery.checkboxes.js';
import { COLOR_ERROR, VERDICT_OVERPRICED } from '../src/constants.ts';
import { getAssetInfoFromListingId, setListingRecordSource } from '../src/market/assets.ts';
import { marketListingsQueue, marketListingsRelistedAssets } from '../src/market/listings.ts';
import { listingState } from '../src/market/listingState.ts';
import { parseSellListing, type SellListing } from '../src/market/myListings.ts';
import {
    createListingsPanel,
    initializeListingsPanel,
    keepPanelMounted,
    keepSteamListHidden,
    showListings,
} from '../src/market/panel.ts';
import { marketProgress } from '../src/market/progress.ts';
import { marketOverpricedQueue, marketRelistQueuedListings } from '../src/market/relist.ts';
import { marketRemoveQueue } from '../src/market/remove.ts';
import { getListingFromLists, marketLists, setListingRemovedListener } from '../src/market/rows.ts';
import { request } from '../src/net/request.ts';
import { applyWallet } from '../src/steam/currency.ts';
import { storageSessionInstance } from '../src/storage/session.ts';
import { ajaxCalls } from './fakes/ajax.ts';

import fixture from './fixtures/query-my-listings.json';
const rawListing: any = (fixture as any).data.rgItems[0];

// The fixture's listing, with the fields a test cares about replaced. Prices are what the
// seller receives per unit; the fixture's fees (4 + 9) are added on top for the buyer.
function record(
    listingId: string,
    over: {
        name?: string;
        sellerPrice?: number;
        createdAt?: string;
        category?: SellListing['category'];
    } = {},
): SellListing {
    const raw = structuredClone(rawListing);

    raw.listing.listingid = listingId;
    raw.listing.asset.id = `asset-${listingId}`;

    if (over.name != null) {
        raw.description.name = over.name;
        raw.description.market_hash_name = `2280430-${over.name}`;
    }

    if (over.sellerPrice != null) {
        raw.listing.original_price_per_unit = String(over.sellerPrice);
    }

    if (over.createdAt != null) {
        raw.listing.time_created = Date.parse(over.createdAt) / 1000;
    }

    return parseSellListing(raw, over.category ?? 'active')!;
}

// Every $.ajax call answered by URL, as test/pricing-inputs-preamble.test.ts does. The order
// book puts the lowest sell order at 100, under the fixture's 105 listed price.
//
// Every test that shows a priceable listing needs this, whether or not it looks at the verdict:
// showListings starts the real pricing queue, and a worker left waiting on an answer that never
// comes would hold the one-at-a-time queue for every test after it. afterEach runs the clock
// forward so the pass finishes inside the test that started it.
//
// `inventory` answers the inventory endpoint a relist reads: a response body, or a number for
// a request that fails with that HTTP status. `calls` records the settings of every request.
function answerPricingRequests(
    inventory: unknown = { success: 1, assets: [], descriptions: [] },
    calls: any[] = [],
    orderBook: Record<string, unknown> = {
        amtMinSellOrder: '100',
        amtMaxBuyOrder: '80',
        rgCompactBuyOrders: [],
        rgCompactSellOrders: [],
    },
) {
    vi.useFakeTimers();

    const urls: string[] = [];

    ($ as any).ajax = (settings: any) => {
        urls.push(settings.url);
        calls.push(settings);

        const isInventory = settings.url.includes('/inventory/');

        if (isInventory && typeof inventory === 'number') {
            const failed = { status: inventory, responseText: '' };

            settings.error(failed, 'error', '');
            settings.complete(failed, 'error');

            return { done: () => undefined, fail: () => undefined, always: () => undefined };
        }

        const xhr = { status: 200, responseText: '' };
        const data = isInventory
            ? inventory
            : settings.url.includes('/market/sellitem/')
              ? { success: true }
              : settings.url.includes('/market/removelisting/')
                ? {}
                : settings.url.includes('/market/pricehistory/')
                  ? { success: true, prices: [] }
                  : { data: { success: true, data: orderBook } };

        settings.success(data, 'success', xhr);
        settings.complete(xhr, 'success');

        return { done: () => undefined, fail: () => undefined, always: () => undefined };
    };

    return urls;
}

function setPath(path: string) {
    (window as any).happyDOM.setURL(`https://steamcommunity.com${path}`);
}

// Steam's page as far as the mounter can tell: a tab bar whose links have relative hrefs,
// and a content area React swaps on a route change.
// The tab links as Steam serves them since December 2026: absolute URLs. They were relative
// (`buyorders`) before that, which `relativeTabLinks` renders instead.
function renderMarketPage({ relativeTabLinks = false } = {}) {
    const href = (path: string) =>
        relativeTabLinks ? path : `https://steamcommunity.com/market/${path}`;

    document.body.innerHTML = `
        <div id="app">
            <div id="tabs">
                <a href="${href('activelistings')}">Sell listings</a>
                <a href="${href('buyorders')}">Buy orders</a>
                <a href="${href('history')}">History</a>
            </div>
            <div id="content"></div>
        </div>`;
}

const rowIds = (root: HTMLElement) =>
    $('.market_listing_row', root)
        .toArray()
        .map((el) => el.id);

// The inventory as Steam answers it once listing `listingId`'s item has come back: the item
// under each of `assetIds`, among a card that is something else.
function inventoryHolding(hashName: string, assetIds: string[]) {
    return {
        success: 1,
        assets: [
            { appid: 753, contextid: '6', assetid: 'unrelated', classid: '1', instanceid: '0' },
            ...assetIds.map((assetid) => ({
                appid: 753,
                contextid: '6',
                assetid,
                classid: '2',
                instanceid: '0',
                amount: '1',
            })),
        ],
        descriptions: [
            { appid: 753, classid: '1', instanceid: '0', market_hash_name: 'Something Else' },
            { appid: 753, classid: '2', instanceid: '0', market_hash_name: hashName },
        ],
    };
}

// The redesigned page has no g_steamID. steamPage reads the fake window it was built from,
// so the page is made to look like the redesigned one by changing that window.
const steamWindow: any = (globalThis as any).unsafeWindow;
const legacySteamId = steamWindow.g_steamID;
const NEW_PAGE_STEAM_ID = '76561190000000042';

function asRedesignedPage() {
    delete steamWindow.g_steamID;
    steamWindow.UserConfig = { logged_in: true, steamid: NEW_PAGE_STEAM_ID };
}

// A panel on the page with its listings priced, which is when a relist has a price to use.
async function pricedPanel(listings: SellListing[]) {
    const panel = createListingsPanel();

    document.body.append(panel.root);
    showListings(panel, listings);
    await vi.advanceTimersByTimeAsync(10000);

    return panel;
}

const tick = (panel: { root: HTMLElement }, listingId: string) =>
    $(`#mylisting_${listingId} .market_select_item`, panel.root).prop('checked', true);

const paths = (calls: any[]) => calls.map((settings) => new URL(settings.url).pathname);

// Past the longest backoff a queue takes after repeated failures, twice over.
const SETTLE_MS = 120000;

const realAjax = ($ as any).ajax;
let stopMounting: (() => void) | null = null;

beforeEach(async () => {
    request.pending = false;
    request.queue = [];
    request.errors = 0;
    ajaxCalls.length = 0;
    localStorage.clear();
    await storageSessionInstance().clear();
    asRedesignedPage();

    // The fixture was captured on an AUD wallet.
    applyWallet({ wallet_currency: 21, wallet_country: 'AU' } as any);
});

afterEach(async () => {
    // Long enough for a queue to come out of the backoff two failures in a row put it in. A
    // queue left waiting when the fake clock goes would never take another task.
    if (vi.isFakeTimers()) {
        await vi.advanceTimersByTimeAsync(SETTLE_MS);
    }

    marketOverpricedQueue.kill();
    marketRemoveQueue.kill();
    marketRelistQueuedListings.clear();
    marketListingsRelistedAssets.length = 0;
    marketProgress.relistTotal = 0;
    marketProgress.relistDone = 0;
    setListingRemovedListener(null);
    steamWindow.g_steamID = legacySteamId;
    delete steamWindow.UserConfig;

    stopMounting?.();
    stopMounting = null;
    ($ as any).ajax = realAjax;
    marketListingsQueue.kill();
    marketLists.length = 0;
    setListingRecordSource(null);
    document.body.innerHTML = '';
    setPath('/market/');
    vi.useRealTimers();
});

test('each record becomes a row in the legacy class vocabulary', () => {
    answerPricingRequests();
    const panel = createListingsPanel();

    showListings(panel, [record('11'), record('22'), record('33')]);

    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_11', 'mylisting_22', 'mylisting_33']);

    const row = $('#mylisting_11', panel.root);

    assert.strictEqual($('#mylisting_11_name.market_listing_item_name', row).length, 1);
    assert.strictEqual($('.market_listing_item_name_link', row).text(), 'The Family');
    assert.strictEqual(
        $('.market_listing_item_name_link', row).attr('href'),
        '/market/listings/753/2280430-The%20Family',
    );
    assert.strictEqual(
        $('.market_listing_game_name', row).text(),
        'The Berlin Apartment Trading Card',
    );
    assert.strictEqual($('.market_listing_my_price .market_listing_price', row).length, 1);
    assert.strictEqual($('.market_listing_listed_date', row).length, 1);
    assert.strictEqual(
        $('.market_listing_edit_buttons.actual_content .market_listing_cancel_button', row).length,
        1,
    );
    assert.strictEqual($('.market_select_item', row).length, 1);

    assert.strictEqual($('.market_listing_see.list', panel.root).length, 1);
    assert.strictEqual($('.market_listing_table_header .search', panel.root).length, 1);
    assert.match($('.see_panel_caption', panel.root).text(), /Steam Economy Enhancer/);
});

test('a listing Steam sent twice is drawn once', () => {
    answerPricingRequests();
    const panel = createListingsPanel();

    showListings(panel, [record('11'), record('11')]);

    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_11']);
});

test('the asset lookup answers from the record, not from markup', () => {
    answerPricingRequests();
    const panel = createListingsPanel();

    showListings(panel, [record('11', { sellerPrice: 200 })]);

    assert.deepStrictEqual(getAssetInfoFromListingId('11'), {
        appid: '753',
        contextid: '6',
        assetid: 'asset-11',
        amount: 1,
        priceBuyer: 213,
        priceSeller: 200,
    });
});

test('the search box filters the rows', () => {
    answerPricingRequests();
    const panel = createListingsPanel();

    showListings(panel, [
        record('11', { name: 'Alpha' }),
        record('22', { name: 'Bravo' }),
        record('33', { name: 'Charlie' }),
    ]);

    marketLists[0].search('bravo');

    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_22']);
});

test('the price column sorts by the record price, whatever the cell says', () => {
    answerPricingRequests();
    const panel = createListingsPanel();

    showListings(panel, [
        record('11', { name: 'Alpha', sellerPrice: 1000 }),
        record('22', { name: 'Bravo', sellerPrice: 90 }),
        record('33', { name: 'Charlie', sellerPrice: 500 }),
    ]);

    // Text that would sort the other way round if anything parsed it.
    $('#mylisting_11 .market_listing_price', panel.root).text('1');
    $('#mylisting_22 .market_listing_price', panel.root).text('999');

    const priceHeader = $('.market_listing_table_header > span', panel.root).eq(1);

    // The panel opens sorted by name ascending, and a click on any column flips the direction,
    // as on the legacy page.
    priceHeader.trigger('click');
    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_11', 'mylisting_33', 'mylisting_22']);

    priceHeader.trigger('click');
    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_22', 'mylisting_33', 'mylisting_11']);
});

test('the date column sorts by when the listing was created, across a year boundary', () => {
    // 'd MMM' carries no year, so the cell text alone would put 5 Jan before 20 Dec.
    answerPricingRequests();
    const panel = createListingsPanel();

    showListings(panel, [
        record('11', { name: 'Alpha', createdAt: '2026-01-05T00:00:00Z' }),
        record('22', { name: 'Bravo', createdAt: '2025-12-20T00:00:00Z' }),
        record('33', { name: 'Charlie', createdAt: '2026-03-01T00:00:00Z' }),
    ]);

    const dateHeader = $('.market_listing_table_header > span', panel.root).eq(2);

    dateHeader.trigger('click');
    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_33', 'mylisting_11', 'mylisting_22']);

    dateHeader.trigger('click');
    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_22', 'mylisting_11', 'mylisting_33']);
});

test('a queued record is priced: the row gets its verdict and both grids', async () => {
    answerPricingRequests();

    const panel = createListingsPanel();

    showListings(panel, [record('11')]);
    await vi.advanceTimersByTimeAsync(10000);

    const row = $('#mylisting_11', panel.root);
    const priceGrid = $('.see_price_grid .see_grid_cell', row)
        .toArray()
        .map((el) => [$('.see_grid_label', el).text(), $('.see_grid_value', el).text()]);

    assert.ok(row.hasClass(VERDICT_OVERPRICED), 'listed at 105 against a lowest sell order of 100');
    // The fake page formats a price as its cents.
    assert.deepStrictEqual(priceGrid.slice(0, 3), [
        ['Listed', '105'],
        ['You get', '92'],
        ['Buy order', '80'],
    ]);
    assert.strictEqual($('.see_stats_grid .see_grid_cell', row).length, 4);
    assert.strictEqual($('.see_row_spinner', row).length, 0);
});

test('an item nobody has a buy order for shows the buy order as -, not as a price of 0', async () => {
    // Steam omits amtMaxBuyOrder when there are no buy orders, and buildOrderBook writes that
    // absence as 0 for the pricing code, so the label has to treat 0 as "none".
    answerPricingRequests(undefined, [], {
        amtMinSellOrder: '100',
        rgCompactBuyOrders: [],
        rgCompactSellOrders: [],
    });

    const panel = createListingsPanel();

    showListings(panel, [record('11')]);
    await vi.advanceTimersByTimeAsync(10000);

    const buyOrder = $('#mylisting_11 .see_price_grid .see_grid_cell', panel.root)
        .toArray()
        .map((el) => [$('.see_grid_label', el).text(), $('.see_grid_value', el).text()])
        .find(([label]) => label === 'Buy order');

    assert.deepStrictEqual(buyOrder, ['Buy order', '-']);
});

test('only active listings in the wallet currency are priced', async () => {
    const urls = answerPricingRequests();

    const foreign = record('44', { name: 'Foreign' });
    foreign.eCurrency = 1;

    const panel = createListingsPanel();

    showListings(panel, [
        record('11', { name: 'Live' }),
        record('22', { name: 'Held', category: 'onhold' }),
        record('33', { name: 'Unconfirmed', category: 'pendingconfirmation' }),
        foreign,
    ]);
    await vi.advanceTimersByTimeAsync(10000);

    assert.strictEqual($('.market_listing_row', panel.root).length, 4, 'all four are shown');
    assert.strictEqual($('.see_price_grid', panel.root).length, 1);
    assert.strictEqual($('#mylisting_11 .see_price_grid', panel.root).length, 1);
    assert.ok(urls.length > 0);
    assert.ok(
        urls.every((url) => !/Held|Unconfirmed|Foreign/.test(decodeURIComponent(url))),
        'nothing was asked of Steam about the listings that are not priced',
    );
});

test('the panel carries the legacy remove and relist buttons', () => {
    answerPricingRequests();
    const panel = createListingsPanel();

    assert.deepStrictEqual(
        $('.market_listing_buttons .item_market_action_button_contents', panel.root)
            .toArray()
            .map((el) => $(el).text()),
        [
            'Select all',
            'Remove selected',
            'Relist selected',
            'Relist overpriced (0)',
            'Select overpriced (0)',
        ],
    );
});

test('relist selected removes the listing, finds the item in the inventory and sells it at the queued price', async () => {
    const calls: any[] = [];

    answerPricingRequests(inventoryHolding('2280430-The Family', ['returned-1']), calls);

    const panel = await pricedPanel([record('11'), record('22', { name: 'Bravo' })]);
    const sellPrice = listingState.get('11').sellPrice;

    assert.ok(sellPrice > 0);
    calls.length = 0;

    tick(panel, '11');
    $('.relist_selected > span', panel.root).trigger('click');
    await vi.advanceTimersByTimeAsync(5000);

    assert.deepStrictEqual(paths(calls), [
        '/market/removelisting/11',
        `/inventory/${NEW_PAGE_STEAM_ID}/753/6`,
        '/market/sellitem/',
    ]);
    assert.strictEqual(calls[0].type, 'POST');
    assert.strictEqual(
        calls[1].url,
        `https://steamcommunity.com/inventory/${NEW_PAGE_STEAM_ID}/753/6?l=english&count=2000`,
    );
    assert.strictEqual(calls[1].type, 'GET');

    const sold = calls[2].data;

    assert.strictEqual(sold.assetid, 'returned-1');
    assert.strictEqual(sold.price, sellPrice);
    assert.strictEqual(sold.appid, '753');
    assert.strictEqual(sold.contextid, '6');
    assert.strictEqual(sold.amount, 1);
    assert.deepStrictEqual(marketListingsRelistedAssets, ['returned-1']);

    // The row and its record leave together, three seconds after the sell.
    await vi.advanceTimersByTimeAsync(5000);

    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_22']);
    assert.deepStrictEqual([...panel.store.keys()], ['22']);
    assert.match($('.see_panel_status', panel.root).text(), /^1 \[1\], Listed 105 · You get 92/);
});

test('a relist passes over a copy already relisted in this run', async () => {
    const calls: any[] = [];

    answerPricingRequests(
        inventoryHolding('2280430-The Family', ['returned-1', 'returned-2']),
        calls,
    );

    const panel = await pricedPanel([record('11')]);

    marketListingsRelistedAssets.push('returned-1');
    calls.length = 0;

    tick(panel, '11');
    $('.relist_selected > span', panel.root).trigger('click');
    await vi.advanceTimersByTimeAsync(5000);

    assert.strictEqual(calls.at(-1).url, 'https://steamcommunity.com/market/sellitem/');
    assert.strictEqual(calls.at(-1).data.assetid, 'returned-2');
});

test('a relist whose item is not in the inventory fails with nothing sold, and says the item is unlisted', async () => {
    const calls: any[] = [];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    answerPricingRequests(inventoryHolding('2280430-Not This One', ['returned-1']), calls);

    const panel = await pricedPanel([record('11')]);

    calls.length = 0;

    tick(panel, '11');
    $('.relist_selected > span', panel.root).trigger('click');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    // One removal, and the inventory read again by the single forced retry.
    assert.deepStrictEqual(paths(calls), [
        '/market/removelisting/11',
        `/inventory/${NEW_PAGE_STEAM_ID}/753/6`,
        `/inventory/${NEW_PAGE_STEAM_ID}/753/6`,
    ]);
    assert.strictEqual(
        $('#mylisting_11 .actual_content', panel.root).css('background'),
        $('<div>').css('background', COLOR_ERROR).css('background'),
    );
    assert.ok(panel.store.has('11'), 'the row stays, so does its record');
    assert.strictEqual(errors.mock.calls.length, 1);
    assert.match(
        String(errors.mock.calls[0][0]),
        /removed the listing of "The Family" \(2280430-The Family, listing 11\) but could not list it again/,
    );

    errors.mockRestore();
});

test('an inventory that will not load after the removal fails the relist and says the item is unlisted', async () => {
    const calls: any[] = [];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    answerPricingRequests(500, calls);

    const panel = await pricedPanel([record('11')]);

    calls.length = 0;

    tick(panel, '11');
    $('.relist_selected > span', panel.root).trigger('click');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    assert.deepStrictEqual(paths(calls), [
        '/market/removelisting/11',
        `/inventory/${NEW_PAGE_STEAM_ID}/753/6`,
        `/inventory/${NEW_PAGE_STEAM_ID}/753/6`,
    ]);
    assert.strictEqual(
        $('#mylisting_11 .actual_content', panel.root).css('background'),
        $('<div>').css('background', COLOR_ERROR).css('background'),
    );
    assert.strictEqual(errors.mock.calls.length, 1);
    assert.match(String(errors.mock.calls[0][0]), /"The Family".*sell it again by hand/);

    errors.mockRestore();
});

test('a relist with no Steam id to look the inventory up under stops before removing the listing', async () => {
    const calls: any[] = [];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    answerPricingRequests(undefined, calls);

    const panel = await pricedPanel([record('11')]);

    delete steamWindow.UserConfig;
    calls.length = 0;

    tick(panel, '11');
    $('.relist_selected > span', panel.root).trigger('click');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    assert.deepStrictEqual(paths(calls), []);
    assert.strictEqual(errors.mock.calls.length, 0, 'nothing was removed, so nothing to report');

    errors.mockRestore();
});

test('remove selected removes the listing and drops its row and its record', async () => {
    const calls: any[] = [];

    answerPricingRequests(undefined, calls);

    const panel = await pricedPanel([record('11'), record('22', { name: 'Bravo' })]);

    calls.length = 0;

    tick(panel, '22');
    $('.remove_selected > span', panel.root).trigger('click');
    await vi.advanceTimersByTimeAsync(10000);

    assert.deepStrictEqual(paths(calls), ['/market/removelisting/22']);
    assert.strictEqual(calls[0].type, 'POST');
    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_11']);
    assert.strictEqual(getListingFromLists('22'), undefined);
    assert.deepStrictEqual([...panel.store.keys()], ['11']);
    assert.match($('.see_panel_status', panel.root).text(), /^1 \[1\], Listed 105 · You get 92/);
});

test('relist overpriced relists every overpriced row and no other', async () => {
    const calls: any[] = [];

    answerPricingRequests(inventoryHolding('2280430-The Family', ['returned-1']), calls);

    // 22 is listed under the lowest sell order, so it is not overpriced.
    const panel = await pricedPanel([
        record('11'),
        record('22', { name: 'Bravo', sellerPrice: 50 }),
    ]);

    assert.ok($('#mylisting_11', panel.root).hasClass(VERDICT_OVERPRICED));
    assert.ok(!$('#mylisting_22', panel.root).hasClass(VERDICT_OVERPRICED));
    calls.length = 0;

    $('.relist_overpriced > span', panel.root).trigger('click');
    await vi.advanceTimersByTimeAsync(5000);

    assert.deepStrictEqual(paths(calls), [
        '/market/removelisting/11',
        `/inventory/${NEW_PAGE_STEAM_ID}/753/6`,
        '/market/sellitem/',
    ]);
});

test('automatic relisting relists an overpriced listing on the redesigned page when the setting is on', async () => {
    localStorage.setItem('SETTING_RELIST_AUTOMATICALLY', '1');

    const calls: any[] = [];

    answerPricingRequests(inventoryHolding('2280430-The Family', ['returned-1']), calls);
    await pricedPanel([record('11')]);

    assert.ok(paths(calls).includes('/market/removelisting/11'), `got ${paths(calls).join(', ')}`);
    assert.strictEqual(calls.at(-1).url, 'https://steamcommunity.com/market/sellitem/');
    assert.strictEqual(calls.at(-1).data.assetid, 'returned-1');
    assert.strictEqual(calls.at(-1).data.price, listingState.get('11').sellPrice);
});

test('with automatic relisting off an overpriced listing is priced and left alone', async () => {
    localStorage.setItem('SETTING_RELIST_AUTOMATICALLY', '0');

    const calls: any[] = [];

    answerPricingRequests(undefined, calls);

    const panel = await pricedPanel([record('11')]);

    assert.ok($('#mylisting_11', panel.root).hasClass(VERDICT_OVERPRICED));
    assert.ok(calls.length > 0);
    assert.ok(
        calls.every((settings) => !/removelisting|sellitem|\/inventory\//.test(settings.url)),
        `only pricing reads may reach Steam, got ${paths(calls).join(', ')}`,
    );
});

test('select all ticks every row and the button offers to undo it', () => {
    answerPricingRequests();
    const panel = createListingsPanel();

    document.body.append(panel.root);
    showListings(panel, [record('11'), record('22', { name: 'Bravo' })]);

    $('.select_all > span', panel.root).trigger('click');

    assert.strictEqual($('.market_select_item:checked', panel.root).length, 2);
    assert.strictEqual($('.select_all > span', panel.root).text(), 'Deselect all');
});

test('the mounter puts the panel after the tab bar and puts the same element back when React drops it', async () => {
    renderMarketPage();
    setPath('/market/activelistings');

    const root = document.createElement('div');
    let mounts = 0;

    stopMounting = keepPanelMounted(root, () => (mounts += 1));

    assert.strictEqual(root.previousElementSibling, document.getElementById('tabs'));
    assert.strictEqual(mounts, 1);

    root.remove();
    await vi.waitFor(() => assert.ok(root.isConnected));

    assert.strictEqual(root.previousElementSibling, document.getElementById('tabs'));
    assert.strictEqual(mounts, 2);
});

test('the mounter takes the panel out on another tab and returns it on the way back', async () => {
    renderMarketPage();
    setPath('/market/activelistings');

    const root = document.createElement('div');

    stopMounting = keepPanelMounted(root);
    assert.ok(root.isConnected);

    // A client route change: the path changes and React swaps the content.
    setPath('/market/buyorders');
    document.getElementById('content')!.innerHTML = '<p>buy orders</p>';
    await vi.waitFor(() => assert.strictEqual(root.isConnected, false));

    setPath('/market/activelistings');
    document.getElementById('content')!.innerHTML = '<p>sell listings</p>';
    await vi.waitFor(() => assert.ok(root.isConnected));
});

test('the mounter waits off the page until the route is activelistings', async () => {
    renderMarketPage();
    setPath('/market/history');

    const root = document.createElement('div');
    let mounts = 0;

    stopMounting = keepPanelMounted(root, () => (mounts += 1));
    assert.strictEqual(root.isConnected, false);
    assert.strictEqual(mounts, 0);

    setPath('/market/activelistings/');
    document.getElementById('content')!.innerHTML = '<p>sell listings</p>';
    await vi.waitFor(() => assert.ok(root.isConnected));
});

// Steam's list as the page has it: the content area after the tab bar, holding listing links.
function renderSteamList() {
    document.getElementById('content')!.innerHTML =
        '<div><a href="https://steamcommunity.com/market/listings/753/1-Card">Card</a></div>';
}

test("Steam's own list under the panel is hidden, and stays hidden when React rebuilds it", async () => {
    renderMarketPage();
    setPath('/market/activelistings');
    renderSteamList();

    const panel = createListingsPanel();

    stopMounting = keepPanelMounted(panel.root);
    const stopHiding = keepSteamListHidden(panel.root);

    try {
        assert.strictEqual(document.getElementById('content')!.style.display, 'none');

        // React swaps the list element for a new one.
        const rebuilt = document.createElement('div');
        rebuilt.innerHTML = '<a href="/market/listings/753/2-Card">Card</a>';
        document.getElementById('content')!.replaceWith(rebuilt);

        await vi.waitFor(() => assert.strictEqual(rebuilt.style.display, 'none'));
    } finally {
        stopHiding();
    }
});

test("the toggle shows Steam's list and hides it again", () => {
    renderMarketPage();
    setPath('/market/activelistings');
    renderSteamList();

    const panel = createListingsPanel();

    stopMounting = keepPanelMounted(panel.root);
    const stopHiding = keepSteamListHidden(panel.root);
    const steamList = document.getElementById('content')!;
    const toggle = $('.see_steam_list_toggle', panel.root);

    try {
        toggle.trigger('click');
        assert.strictEqual(steamList.style.display, '');
        assert.strictEqual(toggle.text(), "Hide Steam's list");

        toggle.trigger('click');
        assert.strictEqual(steamList.style.display, 'none');
        assert.strictEqual(toggle.text(), "Show Steam's list");
    } finally {
        stopHiding();
    }
});

test('the panel fetches the active listings once it is on the page and draws them', async () => {
    renderMarketPage();
    setPath('/market/activelistings');

    // A EUR wallet against the fixture's AUD listing: the row is drawn but not priced, so the
    // listings request is the only one this test has to answer.
    applyWallet({ wallet_currency: 3, wallet_country: 'NL' } as any);

    const panel = initializeListingsPanel();

    await vi.waitFor(() => assert.strictEqual(ajaxCalls.length, 1));

    const settings: any = ajaxCalls[0];

    assert.match(settings.url, /\/market\/actions\?q=QueryMyListings/);
    assert.match(decodeURIComponent(settings.url), /"category":"active"/);

    settings.success(structuredClone(fixture), 'success', { status: 200 });

    await vi.waitFor(() => assert.strictEqual($('.market_listing_row', panel.root).length, 1));
    assert.strictEqual(panel.store.size, 1);
    assert.match($('.see_panel_status', panel.root).text(), /^1 \[1\], Listed 105 · You get 92/);
});

test('a failed fetch says so in the panel and draws nothing', async () => {
    renderMarketPage();
    setPath('/market/activelistings');

    const panel = initializeListingsPanel();

    await vi.waitFor(() => assert.strictEqual(ajaxCalls.length, 1));
    (ajaxCalls[0] as any).error({ status: 500, responseText: '' }, 'error', '');

    await vi.waitFor(() =>
        assert.match($('.see_panel_status', panel.root).text(), /Could not load your listings/),
    );
    assert.strictEqual($('.market_listing_row', panel.root).length, 0);
});

test('a later page joins the one list, sorted in with the first page, searchable and priced', async () => {
    answerPricingRequests();
    const panel = createListingsPanel();

    showListings(panel, [record('11', { name: 'Charlie' }), record('22', { name: 'Alpha' })]);
    showListings(panel, [record('33', { name: 'Bravo' })]);

    assert.strictEqual(marketLists.length, 1, 'one list for the panel');
    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_22', 'mylisting_33', 'mylisting_11']);

    marketLists[0].search('bravo');
    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_33']);
    marketLists[0].search('');

    await vi.advanceTimersByTimeAsync(20000);
    assert.ok(
        $('#mylisting_33', panel.root).hasClass(VERDICT_OVERPRICED),
        'the later row is priced',
    );
});

test('a search typed before a later page arrives still applies to its rows', () => {
    answerPricingRequests();
    const panel = createListingsPanel();

    showListings(panel, [record('11', { name: 'Alpha' })]);
    $('.search', panel.root).val('bravo');
    marketLists[0].search('bravo');

    showListings(panel, [record('22', { name: 'Bravo' }), record('33', { name: 'Charlie' })]);

    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_22']);
});

test('a later page keeps the column and direction the user sorted by', () => {
    answerPricingRequests();
    const panel = createListingsPanel();

    showListings(panel, [
        record('11', { name: 'Alpha', sellerPrice: 1000 }),
        record('22', { name: 'Bravo', sellerPrice: 90 }),
    ]);

    const priceHeader = $('.market_listing_table_header > span', panel.root).eq(1);
    priceHeader.trigger('click');
    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_11', 'mylisting_22']);

    showListings(panel, [record('33', { name: 'Charlie', sellerPrice: 500 })]);

    assert.deepStrictEqual(rowIds(panel.root), ['mylisting_11', 'mylisting_33', 'mylisting_22']);
    assert.match(priceHeader.text(), /▼/, 'the arrow still says descending');
});

test('the first page is drawn while the next loads, and stays when the next fails', async () => {
    renderMarketPage();
    setPath('/market/activelistings');

    // A EUR wallet against the fixture's AUD listing: drawn but not priced, so the listing pages
    // are the only requests.
    applyWallet({ wallet_currency: 3, wallet_country: 'NL' } as any);

    const panel = initializeListingsPanel();

    await vi.waitFor(() => assert.strictEqual(ajaxCalls.length, 1));

    const firstPage = structuredClone(fixture) as any;
    firstPage.data.cTotal = 51;
    (ajaxCalls[0] as any).success(firstPage, 'success', { status: 200 });
    (ajaxCalls[0] as any).complete({ status: 200 }, 'success');

    await vi.waitFor(() => assert.strictEqual($('.market_listing_row', panel.root).length, 1));
    assert.match($('.see_panel_status', panel.root).text(), /Loading more…$/);

    await vi.waitFor(() => assert.strictEqual(ajaxCalls.length, 2), { timeout: 3000 });
    assert.match(decodeURIComponent((ajaxCalls[1] as any).url), /qp=\[50,50,/);
    (ajaxCalls[1] as any).error({ status: 500, responseText: '' }, 'error', '');

    await vi.waitFor(() =>
        assert.match(
            $('.see_panel_status', panel.root).text(),
            /^Showing 1 listings, but could not load the rest/,
        ),
    );
    assert.strictEqual($('.market_listing_row', panel.root).length, 1);
});

test('the first page Steam rendered the page with is drawn without asking for it again', async () => {
    renderMarketPage();
    setPath('/market/activelistings');
    applyWallet({ wallet_currency: 3, wallet_country: 'NL' } as any);
    steamWindow.SSR = {
        renderContext: {
            queryData: JSON.stringify({
                queries: [
                    {
                        queryKey: ['listings', { category: 'active', bGetAllData: true }, 0, 50],
                        state: { data: structuredClone(fixture).data, dataUpdatedAt: Date.now() },
                    },
                ],
            }),
        },
    };

    try {
        const panel = initializeListingsPanel();

        await vi.waitFor(() => assert.strictEqual($('.market_listing_row', panel.root).length, 1));
        assert.strictEqual(ajaxCalls.length, 0, 'no request for the page Steam already sent');
        assert.match($('.see_panel_status', panel.root).text(), /^1 \[1\], Listed 105/);
    } finally {
        delete steamWindow.SSR;
    }
});

test('the mounter finds the tab bar from relative tab links too, and passes over a language link', async () => {
    renderMarketPage({ relativeTabLinks: true });
    document
        .getElementById('app')!
        .insertAdjacentHTML(
            'afterbegin',
            '<div id="languages"><a href="https://steamcommunity.com/market/buyorders?l=german">Deutsch</a></div>',
        );
    setPath('/market/activelistings');

    const panel = createListingsPanel();
    stopMounting = keepPanelMounted(panel.root);

    await vi.waitFor(() => assert.ok(panel.root.isConnected));
    assert.strictEqual(panel.root.previousElementSibling?.id, 'tabs');
});
