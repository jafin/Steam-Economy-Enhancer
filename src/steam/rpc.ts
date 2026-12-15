// Steam's market RPC: the query protocol behind the redesigned market pages (see GLOSSARY.md).
//
// A request is GET <route>?q=<method>&qp=<JSON array of arguments> with the header
// x-valve-request-type: queryAction, and the answer arrives wrapped as {data: ...}. Steam
// changes this without notice -- in December 2026 it moved the wallet onto it and renamed the
// paged lists' fields in the same week -- so everything known about the protocol lives here,
// and a caller states only which method it wants and how to read the answer.
//
// What counts as Steam declining is deliberately left to each caller: it differs per method
// (eResult, success, a field being present), and docs/adr/0002 records why one rule must not
// be applied to every endpoint.
//
// Every URL is built from REQUEST_MARKET_PREFIX, so each call gets request()'s market delay
// because of what it is rather than because window.location happens to match.

import { ERROR_DATA, ERROR_FAILED, ERROR_SUCCESS } from '../constants.ts';
import { request, REQUEST_MARKET_PREFIX } from '../net/request.ts';
import type { RequestTransport } from '../net/request.ts';
import { isRecord, toNumber } from '../util/parse.ts';

// The routes the RPC is known to be served from.
export type MarketRpcRoute = 'actions' | 'orderbook';

const RPC_HEADERS = { 'x-valve-request-type': 'queryAction' };

export function marketRpcUrl(route: MarketRpcRoute, method: string, args: unknown[]): string {
    return `${REQUEST_MARKET_PREFIX}${route}?q=${method}&qp=${encodeURIComponent(
        JSON.stringify(args),
    )}`;
}

// callback(errorCode, value, error):
//   ERROR_SUCCESS, value          read() returned something
//   ERROR_DATA,    null           Steam answered and read() returned null: declined
//   ERROR_FAILED,  null, error    the request failed; error is request()'s, with its status
export type MarketRpcCallback<T> = (
    errorCode: number | null,
    value: T | null,
    error?: Error,
) => void;

// One request. read() receives the unwrapped answer -- what Steam put under `data` -- and
// returns the value the caller wants, or null when Steam declined.
export function queryMarketRpc<T>(
    route: MarketRpcRoute,
    method: string,
    args: unknown[],
    read: (payload: unknown) => T | null,
    callback: MarketRpcCallback<T>,
    transport?: RequestTransport,
): void {
    request(
        marketRpcUrl(route, method, args),
        { method: 'GET', headers: RPC_HEADERS, responseType: 'json' },
        (error, response) => {
            if (error) {
                callback(ERROR_FAILED, null, error);
                return;
            }

            const value = read(response?.data);

            if (value === null) {
                callback(ERROR_DATA, null);
                return;
            }

            callback(ERROR_SUCCESS, value);
        },
        transport ? { transport } : undefined,
    );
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
export const PAGE_COUNT = 50;

export interface MarketRpcPaging<T> {
    method: string;
    // The method's arguments after start and count.
    extraArgs: unknown[];
    // Whether Steam declined, judged on one page's unwrapped answer. A declined page must not
    // read as an empty list: the caller would conclude there is nothing there.
    declined: (payload: Record<string, unknown>) => boolean;
    // One element of rgItems, or null to skip it.
    parse: (raw: unknown) => T | null;
    // Told about each page as it arrives, before the next is asked for, so a caller can show
    // the first fifty without waiting for the rest.
    onPage?: (items: T[], skipped: number) => void;
    // The answer to (0, PAGE_COUNT) when the caller already holds it. Used instead of asking
    // when it passes the same check an answer from Steam would; asked for otherwise.
    firstPage?: unknown;
}

// Every page of a paged /market/actions method, as one result. Pages arrive as rgItems with
// the overall count in cTotal.
export function queryMarketRpcPages<T>(
    paging: MarketRpcPaging<T>,
    callback: (errorCode: number | null, result: FetchResult<T> | null) => void,
    transport?: RequestTransport,
): void {
    const items: T[] = [];
    let skipped = 0;

    const usablePage = (payload: unknown) =>
        isRecord(payload) && !paging.declined(payload) && Array.isArray(payload.rgItems)
            ? payload
            : null;

    const fetchPage = (start: number) => {
        const held = start === 0 ? usablePage(paging.firstPage) : null;

        if (held !== null) {
            takePage(start, ERROR_SUCCESS, held);
            return;
        }

        queryMarketRpc(
            'actions',
            paging.method,
            [start, PAGE_COUNT, ...paging.extraArgs],
            usablePage,
            (errorCode, payload) => takePage(start, errorCode, payload),
            transport,
        );
    };

    function takePage(start: number, errorCode: number | null, payload) {
        if (errorCode !== ERROR_SUCCESS || payload === null) {
            callback(errorCode, null);
            return;
        }

        const page = payload.rgItems as unknown[];
        const pageItems: T[] = [];
        let pageSkipped = 0;

        for (const raw of page) {
            const parsed = paging.parse(raw);

            if (parsed === null) {
                pageSkipped++;
            } else {
                pageItems.push(parsed);
            }
        }

        items.push(...pageItems);
        skipped += pageSkipped;
        paging.onPage?.(pageItems, pageSkipped);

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
    }

    fetchPage(0);
}
