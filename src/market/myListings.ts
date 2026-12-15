// The user's own sell listings and buy orders, read from Steam's market RPC.
//
// /market/activelistings became a server-rendered React page with no listing markup to scrape.
// The page itself reads them from the market RPC, and so does this module, through
// steam/rpc.ts. Steam's JSON is parsed once, here, into typed records; everything downstream
// trusts the records.

import type { RequestTransport } from '../net/request.ts';
import { steamPage } from '../steam/instance.ts';
import { PAGE_COUNT, queryMarketRpcPages, type FetchResult } from '../steam/rpc.ts';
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

// A non-1 eResult is Steam declining. Both paged methods report it the same way, but the
// decision stays here rather than in the RPC module; see docs/adr/0002.
const declinedUnlessOk = (payload: Record<string, unknown>) => payload.eResult !== 1;

// callback(errorCode, result), as every SteamMarket method reports: ERROR_FAILED when a
// request failed, ERROR_DATA when Steam answered but not with a usable listing page.
// Steam's page is rendered with the first page of each listing category already in its query
// cache, the same answer QueryMyListings(0, 50, {bGetAllData: true, category}) gives. Using it
// saves the first request. Only while it is fresh: the panel can first reach the page long
// after that render, on a later visit to the tab, by when listings may have sold or changed.
export const RENDERED_PAGE_MAX_AGE_MS = 60 * 1000;

export function renderedFirstPage(category: ListingCategory, now = Date.now()): unknown {
    const query = steamPage.renderedQueries().find(({ key }) => {
        if (!Array.isArray(key)) {
            return false;
        }

        const [name, args, start, count] = key;

        return (
            name === 'listings' &&
            args?.category === category &&
            args?.bGetAllData === true &&
            start === 0 &&
            count === PAGE_COUNT
        );
    });

    if (query == null || now - query.updatedAt > RENDERED_PAGE_MAX_AGE_MS) {
        return undefined;
    }

    return query.data;
}

export function fetchMyListings(
    category: ListingCategory,
    callback: (errorCode: number | null, result: FetchResult<SellListing> | null) => void,
    {
        transport,
        onPage,
    }: {
        transport?: RequestTransport;
        onPage?: (listings: SellListing[], skipped: number) => void;
    } = {},
) {
    queryMarketRpcPages(
        {
            method: 'QueryMyListings',
            // bGetAllData:false returns the counts with an empty list.
            extraArgs: [{ bGetAllData: true, category }],
            declined: declinedUnlessOk,
            parse: (raw) => parseSellListing(raw, category),
            onPage,
            firstPage: renderedFirstPage(category),
        },
        callback,
        transport,
    );
}

export function fetchMyBuyOrders(
    callback: (errorCode: number | null, result: FetchResult<BuyOrder> | null) => void,
    transport?: RequestTransport,
) {
    queryMarketRpcPages(
        {
            method: 'QueryMyBuyOrders',
            extraArgs: [true],
            declined: declinedUnlessOk,
            parse: parseBuyOrder,
        },
        callback,
        transport,
    );
}
