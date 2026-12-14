# The pre-redesign market page is not supported

Steam rebuilt the market as a server-rendered React app. On 14 Dec 2026 every market page
checked (`/market/`, `/market/listings/<app>/<item>`, `/market/activelistings`,
`/market/search`) was the redesigned app, with none of the legacy globals (`g_rgWalletInfo`,
`g_oMyListings`, `g_rgAssets`) or listing row markup, and `/market/mylistings`, which the
legacy listings loader fetched, answered 404. The script therefore reads a listing only from
a **listing record** (see GLOSSARY.md), and the code that read listings from page markup is
deleted.

## Considered Options

An architecture review proposed a listing module with two adapters, one over page markup and
one over records, because eight readers each forked on which source a listing came from. Two
adapters would have been a real seam if both sources were live. They were not: the markup
adapter could no longer run against any page Steam serves, so it would have been a seam with
one working adapter, kept alive only by tests of markup that no longer exists.

Keeping the legacy path in case Steam was still rolling the redesign out region by region was
the other option. It was rejected because nothing could verify it, and a money-moving path
that cannot be exercised against the real page is a liability rather than a fallback. Users
still on the old page have upstream's script, which the `master` branch mirrors.

## Consequences

The deletion is a breaking change (8.0.0). On a market page without the redesign the
script logs that the layout is not supported and does nothing else.

Do not reintroduce a markup adapter for listings unless Steam serves the old market page
again and it can be checked against live markup.
