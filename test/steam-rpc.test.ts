import { test, beforeEach, afterEach, vi } from 'vitest';
import assert from 'node:assert';
import { ERROR_DATA, ERROR_FAILED, ERROR_SUCCESS } from '../src/constants.ts';
import { request } from '../src/net/request.ts';
import { marketRpcUrl, queryMarketRpc, queryMarketRpcPages } from '../src/steam/rpc.ts';

beforeEach(() => {
    request.pending = false;
    request.queue = [];
    request.errors = 0;
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

// A transport that answers each call from a script, wrapping each answer in Steam's {data}
// envelope, and recording the settings it was given. `{status}` answers with that HTTP error.
function scriptedTransport(responses: any[]) {
    const calls: any[] = [];
    const transport = (settings: any) => {
        const response = responses[calls.length];

        calls.push(settings);

        if (response?.status >= 400) {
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

function run(call: (done: (...args: any[]) => void) => void) {
    let outcome: any[] = [];

    call((...args) => {
        outcome = args;
    });
    vi.runAllTimers();

    return outcome;
}

function argsOf(call: any) {
    return JSON.parse(decodeURIComponent(new URL(call.url).searchParams.get('qp') as string));
}

// Elements that parse to themselves, except null, which is skipped.
const identity = (raw: unknown) => raw;
const declinedUnlessOk = (payload: Record<string, unknown>) => payload.eResult !== 1;

function page(rgItems: unknown[], cTotal: number, eResult = 1) {
    return { eResult, rgItems, cTotal };
}

function numbers(count: number, first = 1) {
    return Array.from({ length: count }, (_, i) => first + i);
}

function pagesOf(method = 'QueryMyListings') {
    return { method, extraArgs: ['extra'], declined: declinedUnlessOk, parse: identity };
}

test('the URL is the market prefix, the route, the method and the JSON-encoded arguments', () => {
    assert.strictEqual(
        marketRpcUrl('actions', 'QueryMyListings', [0, 50, { category: 'active' }]),
        'https://steamcommunity.com/market/actions?q=QueryMyListings&qp=' +
            encodeURIComponent('[0,50,{"category":"active"}]'),
    );
    assert.strictEqual(
        marketRpcUrl('orderbook', 'Load', [753, 'Sack of Gems']),
        'https://steamcommunity.com/market/orderbook?q=Load&qp=' +
            encodeURIComponent('[753,"Sack of Gems"]'),
    );
});

test('a query is a GET for JSON with the queryAction header, and read() sees what is under data', () => {
    const { transport, calls } = scriptedTransport([{ wallet_info: { wallet_currency: 21 } }]);
    let seen: unknown;

    const [errorCode, value] = run((done) =>
        queryMarketRpc(
            'actions',
            'QueryUserBillingInfo',
            [],
            (payload) => {
                seen = payload;
                return (payload as any).wallet_info;
            },
            done,
            transport,
        ),
    );

    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].type, 'GET');
    assert.strictEqual(calls[0].dataType, 'json');
    assert.deepStrictEqual(calls[0].headers, { 'x-valve-request-type': 'queryAction' });
    assert.deepStrictEqual(seen, { wallet_info: { wallet_currency: 21 } });
    assert.strictEqual(errorCode, ERROR_SUCCESS);
    assert.deepStrictEqual(value, { wallet_currency: 21 });
});

test('read() returning null is Steam declining, reported as ERROR_DATA', () => {
    const { transport } = scriptedTransport([{ success: false }]);

    const [errorCode, value] = run((done) =>
        queryMarketRpc('actions', 'QueryUserBillingInfo', [], () => null, done, transport),
    );

    assert.strictEqual(errorCode, ERROR_DATA);
    assert.strictEqual(value, null);
});

test("a failed request is ERROR_FAILED, and request()'s error, with its status, is passed on", () => {
    const { transport } = scriptedTransport([{ status: 404 }]);

    const [errorCode, value, error] = run((done) =>
        queryMarketRpc('actions', 'QueryUserBillingInfo', [], identity, done, transport),
    );

    assert.strictEqual(errorCode, ERROR_FAILED);
    assert.strictEqual(value, null);
    assert.match(error.message, /404/);
});

test('one page under cTotal is asked for once, as (0, 50) followed by the extra arguments', () => {
    const { transport, calls } = scriptedTransport([page(numbers(3), 3)]);

    const [errorCode, result] = run((done) => queryMarketRpcPages(pagesOf(), done, transport));

    assert.strictEqual(errorCode, ERROR_SUCCESS);
    assert.deepStrictEqual(argsOf(calls[0]), [0, 50, 'extra']);
    assert.deepStrictEqual(result, { items: [1, 2, 3], skipped: 0, total: 3 });
});

test('a 52-item total pages (0, 50) then (50, 50) and keeps order', () => {
    const { transport, calls } = scriptedTransport([
        page(numbers(50, 1), 52),
        page(numbers(2, 51), 52),
    ]);

    const [errorCode, result] = run((done) => queryMarketRpcPages(pagesOf(), done, transport));

    assert.strictEqual(errorCode, ERROR_SUCCESS);
    assert.deepStrictEqual(
        calls.map((c) => argsOf(c).slice(0, 2)),
        [
            [0, 50],
            [50, 50],
        ],
    );
    assert.deepStrictEqual(result.items, numbers(52));
    assert.strictEqual(result.total, 52);
});

test('paging advances 50 at a time until cTotal is covered, and never asks past it', () => {
    const { transport, calls } = scriptedTransport([
        page(numbers(50, 1), 150),
        page(numbers(50, 51), 150),
        page(numbers(50, 101), 150),
    ]);

    const [, result] = run((done) => queryMarketRpcPages(pagesOf(), done, transport));

    // An exact multiple of 50 must not ask for (150, 50): Steam answers a start past the end
    // with HTTP 400, and those count towards request()'s breaker.
    assert.deepStrictEqual(
        calls.map((c) => argsOf(c).slice(0, 2)),
        [
            [0, 50],
            [50, 50],
            [100, 50],
        ],
    );
    assert.strictEqual(result.items.length, 150);
});

test('an empty page stops paging even when cTotal says there is more', () => {
    const { transport, calls } = scriptedTransport([page(numbers(50), 80), page([], 80)]);

    const [errorCode, result] = run((done) => queryMarketRpcPages(pagesOf(), done, transport));

    assert.strictEqual(errorCode, ERROR_SUCCESS);
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(result.items.length, 50);
});

test('a missing cTotal stops after the first page rather than guessing at another', () => {
    const { transport, calls } = scriptedTransport([{ eResult: 1, rgItems: numbers(50) }]);

    const [errorCode, result] = run((done) => queryMarketRpcPages(pagesOf(), done, transport));

    assert.strictEqual(errorCode, ERROR_SUCCESS);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(result.total, 50);
});

test('an element that does not parse is skipped and counted, and the rest still arrive', () => {
    const { transport } = scriptedTransport([page([1, null, 3], 3)]);

    const [errorCode, result] = run((done) => queryMarketRpcPages(pagesOf(), done, transport));

    assert.strictEqual(errorCode, ERROR_SUCCESS);
    assert.deepStrictEqual(result, { items: [1, 3], skipped: 1, total: 3 });
});

test('a declined page is ERROR_DATA, not an empty list', () => {
    const { transport } = scriptedTransport([page([], 0, 8)]);

    const [errorCode, result] = run((done) => queryMarketRpcPages(pagesOf(), done, transport));

    assert.strictEqual(errorCode, ERROR_DATA);
    assert.strictEqual(result, null);
});

test('a page without an rgItems list is ERROR_DATA', () => {
    const { transport } = scriptedTransport([{ eResult: 1, cTotal: 3 }]);

    const [errorCode] = run((done) => queryMarketRpcPages(pagesOf(), done, transport));

    assert.strictEqual(errorCode, ERROR_DATA);
});

test('a failed page is ERROR_FAILED, and what earlier pages brought is not reported', () => {
    const { transport } = scriptedTransport([page(numbers(50), 80), { status: 400 }]);

    const [errorCode, result] = run((done) => queryMarketRpcPages(pagesOf(), done, transport));

    assert.strictEqual(errorCode, ERROR_FAILED);
    assert.strictEqual(result, null);
});

test('each page is reported as it arrives, before the next is asked for', () => {
    const { transport, calls } = scriptedTransport([
        page([1, null, 3], 52),
        page(numbers(2, 51), 52),
    ]);
    const seen: { items: unknown[]; skipped: number; requestsSoFar: number }[] = [];

    const [errorCode, result] = run((done) =>
        queryMarketRpcPages(
            {
                ...pagesOf(),
                onPage: (items, skipped) =>
                    seen.push({ items, skipped, requestsSoFar: calls.length }),
            },
            done,
            transport,
        ),
    );

    assert.strictEqual(errorCode, ERROR_SUCCESS);
    assert.deepStrictEqual(seen, [
        { items: [1, 3], skipped: 1, requestsSoFar: 1 },
        { items: [51, 52], skipped: 0, requestsSoFar: 2 },
    ]);
    assert.deepStrictEqual(result, { items: [1, 3, 51, 52], skipped: 1, total: 52 });
});

test('a first page the caller already holds is used, and paging asks only from 50 on', () => {
    const { transport, calls } = scriptedTransport([page(numbers(2, 51), 52)]);

    const [errorCode, result] = run((done) =>
        queryMarketRpcPages({ ...pagesOf(), firstPage: page(numbers(50, 1), 52) }, done, transport),
    );

    assert.strictEqual(errorCode, ERROR_SUCCESS);
    assert.deepStrictEqual(
        calls.map((c) => argsOf(c).slice(0, 2)),
        [[50, 50]],
    );
    assert.deepStrictEqual(result.items, numbers(52));
});

test('a held first page that would not pass as an answer is ignored and asked for', () => {
    const { transport, calls } = scriptedTransport([page(numbers(3), 3)]);

    const [errorCode, result] = run((done) =>
        queryMarketRpcPages(
            { ...pagesOf(), firstPage: { eResult: 2, rgItems: [], cTotal: 0 } },
            done,
            transport,
        ),
    );

    assert.strictEqual(errorCode, ERROR_SUCCESS);
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(result.items, [1, 2, 3]);
});
