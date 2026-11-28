// Loading the wallet on the redesigned market page.
//
// Legacy pages hand the wallet over as g_rgWalletInfo, so currency.ts reads it at module load.
// The redesigned page defines no such global. Its userbillinginfo endpoint returns the same
// wallet_info object, key for key, with `success` as 1 rather than true, so the fee maths
// takes it unchanged.

import { request } from '../net/request.ts';
import { applyWallet } from './currency.ts';
import { market } from './market.ts';

export function loadWalletFromBillingInfo(callback: (error: Error | null) => void): void {
    request(
        `${window.location.origin}/market/userbillinginfo`,
        { method: 'GET', responseType: 'json' },
        (error, data) => {
            if (error) {
                callback(error);
                return;
            }

            const walletInfo = data?.wallet_info;

            if (walletInfo == null || typeof walletInfo !== 'object') {
                callback(new Error('userbillinginfo returned no wallet_info'));
                return;
            }

            applyWallet(walletInfo);
            market.walletInfo = walletInfo;

            callback(null);
        },
    );
}
