// Loading the wallet on the redesigned market page.
//
// Legacy pages hand the wallet over as g_rgWalletInfo, so currency.ts reads it at module load.
// The redesigned page defines no such global. Steam's own page asks its market RPC for
// QueryUserBillingInfo, and so does this: the answer's wallet_info is the same object
// g_rgWalletInfo was, key for key, with `success` as 1 rather than true, so the fee maths
// takes it unchanged.
//
// This used to be GET /market/userbillinginfo, which answered the same wallet_info unwrapped.
// Steam removed that endpoint in December 2026 (it now 404s).

import type { RequestTransport } from '../net/request.ts';
import { ERROR_DATA } from '../constants.ts';
import type { WalletInfo } from './globals.d.ts';
import { applyWallet } from './currency.ts';
import { market } from './market.ts';
import { queryMarketRpc } from './rpc.ts';

// Declined here means the answer carries no wallet_info object; `success` is not consulted,
// as it never was for this endpoint. The object is taken as Steam's WalletInfo unchecked, as
// g_rgWalletInfo always was.
function readWalletInfo(payload: unknown): WalletInfo | null {
    const walletInfo = (payload as { wallet_info?: unknown } | null | undefined)?.wallet_info;

    return walletInfo != null && typeof walletInfo === 'object' ? (walletInfo as WalletInfo) : null;
}

export function loadWalletFromBillingInfo(
    callback: (error: Error | null) => void,
    transport?: RequestTransport,
): void {
    queryMarketRpc(
        'actions',
        'QueryUserBillingInfo',
        [],
        readWalletInfo,
        (errorCode, walletInfo, error) => {
            if (errorCode === ERROR_DATA) {
                callback(new Error('QueryUserBillingInfo returned no wallet_info'));
                return;
            }

            if (walletInfo === null) {
                callback(error ?? new Error('QueryUserBillingInfo failed'));
                return;
            }

            applyWallet(walletInfo);
            market.walletInfo = walletInfo;

            callback(null);
        },
        transport,
    );
}
