// Loading the wallet on the redesigned market page.
//
// Legacy pages hand the wallet over as g_rgWalletInfo, so currency.ts reads it at module load.
// The redesigned page defines no such global. Steam's own page asks its market RPC for
// QueryUserBillingInfo, and so does this: the answer's wallet_info is the same object
// g_rgWalletInfo was, key for key, with `success` as 1 rather than true, so the fee maths
// takes it unchanged.
//
// This used to be GET /market/userbillinginfo, which answered the same wallet_info unwrapped.
// Steam removed that endpoint in December 2026 (it now 404s); the RPC wraps its answer in
// {data: ...}, the same envelope src/market/myListings.ts reads.

import { request } from '../net/request.ts';
import { applyWallet } from './currency.ts';
import { market } from './market.ts';

export function loadWalletFromBillingInfo(callback: (error: Error | null) => void): void {
    request(
        `${window.location.origin}/market/actions?q=QueryUserBillingInfo&qp=${encodeURIComponent('[]')}`,
        {
            method: 'GET',
            headers: { 'x-valve-request-type': 'queryAction' },
            responseType: 'json',
        },
        (error, response) => {
            if (error) {
                callback(error);
                return;
            }

            const walletInfo = response?.data?.wallet_info;

            if (walletInfo == null || typeof walletInfo !== 'object') {
                callback(new Error('QueryUserBillingInfo returned no wallet_info'));
                return;
            }

            applyWallet(walletInfo);
            market.walletInfo = walletInfo;

            callback(null);
        },
    );
}
