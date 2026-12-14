// The user's own sell listings and buy orders, read from Steam's market RPC.
//
// /market/activelistings became a server-rendered React page with no listing markup to scrape.
// The page itself reads them from /market/actions, and so does this module. Steam's JSON is
// parsed once, here, into typed records; everything downstream trusts the records.

import { ERROR_DATA, ERROR_FAILED, ERROR_SUCCESS } from '../constants.ts';
import { request, REQUEST_MARKET_PREFIX } from '../net/request.ts';
import type { RequestTransport } from '../net/request.ts';
import { isRecord, toNumber, toText } from '../util/parse.ts';

// The asset description Steam attaches to a listing or buy order. Pricing code downstream reads
// it like a g_rgAssets entry, so the whole object is kept and only the fields it relies on are
// named.
export interface ListingDescription {
    appid: number;
    market_hash_name: string;
    market_fee_app?: number;
    name: string;
    type: string;
    icon_url: string;
    [key: string]: unknown;
}

export type ListingCategory = 'active' | 'onhold' | 'pendingconfirmation';

export interface SellListing {
    listingId: string;
    appid: number;
    contextid: string;
    assetid: string;
    amount: number;
    // Cents per unit, in the currency eCurrency names.
    sellerPrice: number;
    buyerPrice: number;
    eCurrency: number;
    // Milliseconds since the epoch.
    createdAt: number;
    hasPendingPriceChange: boolean;
    // Milliseconds since the epoch; 0 when the listing can be repriced now.
    timeCanReprice: number;
    category: ListingCategory;
    marketLow?: number;
    recentPrice?: number;
    description: ListingDescription;
}

// Taken from Steam's public bundle, which reads these fields. Untested against a live response:
// the account used to capture the listing fixture has no buy orders, so the element's nesting
// (an `order` object beside `description`, by analogy with a listing's `listing`) is inferred.
export interface BuyOrder {
    buyOrderId: string;
    // Cents per unit, in the wallet currency.
    price: number;
    quantity: number;
    quantityRemaining: number;
    walletCurrency: number;
    description: ListingDescription;
}

// Steam encodes a currency in a listing as 2000 + eCurrency.
const CURRENCY_ID_OFFSET = 2000;

function toDescription(value: unknown): ListingDescription | null {
    if (
        !isRecord(value) ||
        toNumber(value.appid) === null ||
        typeof value.market_hash_name !== 'string' ||
        typeof value.name !== 'string' ||
        typeof value.type !== 'string' ||
        typeof value.icon_url !== 'string'
    ) {
        return null;
    }

    return value as ListingDescription;
}

export function parseSellListing(raw: unknown, category: ListingCategory): SellListing | null {
    if (!isRecord(raw) || !isRecord(raw.listing) || !isRecord(raw.listing.asset)) {
        return null;
    }

    const { listing } = raw;
    const asset = listing.asset as Record<string, unknown>;
    const description = toDescription(raw.description);

    const listingId = toText(listing.listingid);
    const assetid = toText(asset.id);
    const contextid = toText(asset.contextid);
    const appid = toNumber(asset.appid);
    const sellerPrice = parseInt(String(listing.original_price_per_unit), 10);
    const steamFee = parseInt(String(listing.steam_fee_per_unit), 10);
    const publisherFee = parseInt(String(listing.publisher_fee_per_unit), 10);
    const currencyId = toNumber(listing.currencyid);
    const createdAt = toNumber(listing.time_created);
    const timeCanReprice = toNumber(listing.time_can_reprice);

    if (
        !description ||
        listingId === null ||
        assetid === null ||
        contextid === null ||
        appid === null ||
        Number.isNaN(sellerPrice) ||
        Number.isNaN(steamFee) ||
        Number.isNaN(publisherFee) ||
        currencyId === null ||
        createdAt === null ||
        timeCanReprice === null
    ) {
        return null;
    }

    const marketLow = toNumber(raw.market_low);
    const recentPrice = toNumber(raw.recent_price);

    return {
        listingId,
        appid,
        contextid,
        assetid,
        // Steam's own page does the same: a missing or zero amount is a single item.
        amount: parseInt(String(asset.amount), 10) || 1,
        sellerPrice,
        buyerPrice: sellerPrice + steamFee + publisherFee,
        eCurrency: currencyId - CURRENCY_ID_OFFSET,
        createdAt: createdAt * 1000,
        hasPendingPriceChange: listing.has_pending_price_change === true,
        timeCanReprice: timeCanReprice * 1000,
        category,
        ...(marketLow !== null && { marketLow }),
        ...(recentPrice !== null && { recentPrice }),
        description,
    };
}

export function parseBuyOrder(raw: unknown): BuyOrder | null {
    if (!isRecord(raw) || !isRecord(raw.order)) {
        return null;
    }

    const { order } = raw;
    const description = toDescription(raw.description);
    const buyOrderId = toText(order.buy_orderid);
    const price = toNumber(order.price);
    const quantity = toNumber(order.quantity);
    const quantityRemaining = toNumber(order.quantity_remaining);
    const walletCurrency = toNumber(order.wallet_currency);

    if (
        !description ||
        buyOrderId === null ||
        price === null ||
        quantity === null ||
        quantityRemaining === null ||
        walletCurrency === null
    ) {
        return null;
    }

    return { buyOrderId, price, quantity, quantityRemaining, walletCurrency, description };
}

export interface FetchResult<T> {
    items: T[];
    // Elements Steam sent that did not parse, dropped rather than thrown on.
    skipped: number;
    // Steam's own count; can exceed items.length by the skipped elements.
    total: number;
}

// Steam's page asks for page n as {start: n * 50, count: 50}, and works out how many pages there
// are from cTotal alone; the response has no bMore. Until December 2026 it asked (0, 50) and then
// (prev.start + prev.count, 25) until bMore was false, and (50, 50) answered HTTP 400. Now (10, 10)
// and (25, 25) answer 400 while (0, 100) works, and a start at or past cTotal answers 400 too.
// request()'s breaker trips after five such statuses in five minutes and then stops every request
// the script makes, so a wrong count is not a harmless failure: ask what Steam's page asks, and
// never past cTotal. Do not make these configurable.
//
// The paging past the first page is read from Steam's bundle, not observed: the account this was
// checked against had 37 listings, which fit on one.
const PAGE_COUNT = 50;

const RPC_HEADERS = { 'x-valve-request-type': 'queryAction' };

interface Paging<T> {
    method: string;
    // The method's arguments after start and count.
    extraArgs: unknown[];
    parse: (raw: unknown) => T | null;
}

function fetchAllPages<T>(
    paging: Paging<T>,
    callback: (errorCode: number | null, result: FetchResult<T> | null) => void,
    transport?: RequestTransport,
) {
    const items: T[] = [];
    let skipped = 0;

    const fetchPage = (start: number) => {
        const args = [start, PAGE_COUNT, ...paging.extraArgs];
        const url = `${REQUEST_MARKET_PREFIX}actions?q=${paging.method}&qp=${encodeURIComponent(
            JSON.stringify(args),
        )}`;
        const options = { method: 'GET', headers: RPC_HEADERS, responseType: 'json' };

        request(
            url,
            options,
            (error, response) => {
                if (error) {
                    callback(ERROR_FAILED, null);
                    return;
                }

                const payload = response?.data;
                const page = payload?.rgItems;

                // A non-1 eResult is Steam declining, which must not read as an empty list:
                // the caller would conclude the user has no listings.
                if (!isRecord(payload) || payload.eResult !== 1 || !Array.isArray(page)) {
                    callback(ERROR_DATA, null);
                    return;
                }

                for (const raw of page) {
                    const parsed = paging.parse(raw);

                    if (parsed === null) {
                        skipped++;
                    } else {
                        items.push(parsed);
                    }
                }

                const total = toNumber(payload.cTotal);
                const next = start + PAGE_COUNT;

                // A missing cTotal stops after this page rather than guessing at another.
                if (total === null || next >= total || page.length === 0) {
                    callback(ERROR_SUCCESS, {
                        items,
                        skipped,
                        total: total ?? items.length + skipped,
                    });
                    return;
                }

                fetchPage(next);
            },
            transport ? { transport } : undefined,
        );
    };

    fetchPage(0);
}

// callback(errorCode, result), as every SteamMarket method reports: ERROR_FAILED when a
// request failed, ERROR_DATA when Steam answered but not with a usable listing page.
export function fetchMyListings(
    category: ListingCategory,
    callback: (errorCode: number | null, result: FetchResult<SellListing> | null) => void,
    transport?: RequestTransport,
) {
    fetchAllPages(
        {
            method: 'QueryMyListings',
            // bGetAllData:false returns the counts with an empty list.
            extraArgs: [{ bGetAllData: true, category }],
            parse: (raw) => parseSellListing(raw, category),
        },
        callback,
        transport,
    );
}

export function fetchMyBuyOrders(
    callback: (errorCode: number | null, result: FetchResult<BuyOrder> | null) => void,
    transport?: RequestTransport,
) {
    fetchAllPages(
        {
            method: 'QueryMyBuyOrders',
            extraArgs: [true],
            parse: parseBuyOrder,
        },
        callback,
        transport,
    );
}
