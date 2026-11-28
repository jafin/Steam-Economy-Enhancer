// Relisting overpriced items.
//
// An item listed above the going rate will not sell, so the script removes the listing and
// lists it again at a price that will. The queued set exists because a listing must not be
// relisted twice in one run.

import { COLOR_ERROR, COLOR_PENDING, COLOR_SUCCESS, VERDICT_OVERPRICED } from '../constants.ts';
import { runQueue } from '../queue/index.ts';
import { steamPage } from '../steam/instance.ts';
import { market } from '../steam/market.ts';
import { logConsole, logDOM } from '../ui/logger.ts';
import { getRandomInt } from '../util/numbers.ts';
import { getAssetInfoFromListingId, listingRecordFor } from './assets.ts';
import { refreshOverpricedFilter } from './filter.ts';
import { findInventoryAsset } from './inventory.ts';
import { marketListingsRelistedAssets } from './listings.ts';
import type { SellListing } from './myListings.ts';
import { hideRowSpinner, showRowSpinner } from './rowSpinner.ts';
import { listingState } from './listingState.ts';
import { addWork, marketProgress, workDone } from './progress.ts';
import { getListingFromLists, removeListingFromLists } from './rows.ts';
import { selectionFor } from './selection.ts';
import $ from 'jquery';
// Listings already queued for relisting. Relisting one twice is pointless work: the
// second attempt looks up a listing that the first one already removed. This replaces
// disabling the buttons for the duration of the run, which also blocked relisting a
// hand-picked selection while automatic relisting was working through another one.
export const marketRelistQueuedListings = new Set();

// Refreshing the buttons walks every listing of every list, so calling it once per
// listing makes a pass over N listings cost N squared. Listings answered from the cache
// are processed with no delay between them, which turns a full page of them into one
// burst, so coalesce whatever arrives before the next frame into a single refresh.
export let marketOverpricedButtonsQueued = false;

export function refreshMarketOverpricedButtons() {
    if (marketOverpricedButtonsQueued) {
        return;
    }

    marketOverpricedButtonsQueued = true;

    const refresh = () => {
        marketOverpricedButtonsQueued = false;
        updateMarketOverpricedButtons();
    };

    if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(refresh);
    } else {
        setTimeout(refresh, 0);
    }
}

// 'front' because the task is holding something open: by the time the relist tries to sell,
// the listing has already been removed, so an item whose retry waits behind the rest of a
// three-hundred-listing run stays unlisted for all of it. It is also what re-invoking the
// worker inline used to do -- the retry ran before anything else on the queue.
export const marketOverpricedQueue = runQueue(marketOverpricedQueueWorker, {
    retryOnFailure: true,
    retryPlacement: 'front',
    onTaskDone: (task, success) => {
        if (!success && task.listingRemoved) {
            reportRemovedButNotRelisted(task);
        }

        marketProgress.relistDone += 1;

        workDone();
    },
});

// The worst way a relist can end: the listing is gone and the item is not for sale. The row is
// red, but a red row does not say the item now sits in the inventory, so this names it. Only
// for a listing drawn from a record, which is where the item's name is to hand; the legacy
// page reports this outcome as it always has, with the red row alone.
function reportRemovedButNotRelisted(task) {
    const record = listingRecordFor(task.listing);

    if (record == null) {
        return;
    }

    const message = `Steam Economy Enhancer removed the listing of "${record.description.name}" (${record.description.market_hash_name}, listing ${task.listing}) but could not list it again. It is in your inventory and not for sale: sell it again by hand.`;

    console.error(message);
    logDOM(message);
}

// Reports the asset id an item came back to the inventory under once its listing was removed,
// or null when it cannot be found. Never an asset already relisted in this run: two listings
// of the same item would otherwise both be relisted from the first copy to come back.
type ReturnedAssetLookup = (done: (assetId: string | null) => void) => void;

// The legacy page: the hash name is read from the row's market link, and the inventory comes
// from Steam's own RequestFullInventory.
function returnedAssetFromPage(item, listingUI): ReturnedAssetLookup {
    return (done) => {
        const itemName = $('.market_listing_item_name_link', listingUI).first().attr('href');

        // No market link means no hash name to relist under, so there is nothing
        // this task can do. It used to be asserted three times over, and the
        // listing has *already been removed* by the time this runs -- so the
        // throw came after the item was delisted, leaving it in the inventory
        // neither listed nor relisted, which is the same outcome ADR 0002
        // describes. Fail the task properly instead: the row goes red and the
        // callback reports failure, which is what runQueue's single forced retry
        // reads to try the item again.
        if (itemName == null) {
            return done(null);
        }

        const marketHashNameIndex = itemName.lastIndexOf('/') + 1;
        const marketHashName = itemName.substring(marketHashNameIndex);
        const decodedMarketHashName = decodeURIComponent(itemName.substring(marketHashNameIndex));

        steamPage.requestFullInventory(
            `${market.inventoryUrl + item.appid}/${item.contextid}/`,
            (transport) => {
                if (!(transport.responseJSON && transport.responseJSON.success)) {
                    return done(null);
                }

                const inventory = transport.responseJSON.rgInventory;

                for (const child in inventory) {
                    if (
                        marketListingsRelistedAssets.indexOf(child) == -1 &&
                        inventory[child].appid == item.appid &&
                        (inventory[child].market_hash_name == decodedMarketHashName ||
                            inventory[child].market_hash_name == marketHashName)
                    ) {
                        return done(child);
                    }
                }

                return done(null);
            },
        );
    };
}

// The redesigned page: the hash name comes from the listing's record, and the inventory from
// the inventory endpoint (see inventory.ts). The same match as the legacy page makes, except
// that a record's hash name is the name itself, so there is no URL-encoded form to try.
function returnedAssetFromRecord(item, record: SellListing, steamId: string): ReturnedAssetLookup {
    return (done) => {
        findInventoryAsset(
            { steamId, appid: item.appid, contextid: item.contextid },
            (asset) =>
                marketListingsRelistedAssets.indexOf(asset.assetid) == -1 &&
                String(asset.appid) == String(item.appid) &&
                asset.marketHashName == record.description.market_hash_name,
            (_errorCode, asset) => done(asset == null ? null : asset.assetid),
        );
    };
}

export function marketOverpricedQueueWorker(item, _ignoreErrors, done) {
    let listingUI = getListingFromLists(item.listing);
    if (listingUI == null) {
        logConsole(`Listing ${item.listing} not found in the lists, skipping.`);

        done(true);

        return;
    }

    listingUI = listingUI.elm;

    // The row shows it is being worked on until the task reports, whichever way it ends.
    showRowSpinner(listingUI);

    const callback = (success: boolean) => {
        hideRowSpinner(listingUI);
        done(success);
    };

    // Chosen by where the listing came from, not by which page this is: a listing with a
    // record was drawn by the panel and has no Steam markup or legacy globals behind it.
    const record = listingRecordFor(item.listing);
    let findReturnedAsset: ReturnedAssetLookup;

    if (record == null) {
        findReturnedAsset = returnedAssetFromPage(item, listingUI);
    } else {
        const steamId = steamPage.steamId();

        // Without the id there is no inventory to look in, so the sell could never happen.
        // Stop before the listing is removed rather than after.
        if (!steamId) {
            logConsole(`Relisting ${item.listing} skipped: no Steam id on this page.`);
            $('.actual_content', listingUI).css('background', COLOR_ERROR);

            return callback(false);
        }

        findReturnedAsset = returnedAssetFromRecord(item, record, String(steamId));
    }

    // The forced retry runs this whole worker again on the same task. The listing was removed
    // by the first attempt, so asking Steam to remove it a second time fails and the retry
    // gives up before it reaches the sell it exists to rescue.
    const removeOnce = (done) => {
        if (item.listingRemoved) {
            done(false);

            return;
        }

        market.removeListing(item.listing, false, (errorRemove) => {
            if (!errorRemove) {
                item.listingRemoved = true;
            }

            done(errorRemove);
        });
    };

    removeOnce((errorRemove) => {
        if (!errorRemove) {
            $('.actual_content', listingUI).css('background', COLOR_PENDING);

            setTimeout(
                () => {
                    findReturnedAsset((newAssetId) => {
                        if (newAssetId == null) {
                            $('.actual_content', listingUI).css('background', COLOR_ERROR);
                            return callback(false);
                        }

                        item.assetid = newAssetId;

                        market.sellItem(item, item.sellPrice, (errorSell, dataSell) => {
                            if (!errorSell) {
                                // Recorded only once the asset is actually listed
                                // again. Recording it before the sell was attempted
                                // meant a failed relist poisoned its own retry: the
                                // scan above skips assets in this list, so the single
                                // forced retry -- which exists precisely to rescue an
                                // item whose listing has already been removed -- would
                                // pass over the right asset and either relist a
                                // different copy or give up with no asset found.
                                marketListingsRelistedAssets.push(newAssetId);

                                $('.actual_content', listingUI).css('background', COLOR_SUCCESS);

                                setTimeout(() => {
                                    removeListingFromLists(item.listing);

                                    // Listings are removed from the lists a few
                                    // seconds after they are relisted or removed,
                                    // which can be after the queue drained, so
                                    // refresh the counts here as well.
                                    refreshMarketOverpricedButtons();
                                }, 3000);

                                return callback(true);
                            } else {
                                // Steam says why it refused, and the reason is worth
                                // having: the item is out of its listing by this
                                // point, so a red row on its own does not say whether
                                // to try again or stop.
                                const message = dataSell?.message || '';

                                logConsole(
                                    `Relisting ${item.listing} failed${message ? `: ${message}` : '.'}`,
                                );

                                $('.actual_content', listingUI).css('background', COLOR_ERROR);
                                return callback(false);
                            }
                        });
                    });
                },
                getRandomInt(1500, 2500),
            ); // Wait a little to make sure the item is returned to inventory.
        } else {
            $('.actual_content', listingUI).css('background', COLOR_ERROR);
            return callback(false);
        }
    });
}

// Queue an overpriced item listing to be relisted.
// A listing is only queued once, however it was picked: automatic relisting, relist
// overpriced and relist selected all end up here and can well name the same listing.
export function queueOverpricedItemListing(listingid) {
    if (marketRelistQueuedListings.has(listingid)) {
        return;
    }

    const assetInfo = getAssetInfoFromListingId(listingid);

    // A listing with no state has not been priced yet, so there is nothing to relist at.
    const state = listingState.get(listingid);
    const price = state == null ? -1 : state.sellPrice;

    if (price > 0) {
        marketOverpricedQueue.push({
            listing: listingid,
            assetid: assetInfo.assetid,
            contextid: assetInfo.contextid,
            appid: assetInfo.appid,
            // sellItem lists `item.amount || 1`. Without the quantity a listing of several
            // units was removed whole and put back as one, leaving the rest in the inventory.
            amount: assetInfo.amount,
            sellPrice: price,
        });

        marketRelistQueuedListings.add(listingid);
        marketProgress.relistTotal += 1;

        addWork(1);
        refreshMarketOverpricedButtons();
    }
}

// Shows the number of overpriced listings on the overpriced buttons.
// The count is taken from the matching items so it reflects exactly what the buttons act on,
// which means it follows the search box and the "Overpriced only" filter alike.
//
// While a relist run is in progress the relist overpriced button shows the progress of the
// shared relist queue instead of the count, and is marked busy because everything it would
// queue is already queued. Relist selected is left alone: it acts on a hand-picked
// selection, which is not what a run started somewhere else is working through.
export function updateMarketOverpricedButtons() {
    const isRelisting = marketProgress.relistTotal > 0;

    $('.market_listing_buttons').each(function () {
        const selection = selectionFor(this);

        if (selection == null) {
            return;
        }

        const { list, group } = selection;

        // The filter selects on the same verdict class this counts, and both are written by
        // the pricing pass one row at a time -- so a listing that has just become overpriced
        // has to enter the filter before it is counted, or the count would describe a list
        // the user is not looking at. Reading matchingItems afterwards is what picks that up.
        refreshOverpricedFilter(list, group);

        const rows = list.matchingItems;
        const count = rows.filter((item) => $(item.elm).hasClass(VERDICT_OVERPRICED)).length;

        $('.relist_overpriced > span', group).text(
            isRelisting
                ? `Relisting ${marketProgress.relistDone}/${marketProgress.relistTotal}`
                : `Relist overpriced (${count})`,
        );

        $('.relist_overpriced', group).toggleClass('see_button_busy', isRelisting);

        $('.select_overpriced > span', group).text(`Select overpriced (${count})`);
    });
}
