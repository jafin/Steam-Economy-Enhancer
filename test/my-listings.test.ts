import { test, beforeEach, afterEach, vi } from 'vitest';
import assert from 'node:assert';
import { ERROR_DATA, ERROR_FAILED, ERROR_SUCCESS } from '../src/constants.ts';
import {
    fetchMyBuyOrders,
    fetchMyListings,
    renderedFirstPage,
    parseBuyOrder,
    parseSellListing,
} from '../src/market/myListings.ts';
import { request } from '../src/net/request.ts';

import fixture from './fixtures/query-my-listings.json';
const rawListing: any = (fixture as any).data.rgItems[0];

beforeEach(() => {
    request.pending = false;
    request.queue = [];
    request.errors = 0;
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

// A transport that answers each call from a script, recording the settings it was given.
function pagedTransport(responses: any[]) {
    const calls: any[] = [];
    const transport = (settings: any) => {
        const response = responses[calls.length];

        calls.push(settings);

        if (response.status && response.status >= 400) {
            const xhr = { status: response.status, responseText: '' };

            settings.error(xhr, 'error', '');
            settings.complete(xhr, 'error');
            return;
        }

        const xhr = { status: 200, responseText: '' };

        settings.success({ data: response }, 'success', xhr);
        settings.complete(xhr, 'success');
    };

    return { transport, calls };
}

function listings(count: number, firstId = 1) {
    return Array.from({ length: count }, (_, i) => {
        const copy = structuredClone(rawListing);

        copy.listing.listingid = String(firstId + i);

        return copy;
    });
}

function page(rgItems: any[], cTotal: number, eResult = 1) {
    return { eResult, rgItems, cTotal };
}

function runFetch(call: (done: (err: any, result: any) => void) => void) {
    let outcome: any;

    call((err, result) => {
        outcome = { err, result };
    });
    vi.runAllTimers();

    return outcome;
}

function pageOf(call: any) {
    return JSON.parse(decodeURIComponent(new URL(call.url).searchParams.get('qp') as string));
}

test('the captured listing parses into the record Steam shows', () => {
    const listing = parseSellListing(rawListing, 'active');

    assert.ok(listing);
    assert.strictEqual(listing.listingId, '1000000');
    assert.strictEqual(listing.appid, 753);
    assert.strictEqual(listing.contextid, '6');
    assert.strictEqual(listing.assetid, '1000001');
    assert.strictEqual(listing.amount, 1);
    assert.strictEqual(listing.sellerPrice, 92);
    assert.strictEqual(listing.buyerPrice, 105);
    assert.strictEqual(listing.eCurrency, 21);
    assert.strictEqual(listing.createdAt, 1795836504000);
    assert.strictEqual(listing.hasPendingPriceChange, false);
    assert.strictEqual(listing.timeCanReprice, 0);
    assert.strictEqual(listing.category, 'active');
    assert.strictEqual(listing.marketLow, 105);
    assert.strictEqual(listing.recentPrice, 64);
    assert.strictEqual(listing.description.market_hash_name, '2280430-The Family');
    assert.strictEqual(listing.description.market_fee_app, 2280430);
});

test('a stack of items takes its quantity from the asset amount', () => {
    const raw = structuredClone(rawListing);

    raw.listing.asset.amount = '7';

    assert.strictEqual(parseSellListing(raw, 'active')?.amount, 7);
});

test('a listing without market_low or recent_price has neither on the record', () => {
    const raw = structuredClone(rawListing);

    delete raw.market_low;
    delete raw.recent_price;

    const listing = parseSellListing(raw, 'active');

    assert.ok(listing);
    assert.ok(!('marketLow' in listing));
    assert.ok(!('recentPrice' in listing));
});

test('malformed listings parse to null rather than throwing', () => {
    const noPrice = structuredClone(rawListing);
    const noDescription = structuredClone(rawListing);

    delete noPrice.listing.original_price_per_unit;
    delete noDescription.description;

    assert.strictEqual(parseSellListing(noPrice, 'active'), null);
    assert.strictEqual(parseSellListing(noDescription, 'active'), null);
    assert.strictEqual(parseSellListing(null, 'active'), null);
    assert.strictEqual(parseSellListing({}, 'active'), null);
});

// Paging, the URL and the header are steam/rpc.ts's, tested in steam-rpc.test.ts. What is left
// here is what this module tells it: the method, the arguments, the declined rule, the parse.
test('listings ask QueryMyListings for all data in one category, and parse each as that category', () => {
    const bad = structuredClone(rawListing);

    delete bad.listing.asset;

    const { transport, calls } = pagedTransport([
        page([...listings(1), bad, ...listings(1, 2)], 3),
    ]);

    const { err, result } = runFetch((done) => fetchMyListings('onhold', done, { transport }));

    assert.strictEqual(err, ERROR_SUCCESS);
    assert.ok(
        calls[0].url.startsWith('https://steamcommunity.com/market/actions?q=QueryMyListings&'),
    );
    assert.deepStrictEqual(pageOf(calls[0]), [0, 50, { bGetAllData: true, category: 'onhold' }]);
    assert.deepStrictEqual(
        result.items.map((l: any) => [l.listingId, l.category]),
        [
            ['1', 'onhold'],
            ['2', 'onhold'],
        ],
    );
    assert.strictEqual(result.skipped, 1);
    assert.strictEqual(result.total, 3);
});

test('an eResult other than 1 is a data failure, not an empty list', () => {
    const { transport } = pagedTransport([page([], 0, 8)]);

    const { err, result } = runFetch((done) => fetchMyListings('active', done, { transport }));

    assert.strictEqual(err, ERROR_DATA);
    assert.strictEqual(result, null);
});

test('a failed request is reported as a request failure', () => {
    const { transport } = pagedTransport([{ status: 400 }]);

    const { err, result } = runFetch((done) => fetchMyListings('active', done, { transport }));

    assert.strictEqual(err, ERROR_FAILED);
    assert.strictEqual(result, null);
});

test('buy orders parse from the fields the Steam bundle reads', () => {
    const raw = {
        description: rawListing.description,
        order: {
            buy_orderid: '555',
            price: '120',
            quantity: '4',
            quantity_remaining: '3',
            wallet_currency: '21',
        },
    };

    assert.deepStrictEqual(parseBuyOrder(raw), {
        buyOrderId: '555',
        price: 120,
        quantity: 4,
        quantityRemaining: 3,
        walletCurrency: 21,
        description: rawListing.description,
    });
    assert.strictEqual(parseBuyOrder({ description: rawListing.description }), null);
});

test('buy orders ask QueryMyBuyOrders with true for all data, and parse each order', () => {
    const order = {
        description: rawListing.description,
        order: {
            buy_orderid: '1',
            price: '120',
            quantity: '1',
            quantity_remaining: '1',
            wallet_currency: '21',
        },
    };
    const { transport, calls } = pagedTransport([{ eResult: 1, rgItems: [order], cTotal: 1 }]);

    const { err, result } = runFetch((done) => fetchMyBuyOrders(done, transport));

    assert.strictEqual(err, ERROR_SUCCESS);
    assert.ok(calls[0].url.includes('/market/actions?q=QueryMyBuyOrders&'));
    assert.deepStrictEqual(pageOf(calls[0]), [0, 50, true]);
    assert.deepStrictEqual(
        result.items.map((o: any) => o.buyOrderId),
        ['1'],
    );
});

// Steam's page is rendered with the first page of each category in its react-query cache.
const steamWindow: any = (globalThis as any).unsafeWindow;
const NOW = 1_800_000_000_000;

function renderWith(queries: { queryKey: unknown; data: unknown; updatedAt: number }[]) {
    steamWindow.SSR = {
        renderContext: {
            queryData: JSON.stringify({
                mutations: [],
                queries: queries.map(({ queryKey, data, updatedAt }) => ({
                    queryKey,
                    state: { data, dataUpdatedAt: updatedAt },
                })),
            }),
        },
    };
}

const activeKey = ['listings', { category: 'active', bGetAllData: true }, 0, 50];

test('the rendered first page of a category is used while it is fresh', () => {
    renderWith([
        {
            queryKey: ['listings', { category: 'active', bGetAllData: false }, 0, 50],
            data: 'counts',
            updatedAt: NOW,
        },
        { queryKey: activeKey, data: 'active page', updatedAt: NOW - 30_000 },
    ]);

    assert.strictEqual(renderedFirstPage('active', NOW), 'active page');
    assert.strictEqual(renderedFirstPage('onhold', NOW), undefined);

    delete steamWindow.SSR;
});

test('a rendered first page more than a minute old is not used', () => {
    renderWith([{ queryKey: activeKey, data: 'active page', updatedAt: NOW - 61_000 }]);

    assert.strictEqual(renderedFirstPage('active', NOW), undefined);

    delete steamWindow.SSR;
});

test('a page with no render payload, or one that does not parse, has no rendered first page', () => {
    assert.strictEqual(renderedFirstPage('active', NOW), undefined);

    steamWindow.SSR = { renderContext: { queryData: '{not json' } };
    assert.strictEqual(renderedFirstPage('active', NOW), undefined);

    delete steamWindow.SSR;
});
