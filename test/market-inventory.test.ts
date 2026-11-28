// The inventory lookup a relist uses on the redesigned market page.
//
// The response shape is the one observed from /inventory/{steamid}/{appid}/{contextid} on the
// live market page: assets and descriptions sent apart, joined on class and instance.

import { beforeEach, test } from 'vitest';
import assert from 'node:assert';
import { ERROR_DATA, ERROR_FAILED, ERROR_SUCCESS } from '../src/constants.ts';
import {
    findInventoryAsset,
    parseInventoryPage,
    type InventoryAsset,
} from '../src/market/inventory.ts';
import { request } from '../src/net/request.ts';

const asset = (assetid: string, classid: string, instanceid = '0', amount = '1') => ({
    appid: 753,
    contextid: '6',
    assetid,
    classid,
    instanceid,
    amount,
});

const description = (classid: string, market_hash_name: string, instanceid = '0') => ({
    appid: 753,
    classid,
    instanceid,
    market_hash_name,
});

// Answers each request from `pages` in turn; a number answers with that HTTP status.
function pagedTransport(pages: unknown[]) {
    const urls: string[] = [];

    const transport = (settings: any) => {
        const page = pages[urls.length];

        urls.push(settings.url);

        if (typeof page === 'number') {
            const xhr = { status: page, responseText: '' };

            settings.error(xhr, 'error', '');
            settings.complete(xhr, 'error');
            return;
        }

        settings.success(page, 'success', { status: 200 });
        settings.complete({ status: 200 }, 'success');
    };

    return { urls, transport };
}

function find(
    pages: unknown[],
    matches: (asset: InventoryAsset) => boolean,
): Promise<{ errorCode: number | null; found: InventoryAsset | null; urls: string[] }> {
    const { urls, transport } = pagedTransport(pages);

    return new Promise((resolve) =>
        findInventoryAsset(
            { steamId: '76561190000000001', appid: 753, contextid: '6' },
            matches,
            (errorCode, found) => resolve({ errorCode, found, urls }),
            transport,
        ),
    );
}

beforeEach(() => {
    request.pending = false;
    request.queue = [];
    request.errors = 0;
});

test('assets are joined to their descriptions on class and instance', () => {
    const page = parseInventoryPage({
        success: 1,
        total_inventory_count: 4,
        assets: [
            asset('1', '100'),
            asset('2', '100', '7', '3'),
            asset('3', '200'),
            asset('4', '999'),
        ],
        descriptions: [
            description('100', 'Plain'),
            description('100', 'Foil', '7'),
            description('200', 'Other'),
        ],
    });

    assert.deepStrictEqual(page, {
        assets: [
            { appid: 753, contextid: '6', assetid: '1', amount: 1, marketHashName: 'Plain' },
            { appid: 753, contextid: '6', assetid: '2', amount: 3, marketHashName: 'Foil' },
            { appid: 753, contextid: '6', assetid: '3', amount: 1, marketHashName: 'Other' },
        ],
        nextStartAssetId: null,
    });
});

test('a page with more to come names where the next one starts', () => {
    const page = parseInventoryPage({
        success: 1,
        assets: [asset('1', '100')],
        descriptions: [description('100', 'Plain')],
        more_items: 1,
        last_assetid: '1',
    });

    assert.strictEqual(page?.nextStartAssetId, '1');
});

test('an empty inventory is a page with no assets, and a refusal is not a page', () => {
    assert.deepStrictEqual(parseInventoryPage({ success: 1, total_inventory_count: 0 }), {
        assets: [],
        nextStartAssetId: null,
    });

    assert.strictEqual(parseInventoryPage(null), null);
    assert.strictEqual(parseInventoryPage({ success: false }), null);
    assert.strictEqual(parseInventoryPage({ success: 1, assets: 'no' }), null);
    assert.strictEqual(
        parseInventoryPage({ success: 1, assets: [], descriptions: [], more_items: 1 }),
        null,
        'more to come with nowhere to resume from',
    );
});

test('the walk pages with start_assetid until it finds the asset', async () => {
    const { errorCode, found, urls } = await find(
        [
            {
                success: 1,
                assets: [asset('1', '100')],
                descriptions: [description('100', 'Plain')],
                more_items: 1,
                last_assetid: '1',
            },
            {
                success: 1,
                assets: [asset('2', '200')],
                descriptions: [description('200', 'Wanted')],
            },
        ],
        (candidate) => candidate.marketHashName === 'Wanted',
    );

    assert.strictEqual(errorCode, ERROR_SUCCESS);
    assert.strictEqual(found?.assetid, '2');
    assert.deepStrictEqual(urls, [
        'https://steamcommunity.com/inventory/76561190000000001/753/6?l=english&count=2000',
        'https://steamcommunity.com/inventory/76561190000000001/753/6?l=english&count=2000&start_assetid=1',
    ]);
});

test('the walk stops at the first match and asks for no further page', async () => {
    const { found, urls } = await find(
        [
            {
                success: 1,
                assets: [asset('1', '100')],
                descriptions: [description('100', 'Wanted')],
                more_items: 1,
                last_assetid: '1',
            },
        ],
        (candidate) => candidate.marketHashName === 'Wanted',
    );

    assert.strictEqual(found?.assetid, '1');
    assert.strictEqual(urls.length, 1);
});

test('nothing matching is a successful walk that found nothing', async () => {
    const { errorCode, found } = await find(
        [{ success: 1, assets: [asset('1', '100')], descriptions: [description('100', 'Plain')] }],
        () => false,
    );

    assert.strictEqual(errorCode, ERROR_SUCCESS);
    assert.strictEqual(found, null);
});

test('a failed request and an unusable answer are reported apart, and neither as not found', async () => {
    assert.strictEqual((await find([500], () => true)).errorCode, ERROR_FAILED);

    request.pending = false;

    assert.strictEqual((await find([{ success: false }], () => true)).errorCode, ERROR_DATA);

    request.pending = false;

    const stuck = {
        success: 1,
        assets: [asset('1', '100')],
        descriptions: [description('100', 'Plain')],
        more_items: 1,
        last_assetid: '1',
    };
    const repeated = await find([stuck, stuck], () => false);

    assert.strictEqual(repeated.errorCode, ERROR_DATA, 'the same cursor twice');
    assert.strictEqual(repeated.urls.length, 2);
});
