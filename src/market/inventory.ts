// Finding an item in the user's inventory from the redesigned market page.
//
// A relist removes a listing and sells the item again, and the item comes back from the
// listing under a new asset id. The legacy page found it with Steam's own RequestFullInventory,
// which the redesigned page does not define. This module reads the inventory endpoint itself.
// Steam's JSON is parsed once, here, into typed records.
//
// A listed item is not in this inventory at all, which is why one that turns up after its
// listing was removed is the item that came back.

import { ERROR_DATA, ERROR_FAILED, ERROR_SUCCESS } from '../constants.ts';
import { request } from '../net/request.ts';
import type { RequestTransport } from '../net/request.ts';
import { isRecord, toNumber, toText } from '../util/parse.ts';

export interface InventoryAsset {
    appid: number;
    contextid: string;
    assetid: string;
    amount: number;
    marketHashName: string;
}

export interface InventoryPage {
    assets: InventoryAsset[];
    // The asset id the next page starts after; null on the last page.
    nextStartAssetId: string | null;
}

export interface InventoryQuery {
    steamId: string;
    appid: number | string;
    contextid: number | string;
}

// Steam sends an asset's facts and its description apart, and one description serves every
// asset of the same class and instance.
function descriptionKey(value: Record<string, unknown>): string | null {
    const classid = toText(value.classid);

    return classid === null ? null : `${classid}_${toText(value.instanceid) ?? '0'}`;
}

// null when the response is not a usable inventory page. An asset whose description is missing
// or carries no market hash name is left out: nothing can be matched against it.
export function parseInventoryPage(raw: unknown): InventoryPage | null {
    if (!isRecord(raw) || !raw.success) {
        return null;
    }

    // An empty inventory answers with a count of zero and no lists at all.
    const rawAssets = raw.assets ?? [];
    const rawDescriptions = raw.descriptions ?? [];

    if (!Array.isArray(rawAssets) || !Array.isArray(rawDescriptions)) {
        return null;
    }

    const hashNames = new Map<string, string>();

    for (const description of rawDescriptions) {
        if (!isRecord(description) || typeof description.market_hash_name !== 'string') {
            continue;
        }

        const key = descriptionKey(description);

        if (key !== null) {
            hashNames.set(key, description.market_hash_name);
        }
    }

    const assets: InventoryAsset[] = [];

    for (const asset of rawAssets) {
        if (!isRecord(asset)) {
            continue;
        }

        const key = descriptionKey(asset);
        const marketHashName = key === null ? undefined : hashNames.get(key);
        const appid = toNumber(asset.appid);
        const contextid = toText(asset.contextid);
        const assetid = toText(asset.assetid);

        if (marketHashName == null || appid === null || contextid === null || assetid === null) {
            continue;
        }

        assets.push({
            appid,
            contextid,
            assetid,
            amount: parseInt(String(asset.amount), 10) || 1,
            marketHashName,
        });
    }

    if (!raw.more_items) {
        return { assets, nextStartAssetId: null };
    }

    const nextStartAssetId = toText(raw.last_assetid);

    // More to come and nowhere to resume from. Reported as unusable, since treating it as the
    // last page would answer "not in the inventory" from part of the inventory.
    return nextStartAssetId === null ? null : { assets, nextStartAssetId };
}

const PAGE_SIZE = 2000;

// Walks the inventory a page at a time and stops at the first asset `matches` accepts, so an
// item on the first page costs one request. Steam rate-limits this endpoint.
//
// callback(errorCode, asset), as every SteamMarket method reports: ERROR_FAILED when a request
// failed, ERROR_DATA when Steam answered with something that is not an inventory page. A
// successful walk that found nothing answers ERROR_SUCCESS with null.
export function findInventoryAsset(
    query: InventoryQuery,
    matches: (asset: InventoryAsset) => boolean,
    callback: (errorCode: number | null, asset: InventoryAsset | null) => void,
    transport?: RequestTransport,
) {
    const baseUrl =
        `${window.location.origin}/inventory/${query.steamId}/${query.appid}/${query.contextid}` +
        `?l=english&count=${PAGE_SIZE}`;

    const fetchPage = (startAssetId: string | null) => {
        const url = startAssetId === null ? baseUrl : `${baseUrl}&start_assetid=${startAssetId}`;

        request(
            url,
            { method: 'GET', responseType: 'json' },
            (error, response) => {
                if (error) {
                    callback(ERROR_FAILED, null);
                    return;
                }

                const page = parseInventoryPage(response);

                // The same cursor twice would walk the same page for ever.
                if (
                    page === null ||
                    (startAssetId !== null && page.nextStartAssetId === startAssetId)
                ) {
                    callback(ERROR_DATA, null);
                    return;
                }

                const found = page.assets.find(matches);

                if (found != null || page.nextStartAssetId === null) {
                    callback(ERROR_SUCCESS, found ?? null);
                    return;
                }

                fetchPage(page.nextStartAssetId);
            },
            transport ? { transport } : undefined,
        );
    };

    fetchPage(null);
}
