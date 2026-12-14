import type { MonkeyUserScript } from 'vite-plugin-monkey';
import { ICON } from './src/icon.ts';

// The userscript metadata block, previously the comment header at the top of code.user.js.
//
// Two things changed when this fork stopped tracking upstream. The identity fields point at
// jafin rather than Nuklon -- @name included, so an install of this fork does not collide
// with an install of upstream -- and @downloadURL/@updateURL point at this repository.
// Leaving those two at their old values would have auto-updated every user of this fork back
// to upstream on the next check, silently erasing the fork.
//
// @author names both: this fork's maintainer first, then Nuklon, who wrote the script this
// is a hard fork of. The identity that must stay distinct is @name and the update URLs, not
// the credit line.
//
// @version is not set here: every build derives it from the last git tag and the
// conventional-commit messages since it, so a local build and a CI build at the same commit
// agree. See scripts/version.ts for the rules and vite.config.ts for the wiring.
//
// The @require list is five entries, not the original eight. jquery-observe and checkboxes.js
// were pinned to raw.githubusercontent.com commit URLs -- a host GitHub does not support as
// a CDN -- and are now vendored under src/vendor/ and bundled. jQuery UI is gone: the script
// called exactly one of its widgets, `selectable`, and paid 250KB over the wire for it. The
// inventory selection that used it is now plain DOM code in src/inventory/ui.ts, so there is
// no replacement entry here to add -- see the comment above initializeInventorySelection().
export const userscript: MonkeyUserScript = {
    name: 'Steam Economy Enhancer (jafin)',
    namespace: 'https://github.com/jafin',
    icon: ICON,
    description: 'Enhances the Steam Inventory and Steam Market.',
    author: 'Jason Finch, Nuklon (original author)',
    license: 'MIT',
    match: [
        'https://steamcommunity.com/id/*/inventory*',
        'https://steamcommunity.com/profiles/*/inventory*',
        'https://steamcommunity.com/market*',
        'https://steamcommunity.com/tradeoffer*',
    ],
    require: [
        'https://cdnjs.cloudflare.com/ajax/libs/jquery/4.1.0/jquery.min.js',
        'https://cdnjs.cloudflare.com/ajax/libs/async/3.2.6/async.js',
        // localspace is not on cdnjs; jsDelivr serves the npm package as published.
        'https://cdn.jsdelivr.net/npm/localspace@3.0.1/dist/index.umd.js',
        'https://cdnjs.cloudflare.com/ajax/libs/luxon/3.7.2/luxon.min.js',
        'https://cdnjs.cloudflare.com/ajax/libs/list.js/2.3.1/list.js',
    ],
    grant: ['unsafeWindow'],
    homepage: 'https://github.com/jafin/Steam-Economy-Enhancer',
    homepageURL: 'https://github.com/jafin/Steam-Economy-Enhancer',
    supportURL: 'https://github.com/jafin/Steam-Economy-Enhancer/issues',
    // The latest release asset, not a path in the repository. `releases/latest` resolves to
    // the newest non-prerelease, which is what makes the -dev.N builds safe to publish: they
    // are pre-releases, so an update check never sees them and only tagged releases reach
    // anyone. The filename has to stay `code.user.js` for this URL to keep resolving.
    downloadURL:
        'https://github.com/jafin/Steam-Economy-Enhancer/releases/latest/download/code.user.js',
    updateURL:
        'https://github.com/jafin/Steam-Economy-Enhancer/releases/latest/download/code.user.js',
};

/** Bare import specifier -> the window global its @require script defines. */
export const externalGlobals = {
    jquery: 'jQuery',
    async: 'async',
    // The UMD build defines Localspace as the module namespace, marked __esModule, so the
    // bundle's interop takes `import localspace from 'localspace'` to be its .default: the
    // ready-made instance, as localforage's global was.
    localspace: 'Localspace',
    luxon: 'luxon',
    'list.js': 'List',
};
