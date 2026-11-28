import { test, beforeEach, afterEach } from 'vitest';
import assert from 'node:assert';
import { applyWallet, currency } from '../src/steam/currency.ts';

// currency is the one shared object the wallet lives in, so each test puts back what it found.
const original = { ...currency };

// The fake Steam window answers GetCurrencyCode with a constant EUR. Taking it away makes the
// adapter use the real currency table, which is what these tests are about.
const win = (globalThis as any).unsafeWindow;
const pageGetCurrencyCode = win.GetCurrencyCode;

beforeEach(() => {
    delete win.GetCurrencyCode;
});

afterEach(() => {
    win.GetCurrencyCode = pageGetCurrencyCode;
    Object.assign(currency, original);
});

test('applyWallet fills every field from the wallet', () => {
    const wallet: any = { wallet_currency: 21, wallet_country: 'AU' };

    applyWallet(wallet);

    assert.strictEqual(currency.walletInfo, wallet);
    assert.strictEqual(currency.id, 21);
    assert.strictEqual(currency.country, 'AU');
    assert.strictEqual(currency.code, 'AUD');
    assert.strictEqual(currency.useRound, false);
});

test('applyWallet sets useRound for a currency Steam rounds fees in', () => {
    applyWallet({ wallet_currency: 8, wallet_country: 'JP' } as any);

    assert.strictEqual(currency.code, 'JPY');
    assert.strictEqual(currency.useRound, true);
});

test('applyWallet with no wallet falls back to EUR and US, as a logged-out page does', () => {
    applyWallet(undefined);

    assert.strictEqual(currency.walletInfo, undefined);
    assert.strictEqual(currency.id, 3);
    assert.strictEqual(currency.country, 'US');
    assert.strictEqual(currency.useRound, false);
});
