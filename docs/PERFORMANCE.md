# Performance (Phase 3: FAST)

## Compression: Brotli with gzip fallback

`fileora/__init__.py` compresses text responses (HTML, CSS, JS, JSON, SVG,
plain text, XML) at 700 bytes or more:

1. If the optional `brotli` package is installed (it is in `requirements.txt`,
   free, small) and the client accepts `br` with quality > 0, Brotli quality 4
   is tried first.
2. gzip level 6 is used when the client only accepts gzip, Brotli is disabled
   (`FILEORA_COMPRESSION_BROTLI=0`), Brotli is not installed, or Brotli does
   not produce a smaller payload.
3. Every compressible response carries `Vary: Accept-Encoding` (even
   uncompressed negotiation responses) so CDNs/proxies never mix encodings.
   Encodings explicitly refused with `q=0` are respected.

Tests: `tests/test_fast_scalable.py::CompressionTests` (Brotli preferred,
gzip fallback, q=0 handling, Vary header, round-trip equality).

## Search debounce and stale-response cancellation

- **Tool search is client-side only.** The tool catalogue is a static module
  shipped with the page; `ToolDirectory` and the full-screen `AllToolsDropdown`
  filter an in-memory array and make no network request while typing. Both now
  debounce the query (`useDebouncedValue`, 140 ms / 120 ms in
  `web/lib/hooks/useDebouncedValue.ts`) so filtering/rendering runs once typing
  pauses instead of on every keystroke. There is no network response to cancel.
  `ToolDirectory` also exposes `aria-busy` while a query is settling.
- **Admin tables make network requests.** The admin pager (`admin.js`)
  debounces search input (250 ms), aborts the previous request with
  `AbortController`, and ignores responses whose request sequence number is no
  longer current. Changing search/filter resets the cursor to the first page.

## Pagination: cursor-first, never unbounded

`/api/me/jobs` and `/api/admin/{users,jobs,events}` support keyset cursor
pagination:

- Request with `cursor=<nextCursor>` from the previous page; `per_page` stays
  clamped to 1..100 (default 10/20 as before).
- Queries fetch `per_page + 1` rows ordered by `(created_at DESC, id DESC)`
  (users/jobs) or `id DESC` (events) and return `hasMore` plus a signed,
  base64url `nextCursor` built from the last row. Cursors are HMAC-signed with
  `SECRET_KEY`; malformed, oversized or tampered cursors return `400`.
- Ties on `created_at` are broken by `id` so pages never duplicate or skip
  rows, including while new rows are inserted.
- Legacy `page`/`perPage`/`total` fields remain in responses and continue to
  work for existing clients. `total` is computed without the cursor predicate.
- The admin UI uses cursor navigation (with a local stack for "Previous") and
  Disables "Next" when `nextCursor` is absent.
- Other listings remain bounded or internal: `/api/admin/dlq` (LIMIT 50), the
  admin reliability route list (top 15), `/api/jobs?limit=20` (clamped),
  settings tables (small fixed keys), and purge/cleanup internal scans.

Tests: `tests/test_fast_scalable.py::CursorPaginationTests` (full walks with no
duplicates, tie-breaker stability, filter + cursor, legacy parameters, invalid
and tampered cursors for every endpoint).

## N+1 audit

Every list endpoint was inspected and exercised with different page sizes:

| Endpoint | Queries (tracked query_one/query_all) | Scales with rows? |
| --- | --- | --- |
| `GET /api/me/jobs` | count + single page query = 2 | No (constant) |
| `GET /api/admin/users` | count + single grouped LEFT JOIN query = 2 | No |
| `GET /api/admin/jobs` | count + single JOIN query = 2 | No |
| `GET /api/admin/events` | count + single LEFT JOIN query = 2 | No |

No per-row database lookups were found in these handlers; the page now
includes the `per_page + 1` over-fetch for `hasMore`, still one list query.
`tests/test_fast_scalable.py::CursorPaginationTests::test_query_count_does_not_grow_with_page_size`
asserts equal query counts for small vs large pages (25+ rows) and caps the
tracked calls. Job serialisation (`job_to_dict`) reads only the row and an
in-memory tool map.

## Images: lazy below the fold, eager only when needed

- All tool artwork/UI art is self-hosted **SVG**
  (`web/public/images/tools/*.svg`, logo SVG): resolution-independent and
  small, so raster AVIF/WebP conversion would add build complexity with no
  payload win. The only raster assets in the repository are user sample input
  files (`web/public/static/samples/sample.{jpg,png,webp}`), which are test
  inputs rather than UI images.
- Below-the-fold tool cards, related-tool icons and SEO icons already carry
  `loading="lazy"` plus explicit `width`/`height`; `decoding="async"` was added
  to non-critical and preview images (quick cards, tool directory/overlay rows,
  related tools, studio extras, logos, result previews) to keep decoding off
  the main thread. The hero 3D region is a dynamically imported CSS/WebGL scene;
  it has no raster hero image to eagerly preload, and the tool catalogue above
  the fold is not lazy-loaded.
- Explicit dimensions prevent layout shift (CLS). The history list now reserves
  the same row geometry for its loading skeleton.

## Caching: no Redis layer added

The app has no shared hot server-side dataset where a Redis cache clearly pays
for itself: tool metadata and artwork are static/CDN-cached; per-user job and
order reads are indexed SQL with small bounded pages. Redis would add a network
dependency, another secret, and either a paid add-on or another free-tier
service to operate, with no measured hit-rate win. This is deliberately skipped
until profiling shows repeated expensive queries. See
[docs/SCALING.md](SCALING.md) for the scaling trade-offs.

## Verification

- `python -m pytest tests/test_fast_scalable.py -q` (compression, cursor
  pagination, N+1 query count, circuit breaker, idempotency, DLQ).
- `npm run typecheck` in `web/` (debounce hook, HistoryDashboard optimistic
  rollback/skeleton, image attributes).
- `npm run build` + Android `npm run build:android` / Gradle `assembleDebug`.
