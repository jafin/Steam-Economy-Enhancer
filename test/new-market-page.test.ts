import { test, vi } from 'vitest';
import assert from 'node:assert';
import { createSteamPage } from '../src/steam/page.ts';
import { marketRpcUrl } from '../src/steam/rpc.ts';
import { ajaxCalls } from './fakes/ajax.ts';

// Steam's redesigned market page is a React app with none of the legacy globals. These tests
// run the adapter and the startup path against a window shaped like it, as observed live.

const { initializeMarketUI } = vi.hoisted(() => ({ initializeMarketUI: vi.fn() }));
vi.mock('../src/market/ui.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../src/market/ui.ts')>()),
    initializeMarketUI,
}));

function newPageWindow(): any {
    return {
        SSR: { renderContext: {}, loaderData: {} },
        UserConfig: { logged_in: true, steamid: '76561190000000042' },
        Config: { COUNTRY: 'AU' },
    };
}

test('the adapter recognises the redesigned page and reads session facts from it', () => {
    const page = createSteamPage(newPageWindow());

    assert.strictEqual(page.isNewMarketPage(), true);
    assert.strictEqual(page.isLoggedIn(), true);
    assert.strictEqual(page.countryCode(), 'AU');
    assert.strictEqual(page.walletInfo(), undefined);
    assert.strictEqual(page.steamId(), '76561190000000042');
});

test('the adapter reads the Steam id from the legacy global where there is one', () => {
    const page = createSteamPage({
        g_steamID: '76561190000000000',
        UserConfig: { steamid: '76561190000000042' },
    });

    assert.strictEqual(page.steamId(), '76561190000000000');
    // Steam sets it to false for a visitor who is not logged in, and that is the answer.
    assert.strictEqual(createSteamPage({ g_steamID: false }).steamId(), false);
});

test('the adapter does not take a legacy page for the redesigned one', () => {
    const page = createSteamPage({ g_bLoggedIn: true, g_strCountryCode: 'NL' });

    assert.strictEqual(page.isNewMarketPage(), false);
    assert.strictEqual(page.countryCode(), 'NL');
});

test('the adapter formats and names currencies without Steam global.js', () => {
    const page = createSteamPage(newPageWindow());

    assert.strictEqual(page.currencyCode(21), 'AUD');
    assert.strictEqual(page.formatPrice(1234, 'AUD', 'AU'), 'A$ 12.34');
});

test('the adapter prefers the page own currency functions when it has them', () => {
    const page = createSteamPage({
        GetCurrencyCode: () => 'PAGE',
        v_currencyformat: () => 'page-formatted',
    });

    assert.strictEqual(page.currencyCode(21), 'PAGE');
    assert.strictEqual(page.formatPrice(1234, 'AUD', 'AU'), 'page-formatted');
});

test('bootstrap on the redesigned page fetches the wallet, then shows the listings panel, and never runs the old market UI', async () => {
    (globalThis as any).unsafeWindow = newPageWindow();
    (window as any).happyDOM.setURL('https://steamcommunity.com/market/activelistings');
    document.body.innerHTML = '<nav><a href="activelistings"></a><a href="buyorders"></a></nav>';
    vi.resetModules();

    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const main = await import('../src/main.ts');
    const { currency } = await import('../src/steam/currency.ts');
    const { market } = await import('../src/steam/market.ts');

    assert.strictEqual(currency.code, 'EUR', 'defaults hold until the wallet arrives');

    main.bootstrap();
    await vi.waitFor(() => assert.strictEqual(ajaxCalls.length, 1));
    assert.strictEqual(
        document.getElementById('see_listings_panel'),
        null,
        'not before the wallet',
    );

    const settings: any = ajaxCalls[0];
    assert.strictEqual(settings.url, marketRpcUrl('actions', 'QueryUserBillingInfo', []));
    assert.strictEqual(settings.type, 'GET');
    assert.strictEqual(settings.dataType, 'json');
    assert.deepStrictEqual(settings.headers, { 'x-valve-request-type': 'queryAction' });

    const wallet = { wallet_currency: 21, wallet_country: 'AU', wallet_fee_percent: 0.05 };
    settings.success({ data: { success: true, wallet_info: wallet } });
    // request() sends one at a time and takes the next only once this one completes.
    settings.complete({ status: 200, responseText: '' }, 'success');

    await vi.waitFor(() => assert.strictEqual(currency.code, 'AUD'));
    assert.strictEqual(currency.country, 'AU');
    assert.strictEqual(market.walletInfo, wallet);

    // The panel goes in under the tab bar and asks for the listings.
    await vi.waitFor(() => assert.strictEqual(ajaxCalls.length, 2));
    assert.match((ajaxCalls[1] as any).url, /\/market\/actions\?q=QueryMyListings/);
    assert.strictEqual(
        document.getElementById('see_listings_panel')?.previousElementSibling,
        document.querySelector('nav'),
    );
    assert.strictEqual(info.mock.calls.length, 0);
    assert.strictEqual(initializeMarketUI.mock.calls.length, 0);

    info.mockRestore();
    document.body.innerHTML = '';
    (window as any).happyDOM.setURL('https://steamcommunity.com/market/');
    // Re-imports the whole module graph, which under a full parallel run takes about as long
    // as the default five seconds: 4.6 to 5.2 s measured, against 1.4 s on its own.
}, 20000);

test('a failed wallet fetch passes the request error on, and a missing wallet_info is an error too', async () => {
    const { loadWalletFromBillingInfo } = await import('../src/steam/wallet.ts');
    const { request } = await import('../src/net/request.ts');
    request.pending = false;
    request.queue.length = 0;

    const answer =
        (respond: (settings: any) => void) =>
        (settings: any): void => {
            respond(settings);
            settings.complete({ status: 200, responseText: '' }, 'success');
        };

    let failed: Error | null | undefined;
    loadWalletFromBillingInfo(
        (error) => (failed = error),
        answer((s) => s.error({ status: 500, responseText: '' }, 'error', '')),
    );
    await vi.waitFor(() => assert.match(String(failed?.message), /500/));

    request.pending = false;
    let missing: Error | null | undefined;
    loadWalletFromBillingInfo(
        (error) => (missing = error),
        answer((s) => s.success({ data: { success: true } })),
    );
    await vi.waitFor(() =>
        assert.strictEqual(missing?.message, 'QueryUserBillingInfo returned no wallet_info'),
    );
});
