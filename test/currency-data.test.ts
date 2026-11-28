import { test } from 'vitest';
import assert from 'node:assert';
import { formatCurrency, getCurrencyCode } from '../src/steam/currencyData.ts';

// These pin the ports to the semantics of Steam's own GetCurrencyCode and v_currencyformat
// (global.js), which the redesigned market page no longer loads.

test('getCurrencyCode maps an id to its code', () => {
    assert.strictEqual(getCurrencyCode(1), 'USD');
    assert.strictEqual(getCurrencyCode(3), 'EUR');
    assert.strictEqual(getCurrencyCode(21), 'AUD');
});

test('getCurrencyCode answers Unknown for an id Steam has no currency for', () => {
    assert.strictEqual(getCurrencyCode(999), 'Unknown');
});

test('USD for a US wallet carries no suffix', () => {
    assert.strictEqual(formatCurrency(1234, 'USD', 'US'), '$12.34');
    assert.strictEqual(formatCurrency(1234, 'USD'), '$12.34');
});

test('USD for a non-US wallet is suffixed so it cannot be mistaken for local dollars', () => {
    assert.strictEqual(formatCurrency(1234, 'USD', 'AU'), '$12.34 USD');
});

test('EUR uses a decimal comma, a trailing symbol, and writes a whole amount as ,--', () => {
    assert.strictEqual(formatCurrency(1234, 'EUR', 'NL'), '12,34€');
    assert.strictEqual(formatCurrency(1200, 'EUR', 'NL'), '12,--€');
});

test('RUB is whole-units in the table but keeps its decimals, as Steam does', () => {
    assert.strictEqual(formatCurrency(1200, 'RUB', 'RU'), '12,00 руб.');
});

test('JPY drops the decimals', () => {
    assert.strictEqual(formatCurrency(1200, 'JPY', 'JP'), '¥ 12');
});

test('AUD puts the symbol first with its separator', () => {
    assert.strictEqual(formatCurrency(1234, 'AUD', 'AU'), 'A$ 12.34');
});

test('an unknown code falls back to the amount and the code', () => {
    assert.strictEqual(formatCurrency(1234, 'XYZ', 'AU'), '12.34 XYZ');
});
