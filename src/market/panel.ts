// The script's own listings panel, for the redesigned market page.
//
// /market/activelistings is a server-rendered React app. It has no listing markup to attach
// to and its class names are hashed per build, so the script draws its own rows from the
// records in myListings.ts. The rows use the class names Steam's legacy page had, which is
// what lets the row spinner, the price and liquidity grids, list.js search and sort, the
// checkboxes and the selection helpers run here unchanged.
//
// Nothing is read back out of that markup. Every value comes from the store, and the pricing
// worker, the sort and the asset lookup reach it through the record source registered below.
//
// Remove and relist are the legacy page's own: the same buttons, bound by the same
// bindListingControls, feeding the same queues. When a listing leaves the list its record
// leaves the store with it.

import { ERROR_SUCCESS } from '../constants.ts';
import { formatPrice } from '../pricing/algorithms.ts';
import { currency } from '../steam/currency.ts';
import { setListingRecordSource } from './assets.ts';
import { addMarketListings, marketListingsQueue, type ListingPricingTask } from './listings.ts';
import { fetchMyListings, type SellListing } from './myListings.ts';
import { addWork, setProgressBar, setProgressSpinner, workDone } from './progress.ts';
import { refreshMarketOverpricedButtons } from './relist.ts';
import { getListFromContainer, setListingRemovedListener } from './rows.ts';
import { SPINNER_BARS } from './rowSpinner.ts';
import { resortMarketListings, sortMarketListings } from './sort.ts';
import { bindListingControls, updateMarketSelectAllButton } from './ui.ts';
import $ from 'jquery';
import * as luxon from 'luxon';

// The records the panel has rendered, by listing id. A row is drawn from its record and its
// record is the only thing later code reads about it.
export type ListingStore = Map<string, SellListing>;

// Built once per page load and kept for its whole life. React removes the element on a client
// route change; list.js and the queues hold references into it, so the same element goes back
// in rather than a rebuilt one.
export interface ListingsPanel {
    root: HTMLElement;
    store: ListingStore;
    // Listings Steam sent that could not be read. Kept because the status line that reports
    // them is rewritten whenever a listing leaves the panel.
    skipped: number;
    // While later pages of listings are still on their way.
    loading: boolean;
}

const ITEM_IMAGE_URL = 'https://community.fastly.steamstatic.com/economy/image/';

export function createListingsPanel(): ListingsPanel {
    const root = document.createElement('div');

    root.id = 'see_listings_panel';
    // .market_home_listing_table and .my_market_header are what selection.ts walks to from a
    // button or a column header.
    root.className = 'market_home_listing_table see_panel';
    root.innerHTML = `
        <div class="my_market_header">
            <div class="see_panel_title">
                <span class="see_panel_caption">Steam Economy Enhancer view of your sell listings</span>
                <span class="see_panel_status"></span>
                <a class="see_steam_list_toggle">Show Steam's list</a>
            </div>
            <div class="see_progress_row">
                <progress id="see_market_progress" value="1" max="1" hidden></progress>
                <div id="see_market_progress_spinner" class="spinner see_spinner_small" hidden>${SPINNER_BARS}</div>
            </div>
            <div class="market_listing_buttons">
                <a class="item_market_action_button item_market_action_button_green select_all market_listing_button">
                    <span class="item_market_action_button_contents">Select all</span>
                </a>
                <a class="item_market_action_button item_market_action_button_green remove_selected market_listing_button">
                    <span class="item_market_action_button_contents">Remove selected</span>
                </a>
                <a class="item_market_action_button item_market_action_button_green relist_selected market_listing_button" style="margin-left:auto">
                    <span class="item_market_action_button_contents">Relist selected</span>
                </a>
                <a class="item_market_action_button item_market_action_button_green relist_overpriced market_listing_button">
                    <span class="item_market_action_button_contents">Relist overpriced (0)</span>
                </a>
                <a class="item_market_action_button item_market_action_button_green select_overpriced market_listing_button">
                    <span class="item_market_action_button_contents">Select overpriced (0)</span>
                </a>
                <label class="market_overpriced_filter_label">
                    <input type="checkbox" class="market_overpriced_filter"> Overpriced only
                </label>
            </div>
        </div>
        <div class="market_listing_table_header">
            <span class="market_listing_right_cell market_listing_edit_buttons"></span>
            <span class="market_listing_right_cell market_listing_my_price">PRICE</span>
            <span class="market_listing_right_cell market_listing_listed_date">LISTED ON</span>
            <span>NAME</span>
        </div>
        <div class="market_listing_see"></div>`;

    const store: ListingStore = new Map();
    const panel: ListingsPanel = { root, store, skipped: 0, loading: false };

    setListingRecordSource((listingId) => store.get(listingId));
    setListingRemovedListener((listingId) => {
        if (store.delete(listingId)) {
            showTotals(panel);
        }
    });
    setProgressBar(root.querySelector('progress') as HTMLProgressElement);
    setProgressSpinner(root.querySelector('.see_spinner_small') as HTMLElement);

    bindListingControls(root);
    $(root).on('change', '.market_select_item', () => updateMarketSelectAllButton());

    return panel;
}

export function renderListingRow(listing: SellListing): HTMLElement {
    const { description } = listing;
    const row = $(`
        <div class="market_listing_row">
            <img class="market_listing_item_img" alt="">
            <div class="market_listing_right_cell market_listing_edit_buttons actual_content">
                <div class="market_listing_cancel_button">
                    <div class="market_listing_select">
                        <input type="checkbox" class="market_select_item"/>
                    </div>
                </div>
            </div>
            <div class="market_listing_right_cell market_listing_my_price">
                <span class="market_table_value"><span class="market_listing_price"></span></span>
            </div>
            <div class="market_listing_right_cell market_listing_listed_date"></div>
            <div class="market_listing_item_name_block">
                <span class="market_listing_item_name"><a class="market_listing_item_name_link"></a></span>
                <br/>
                <span class="market_listing_game_name"></span>
            </div>
        </div>`);

    row.attr('id', `mylisting_${listing.listingId}`);
    $('.market_listing_item_img', row).attr(
        'src',
        `${ITEM_IMAGE_URL}${description.icon_url}/38fx38f`,
    );
    $('.market_listing_price', row).text(
        `${formatPrice(listing.buyerPrice)} (${formatPrice(listing.sellerPrice)})`,
    );
    $('.market_listing_listed_date', row).text(
        luxon.DateTime.fromMillis(listing.createdAt).toFormat('d MMM'),
    );
    $('.market_listing_item_name', row).attr('id', `mylisting_${listing.listingId}_name`);
    $('.market_listing_item_name_link', row)
        .attr(
            'href',
            `/market/listings/${listing.appid}/${encodeURIComponent(description.market_hash_name)}`,
        )
        .text(description.name);
    $('.market_listing_game_name', row).text(description.type);

    return row[0];
}

// Only a listing that is live on the market has a price worth judging. One listed in another
// currency than the wallet is left alone as well: the order book answers in the wallet's
// currency, and comparing the two would colour the row with a verdict that means nothing.
function isPriceable(listing: SellListing): boolean {
    return listing.category === 'active' && listing.eCurrency === currency.id;
}

function setStatus(panel: ListingsPanel, text: string): void {
    $('.see_panel_status', panel.root).text(text);
}

// The count, units and money of the listings the panel holds.
function showTotals(panel: ListingsPanel): void {
    let units = 0;
    let buyerTotal = 0;
    let sellerTotal = 0;

    for (const listing of panel.store.values()) {
        units += listing.amount;
        buyerTotal += listing.buyerPrice * listing.amount;
        sellerTotal += listing.sellerPrice * listing.amount;
    }

    setStatus(
        panel,
        `${panel.store.size} [${units}], Listed ${formatPrice(buyerTotal)} · You get ${formatPrice(sellerTotal)}` +
            (panel.skipped > 0 ? `. ${panel.skipped} could not be read and are not shown.` : '') +
            (panel.loading ? '. Loading more…' : ''),
    );
}

// Draws a page of listings and queues the priceable ones for a verdict. Called once per page,
// so the first rows are priced while later pages are still being fetched.
export function showListings(panel: ListingsPanel, listings: SellListing[], skipped = 0): void {
    const container = $('.market_listing_see', panel.root);
    const shown: SellListing[] = [];

    for (const listing of listings) {
        // Steam sometimes returns the same listing twice, especially while items are being
        // listed.
        if (panel.store.has(listing.listingId)) {
            continue;
        }

        panel.store.set(listing.listingId, listing);
        container.append(renderListingRow(listing));
        shown.push(listing);
    }

    panel.skipped += skipped;
    showTotals(panel);

    // list.js takes its row template from the first row, so an empty list is not indexed.
    if (shown.length === 0) {
        return;
    }

    const list = getListFromContainer($(panel.root));

    if (list == null) {
        addMarketListings(container);
        container.checkboxes('range', true);
        sortMarketListings($(panel.root), false, false, true);
    } else {
        addRowsToList(panel, list);
    }

    const priceable = shown.filter(isPriceable);

    for (const listing of priceable) {
        const task: ListingPricingTask = {
            listingid: listing.listingId,
            appid: listing.appid,
            contextid: listing.contextid,
            assetid: listing.assetid,
        };

        marketListingsQueue.push(task);
    }

    if (priceable.length > 0) {
        addWork(priceable.length);
    }
}

// list.js indexes the rows that exist when it is built, so rows appended for a later page are
// indexed again. Indexing again forgets the search, and the new rows sit at the bottom, so the
// search, the sort the header shows and the overpriced filter are all put back.
function addRowsToList(panel: ListingsPanel, list): void {
    list.reIndex();

    const query = String($('.search', panel.root).val() ?? '');
    if (query !== '') {
        list.search(query);
    }

    resortMarketListings($(panel.root));
    refreshMarketOverpricedButtons();
    updateMarketSelectAllButton();
}

function loadListings(panel: ListingsPanel): void {
    setStatus(panel, 'Loading…');
    addWork(1);
    panel.loading = true;

    fetchMyListings(
        'active',
        (errorCode) => {
            workDone();
            panel.loading = false;

            if (errorCode === ERROR_SUCCESS) {
                showTotals(panel);
                return;
            }

            // The pages that did arrive stay on the panel and are priced; only the rest are
            // missing.
            setStatus(
                panel,
                panel.store.size === 0
                    ? 'Could not load your listings. Reload the page to try again.'
                    : `Showing ${panel.store.size} listings, but could not load the rest. Reload the page to try again.`,
            );
        },
        { onPage: (listings, skipped) => showListings(panel, listings, skipped) },
    );
}

const ACTIVE_LISTINGS_PATH = '/market/activelistings';

export function isActiveListingsRoute(pathname: string = window.location.pathname): boolean {
    return pathname.replace(/\/+$/, '') === ACTIVE_LISTINGS_PATH;
}

// The buy orders tab link is the one stable handle on the tab bar, since every class name on
// the page is a build hash. Matched by the path it resolves to, not by its href text: Steam
// served `buyorders` until December 2026 and `https://steamcommunity.com/market/buyorders`
// since, and an exact href match found nothing, so the panel never appeared. A link with a
// query string is not the tab: the page's language menu links to the current path with `?l=`.
const BUY_ORDERS_PATH = '/market/buyorders';

function findMarketTabBar(): Element | null {
    const buyOrdersTab = Array.from(document.querySelectorAll('a[href]')).find(
        (link) =>
            link instanceof HTMLAnchorElement &&
            link.search === '' &&
            link.pathname.replace(/\/+$/, '') === BUY_ORDERS_PATH,
    );

    return buyOrdersTab?.parentElement ?? null;
}

const MOUNT_DEBOUNCE_MS = 50;

// Keeps the panel under the market tab bar while the route is activelistings, and out of the
// page on every other route.
//
// React hydrates the whole document and the market tabs are client routes: the path changes
// with no reload, and React drops a foreign node inside its content when it swaps the route.
// So the observer puts the same element back whenever it has gone and the route still wants
// it. `onMounted` runs after each insertion. Returns the function that stops the observer.
export function keepPanelMounted(root: HTMLElement, onMounted: () => void = () => {}): () => void {
    const sync = () => {
        if (!isActiveListingsRoute()) {
            root.remove();
            return;
        }

        if (root.isConnected) {
            return;
        }

        const tabBar = findMarketTabBar();

        if (tabBar == null) {
            return;
        }

        tabBar.after(root);
        onMounted();
    };

    let pending = false;

    // Fires for every DOM change on a busy page, so the two cheap reads come first and the
    // work is coalesced.
    const observer = new MutationObserver(() => {
        if (pending || isActiveListingsRoute() === root.isConnected) {
            return;
        }

        pending = true;
        setTimeout(() => {
            pending = false;
            sync();
        }, MOUNT_DEBOUNCE_MS);
    });

    observer.observe(document.body, { childList: true, subtree: true });
    sync();

    return () => observer.disconnect();
}

// Steam's own list of the same listings, drawn below the panel: the first later sibling that
// links to a market listing. Found by what it contains because its class names are build
// hashes.
export function findSteamListingsList(root: HTMLElement): HTMLElement | null {
    for (let el = root.nextElementSibling; el != null; el = el.nextElementSibling) {
        if (el instanceof HTMLElement && el.querySelector('a[href*="/market/listings/"]')) {
            return el;
        }
    }

    return null;
}

// Hides Steam's list under the panel, which shows the same listings, until the user asks for
// it. An inline display rather than the hidden attribute, which any display rule in Steam's
// stylesheet would override. React renders that list after the panel goes in and rebuilds it
// when its own data changes, so an observer keeps applying the choice. Returns the function
// that stops it.
export function keepSteamListHidden(root: HTMLElement): () => void {
    let showSteamList = false;

    const sync = () => {
        const list = findSteamListingsList(root);

        if (list == null) {
            return;
        }

        if (showSteamList) {
            list.style.removeProperty('display');
        } else if (list.style.display !== 'none') {
            list.style.setProperty('display', 'none', 'important');
        }
    };

    const toggle = $('.see_steam_list_toggle', root);

    toggle.on('click', () => {
        showSteamList = !showSteamList;
        toggle.text(showSteamList ? "Hide Steam's list" : "Show Steam's list");
        sync();
    });

    let pending = false;

    const observer = new MutationObserver(() => {
        if (pending || !root.isConnected) {
            return;
        }

        pending = true;
        setTimeout(() => {
            pending = false;
            sync();
        }, MOUNT_DEBOUNCE_MS);
    });

    observer.observe(document.body, { childList: true, subtree: true });
    sync();

    return () => {
        observer.disconnect();
        toggle.off('click');
    };
}

// The listings are fetched the first time the panel reaches the page, which is at once on
// /market/activelistings and on the first visit to that tab otherwise.
export function initializeListingsPanel(): ListingsPanel {
    const panel = createListingsPanel();
    let loadStarted = false;

    keepSteamListHidden(panel.root);

    keepPanelMounted(panel.root, () => {
        if (!loadStarted) {
            loadStarted = true;
            loadListings(panel);
            return;
        }

        // Both look their buttons up in the document, so neither reached the panel while it
        // was off the page.
        refreshMarketOverpricedButtons();
        updateMarketSelectAllButton();
    });

    return panel;
}
