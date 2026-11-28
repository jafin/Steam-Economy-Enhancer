// The user's currency, and how its fees round.
//
// Read from the wallet rather than from settings: Steam decides this, not the user.

import type { WalletInfo } from './globals.d.ts';
import { isLoggedIn, steamPage } from './instance.ts';

// Currencies affected by the December 2025 Steam Market rule changes.
// These currencies use round instead of floor.
// Reference: https://steamcommunity.com/groups/community_market/discussions/0/682988196226679356
// Alternative approach: Check currency code instead of ID for better reliability
export const CURRENCY_CODES_TO_ROUND = [
    'JPY', // Japanese Yen (unit: 1)
    'IDR', // Indonesian Rupiah (unit: 1)
    'UAH', // Ukrainian Hryvnia (unit: 1)
    'CLP', // Chilean Peso (unit: 1)
    'COP', // Colombian Peso (unit: 1)
    'TWD', // New Taiwan Dollar (unit: 1)
    'KZT', // Kazakhstani Tenge (unit: 1)
    'CRC', // Costa Rican Colón (unit: 5)
    'UYU', // Uruguayan Peso (unit: 1)
    'KRW', // South Korean Won (unit: 10)
    'VND', // Vietnamese Dong (unit: 500)
];

// The wallet and everything derived from it, as one object whose properties are mutated: an
// imported binding cannot be reassigned, and on the redesigned market page the wallet only
// arrives after a fetch, so these cannot be consts fixed at module load.
export const currency: {
    walletInfo: WalletInfo | undefined;
    id: number;
    country: string;
    code: string;
    useRound: boolean;
} = { walletInfo: undefined, id: 3, country: 'US', code: '', useRound: false };

export function applyWallet(walletInfo: WalletInfo | undefined): void {
    currency.walletInfo = walletInfo;
    currency.id = walletInfo?.wallet_currency ?? 3;
    currency.country = walletInfo?.wallet_country ?? 'US';
    currency.code = steamPage.currencyCode(currency.id);
    currency.useRound = CURRENCY_CODES_TO_ROUND.includes(currency.code);
}

// Reads the wallet through the page adapter rather than through the `market` singleton.
// They are the same object -- market is constructed with exactly this value -- and going
// direct is what keeps this module below SteamMarket in the import graph rather than beside
// it, which is what stops the two forming a cycle. The `market != null` guard the original
// carried was vacuous: it tested a value that had just been constructed.
//
// Legacy pages have the wallet at this point. The redesigned market page does not, and its
// wallet is applied later, once bootstrap() has fetched it.
applyWallet(isLoggedIn ? steamPage.walletInfo() : undefined);
