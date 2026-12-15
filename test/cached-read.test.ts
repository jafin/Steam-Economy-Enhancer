// readSessionCache: a cached answer, or the fetch when there is none.
//
// The getPriceHistory and getOrderBook caches both go through it, so a cached answer is given
// exactly once, and only a cache that cannot answer leads to a request.

import { afterEach, test, vi } from 'vitest';
import assert from 'node:assert';
import { readSessionCache, storageSessionInstance } from '../src/storage/session.ts';

afterEach(async () => {
    vi.restoreAllMocks();
    await storageSessionInstance().clear();
});

test('a cached value is answered and nothing is fetched', async () => {
    await storageSessionInstance().setItem('k', { price: 5 });
    const hits: any[] = [];
    let misses = 0;

    await readSessionCache(
        'k',
        (value) => hits.push(value),
        () => misses++,
    );

    assert.deepStrictEqual(hits, [{ price: 5 }]);
    assert.strictEqual(misses, 0);
});

test('a key the cache does not hold is fetched', async () => {
    let hits = 0;
    let misses = 0;

    await readSessionCache(
        'absent',
        () => hits++,
        () => misses++,
    );

    assert.strictEqual(hits, 0);
    assert.strictEqual(misses, 1);
});

test('a cache that cannot be read is fetched', async () => {
    vi.spyOn(storageSessionInstance(), 'getItem').mockRejectedValue(new Error('broken'));
    let misses = 0;

    await readSessionCache(
        'k',
        () => assert.fail('no value to answer with'),
        () => misses++,
    );

    assert.strictEqual(misses, 1);
});

test('a throw while answering from the cache is reported, not turned into a fetch', async () => {
    await storageSessionInstance().setItem('k', 1);
    const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let hits = 0;
    let misses = 0;

    await readSessionCache(
        'k',
        () => {
            hits++;
            throw new Error('the caller broke');
        },
        () => misses++,
    );

    assert.strictEqual(hits, 1, 'answered once');
    assert.strictEqual(misses, 0, 'Steam is not asked again');
    assert.match(String(reported.mock.calls[0]?.[0]), /the caller broke/);
});
