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
import { VERDICT_OVERPRICED } from '../src/constants.ts';
import { getAssetInfoFromListingId, setListingRecordSource } from '../src/market/assets.ts';
import { marketListingsQueue } from '../src/market/listings.ts';
import { parseSellListing, type SellListing } from '../src/market/myListings.ts';
import {
    createListingsPanel,
    initializeListingsPanel,
    keepPanelMounted,
    showListings,
} from '../src/market/panel.ts';
import { marketLists } from '../src/market/rows.ts';
import { request } from '../src/net/request.ts';
import { applyWallet } from '../src/steam/currency.ts';
import { storageSessionInstance } from '../src/storage/session.ts';
import { ajaxCalls } from './fakes/ajax.ts';

import fixture from './fixtures/query-my-listings.json';
const rawListing: any = (fixture as any).data.rgListings[0];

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
function answerPricingRequests() {
    vi.useFakeTimers();

    const urls: string[] = [];

    ($ as any).ajax = (settings: any) => {
        urls.push(settings.url);

        const xhr = { status: 200, responseText: '' };
        const data = settings.url.includes('/market/pricehistory/')
            ? { success: true, prices: [] }
            : {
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
function renderMarketPage() {
    document.body.innerHTML = `
        <div id="app">
            <div id="tabs">
                <a href="activelistings">Sell listings</a>
                <a href="buyorders">Buy orders</a>
                <a href="history">History</a>
            </div>
            <div id="content"></div>
        </div>`;
}

const rowIds = (root: HTMLElement) =>
    $('.market_listing_row', root)
        .toArray()
        .map((el) => el.id);

const realAjax = ($ as any).ajax;
let stopMounting: (() => void) | null = null;

beforeEach(async () => {
    request.pending = false;
    request.queue = [];
    request.errors = 0;
    ajaxCalls.length = 0;
    localStorage.clear();
    await storageSessionInstance().clear();

    // The fixture was captured on an AUD wallet.
    applyWallet({ wallet_currency: 21, wallet_country: 'AU' } as any);
});

afterEach(async () => {
    if (vi.isFakeTimers()) {
        await vi.advanceTimersByTimeAsync(10000);
    }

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

test('the panel offers no way to remove or relist, and never asks Steam to', async () => {
    // Automatic relisting on: on a legacy page an overpriced verdict would queue a relist.
    localStorage.setItem('SETTING_RELIST_AUTOMATICALLY', '1');
    const urls = answerPricingRequests();

    const panel = createListingsPanel();

    document.body.append(panel.root);
    showListings(panel, [record('11'), record('22', { name: 'Bravo' })]);
    await vi.advanceTimersByTimeAsync(10000);

    assert.ok($('#mylisting_11', panel.root).hasClass(VERDICT_OVERPRICED));
    assert.strictEqual(
        $('.remove_selected, .relist_selected, .relist_overpriced, .market_relist_auto', panel.root)
            .length,
        0,
    );
    assert.doesNotMatch($(panel.root).text(), /remove|relist/i);

    // Every control the panel does have, exercised with everything selected.
    $('.market_listing_buttons .item_market_action_button_contents', panel.root).trigger('click');
    $('.market_overpriced_filter', panel.root).prop('checked', true).trigger('change');
    await vi.advanceTimersByTimeAsync(10000);

    assert.ok(urls.length > 0);
    assert.ok(
        urls.every((url) => !/removelisting|sellitem|cancelbuyorder/i.test(url)),
        `only pricing reads may reach Steam, got ${urls.join(', ')}`,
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
