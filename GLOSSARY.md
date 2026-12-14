# Glossary

Terms this codebase uses with a specific meaning. Code, comments, reviews and ADRs use them
exactly.

**Market RPC**: Steam's query protocol behind the redesigned market pages. A request is
`GET <route>?q=<method>&qp=<JSON array of arguments>` with the header
`x-valve-request-type: queryAction`, and the answer arrives wrapped as `{data: ...}`. Routes
seen so far: `/market/actions` (wallet, my listings, buy orders) and `/market/orderbook`.
Steam changes it without notice, so knowledge of it belongs in one module.

**Listing record**: a sell listing as parsed from the market RPC's `QueryMyListings` answer
(`SellListing` in `src/market/myListings.ts`). The redesigned market page has no listing
markup, so the record is the only source of a listing's facts.

**Declined**: Steam answered, but said no. Distinct from a failed request (no usable answer)
and reported as `ERROR_DATA`. What counts as declined differs per method (`eResult !== 1`,
`success` false, an expected field missing) and stays with each caller; see ADR 0002.
