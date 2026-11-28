// Finding the item behind a listing.
//
// A market row knows its listing id; the asset it refers to lives in Steam's own
// g_rgAssets, reached through the page adapter.

import { steamPage } from '../steam/instance.ts';
import { replaceNonNumbers } from '../util/numbers.ts';
import type { SellListing } from './myListings.ts';
import { getListingFromLists } from './rows.ts';
import $ from 'jquery';

// Where a listing's facts come from on the redesigned market page.
//
// That page has no listing markup and no g_rgAssets to read a listing back out of. The panel
// in panel.ts keeps the records it rendered and registers the lookup here. On a legacy page
// nothing is registered, the lookup answers undefined, and every reader falls through to
// Steam's markup as before. Registered rather than imported because panel.ts sits above this
// module in the import graph.
export type ListingRecordSource = (listingId: string) => SellListing | undefined;

let recordSource: ListingRecordSource | null = null;

export function setListingRecordSource(source: ListingRecordSource | null): void {
    recordSource = source;
}

export function listingRecordFor(listingId): SellListing | undefined {
    return recordSource?.(String(listingId));
}

// Match number part from any currency format
export const getPriceValueAsInt = (listing) =>
    steamPage.parsePriceText(listing.match(/(?<price>[0-9][0-9 .,]*)/)?.groups?.price ?? 0);

// Gets the asset info (appid/contextid/assetid) based on a listingid.
export function getAssetInfoFromListingId(listingid) {
    const record = listingRecordFor(listingid);
    if (record != null) {
        // Strings, as the markup path below returns them.
        return {
            appid: String(record.appid),
            contextid: record.contextid,
            assetid: record.assetid,
            amount: record.amount,
            priceBuyer: record.buyerPrice,
            priceSeller: record.sellerPrice,
        };
    }

    const listing = getListingFromLists(listingid);
    if (listing == null) {
        return {};
    }

    const actionButton = $('.item_market_action_button', listing.elm).attr('href');
    // Market buy orders have no asset info.
    if (actionButton == null || actionButton.toLowerCase().includes('cancelmarketbuyorder')) {
        return {};
    }

    const priceBuyer = getPriceValueAsInt(
        $('.market_listing_price > span:nth-child(1) > span:nth-child(1)', listing.elm).text(),
    );
    const priceSeller = getPriceValueAsInt(
        $('.market_listing_price > span:nth-child(1) > span:nth-child(3)', listing.elm).text(),
    );
    const itemIds = actionButton.split(',');
    const appid = replaceNonNumbers(itemIds[2]);
    const contextid = replaceNonNumbers(itemIds[3]);
    const assetid = replaceNonNumbers(itemIds[4]);
    const amount = Number(steamPage.assetFor(appid, contextid, assetid)?.amount ?? 1);
    return {
        appid,
        contextid,
        assetid,
        amount,
        priceBuyer,
        priceSeller,
    };
}

export function getAssetInfoFromBuyOrderId(orderid) {
    const listing = getListingFromLists(orderid);

    if (listing == null) {
        return {};
    }

    if (!listing.elm.id.startsWith('mbuyorder_') && !listing.elm.id.startsWith('mybuyorder_')) {
        return {};
    }

    const amount = parseInt($('.market_listing_buyorder_qty', listing.elm).text().trim());
    // `.first().text()` rather than `[0].innerText`. The unguarded index threw when the row
    // carried no price element; .text() is also the idiom the sibling reads above use, and
    // getPriceValueAsInt's `?? 0` already covers an empty string. `.first()` keeps the
    // original's element selection exactly -- a bare .text() would concatenate every match,
    // and this is a price.
    const price = getPriceValueAsInt($('.market_listing_price', listing.elm).first().text());

    return { amount, price };
}
