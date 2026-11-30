# TravelJournal

An **offline-first** React Native (Expo) travel journal for travelers and vacation photographers.
You can log trips, capture or pick **geo-tagged photos**, and **record GPS routes** with no
connectivity at all. Everything is written to on-device SQLite first. A background **sync queue
(outbox)** reconciles with a REST API over Axios once the network returns, with **no duplicates
and no data loss**.

> Built from the OJT PRD *"TravelJournal"* (React Native · Expo · React Navigation).
> Stack: Expo SDK 54 · React Navigation 7 · Zustand · expo-sqlite · AsyncStorage · react-native-maps ·
> expo-location · expo-image-picker · Axios · expo-notifications · expo-background-task · Jest.

---

## 1. Quick start

**Prerequisites:** Node **22.13+** (needed for the tests, which use Node's built-in SQLite). You
also need the **Expo Go** app on your phone, or an Android emulator / iOS simulator.

```bash
cd TravelJournal
npm install
npx expo install --fix   # aligns native module versions with your installed Expo SDK
npm start                # opens Expo dev server → scan the QR code with Expo Go
```

That's it. The app ships with a **built-in mock backend**, so it runs end-to-end with zero
setup and zero internet. On first launch, tap **Load demo trips** on Home to get two trips with
routes on the map.

| Command | What it does |
|---|---|
| `npm start` | Expo dev server (Expo Go / dev build) |
| `npm run android` / `npm run ios` | Start and open on emulator / simulator |
| `npm run start:offline` | Dev server without contacting Expo's servers |
| `npm test` | Jest unit + integration tests |
| `npm run test:coverage` | Tests with coverage report (thresholds enforced) |
| `npm run typecheck` | TypeScript strict type check |
| `npm run mock-server` | Real HTTP REST backend on port 4000 (see §4) |
| `npm run doctor` | `expo-doctor` dependency/config health check |
| `npm run build:android:preview` | EAS build: installable Android APK |
| `npm run build:production` | EAS build: store builds for iOS + Android |

---

## 2. Feature map (PRD → implementation)

| PRD requirement | Where it lives |
|---|---|
| **Tab + stack navigation** (Home, Trip Logs, Photo Map, Settings) | `src/navigation/RootNavigator.tsx`: bottom tabs inside a native stack (Trip detail, Trip form modal, Photo detail) |
| **Offline geo-photo mapping** | `src/services/photos.ts` (camera/library, EXIF GPS → else device GPS, file copied to permanent storage) · `src/components/JournalMap.tsx` (photo-thumbnail pins) |
| **Trip logging & route plotting** | `src/domain/journalService.ts` (create/edit/delete trips, photos, points) · `src/services/routeRecorder.ts` (live GPS recording) · "Pin here" and long-press-to-add on the map |
| **Current / captured GPS coordinates** | Photo detail (coords + altitude, re-tag with current fix) · Photo Map "My location" readout |
| **Local persistence (SQLite + AsyncStorage)** | `src/db/*` (schema, migrations, repositories) for relational data · AsyncStorage for settings, sync cursor, client id |
| **REST API integration & sync** | `src/sync/SyncEngine.ts` · `src/api/httpRemoteApi.ts` (Axios) · `src/api/mockRemoteApi.ts` (local fallback) |
| Stretch: **Dark mode** | `src/theme/*`: System / Light / Dark in Settings, including the map style |
| Stretch: **Notifications** | `src/services/notifications.ts`: sync-result alerts, daily journal reminder, Expo push-token hook |
| Stretch: **EAS build pipeline** | `eas.json`, `app.config.js`, `.github/workflows/eas-build.yml` |
| Stretch: **Jest >80% coverage** | `__tests__/*`: 55 tests, coverage thresholds in `jest.config.js` |

---

## 3. Running modes

### Expo Go (fastest)
Everything core works: SQLite, maps, camera, GPS, sync with the mock or a REST backend, dark mode,
local notifications. Two features are limited by Expo Go itself: **OS background sync** (it falls
back to foreground, reconnect and periodic sync) and **remote push tokens**.

### Development build (full native features)
```bash
npm i -g eas-cli && eas login
npm run eas:init                         # creates the EAS project and writes its projectId
export GOOGLE_MAPS_API_KEY=your-android-maps-key   # Android maps in non-Expo-Go builds
npm run build:android:dev                # or: npx expo run:android  (local build)
```

### Configuration
Copy `.env.example` to `.env`:

| Variable | Used by | Meaning |
|---|---|---|
| `EXPO_PUBLIC_API_MODE` | app | `mock` (default, built-in backend) or `rest` |
| `EXPO_PUBLIC_API_BASE_URL` | app | REST base URL when mode is `rest` |
| `GOOGLE_MAPS_API_KEY` | `app.config.js` | Android Google Maps key (builds only, never bundled into JS) |
| `EAS_PROJECT_ID` | `app.config.js` | EAS project id (set by `eas init`) |

The backend can also be switched at runtime in **Settings › Backend**. Switching re-uploads local
data to the new server.

---

## 4. Backends: mock, local REST server, your own API

1. **Built-in mock (default).** `MockRemoteApi` runs the full sync protocol in-process and persists
   its "cloud" in AsyncStorage. No server is needed. Settings has **Simulate offline** and
   **Flaky mock server** (30% of requests fail) for demos.
2. **Bundled REST server.** It has zero dependencies and speaks real HTTP, so the Axios client is
   exercised end-to-end:
   ```bash
   npm run mock-server                  # prints your LAN URL, e.g. http://192.168.1.20:4000
   FAIL_RATE=0.3 npm run mock-server    # inject 503s to watch retry/backoff
   ```
   In the app, go to **Settings › Backend**, enter the URL, then tap **Use this REST server**.
   (Android emulator: `http://10.0.2.2:4000`; iOS simulator: `http://localhost:4000`.)
   `GET /debug/summary` shows what the server holds. Data is saved in `mock-server/data/`.
3. **Your own API.** Implement the contract below and point `EXPO_PUBLIC_API_BASE_URL` at it.

```
POST /sync/push            { clientId, ops: [{ opId, entity, entityId, type, data }] }
                           → { results: [{ opId, status: applied|duplicate|conflict|error, record?, error? }] }
GET  /sync/pull?since=N&limit=M
                           → { changes: [{ entity, record }], cursor, hasMore }
PUT  /photos/:id/file      raw image bytes → { url }
GET  /health               → { ok: true }
```
`entity` ∈ `trips | photos | route_points`. Records are camelCase, carry `id` (client UUID),
`updatedAt` (epoch ms) and `deleted` (tombstone), and the server adds a monotonic `version`.

---

## 5. Architecture

```
index.ts                 entry: crypto polyfill, background-task registration, App
App.tsx                  providers, DB bootstrap (no network needed to start)
app.config.js / app.json Expo config (permissions, plugins, env-injected keys)
eas.json                 EAS build profiles (development / preview / production)
mock-server/server.ts    zero-dependency HTTP implementation of the sync contract
src/
  app/container.ts       composition root: DB, JournalService, SyncEngine, scheduler, API choice
  types/models.ts        Trip, Photo, RoutePoint, outbox types
  db/                    SqlDb interface, expo-sqlite adapter, migrations, mappers, repositories
    repositories/
      outboxRepo.ts      the sync queue: enqueue (coalescing), batch, ack, fail, retry
      entityRepo.ts      generic row ↔ wire, applyRemoteRecord, markSynced
      journalRepo.ts     read models for screens (lists, stats)
  domain/journalService.ts  ALL local writes: row + outbox entry in one transaction
  sync/
    SyncEngine.ts        HOW to sync: push outbox → pull changes, conflicts, retries
    SyncScheduler.ts     WHEN to sync: reconnect, foreground, debounce, periodic
    backoff.ts           exponential backoff with jitter
  api/                   RemoteApi contract, Axios client, mock backend, error classification
  services/              location, camera/photos, route recorder, notifications, background task
  store/                 Zustand: settings (persisted), sync status, data-change counter, recording
  hooks/                 useData (SQLite queries that refresh on change), useSyncLifecycle
  theme/                 light/dark palettes, ThemeProvider (+ navigation theme)
  components/, screens/  UI
__tests__/               Jest: utils, outbox/journal, sync engine, protocol, real-HTTP server
```

**Data flow:** Screen → `JournalService` (SQLite transaction: row + outbox) → data counter bumps →
hooks re-query SQLite → UI updates instantly. In the background, `SyncScheduler` →
`SyncEngine` → `RemoteApi` (Axios or mock). SQLite is the single source of truth. The UI never
waits on the network.

---

## 6. How offline sync works (and why it can't lose or duplicate data)

1. **Transactional outbox.** Every local write updates the row *and* inserts or updates its
   outbox entry in the **same SQLite transaction**. A crash can't leave a change without its sync
   entry.
2. **Coalescing.** The outbox holds at most one op per record (unique index). Ten offline edits to
   a trip become one push, and the op keeps its queue position so a trip is still pushed before
   its photos. Each coalesced edit gets a **new `opId`**.
3. **Client UUIDs + idempotency keys.** Records get their id on the device, so an upsert is
   naturally idempotent. The server also remembers processed `opId`s. If a push is applied but
   the response is lost, the retry returns `duplicate`, not a second copy.
4. **Compare-and-delete ack.** An op leaves the queue only if its `opId` is unchanged. If you
   edit a record *while its push is in flight*, the newer edit stays queued and goes out next.
5. **Freshest payload.** The payload is rebuilt from the current row at push time, and photo files
   are uploaded (natively streamed) before their metadata.
6. **Conflicts: last-write-wins** on `updatedAt` (timestamps are strictly monotonic per device).
   A stale push gets `conflict` plus the server record, and the device adopts it. Pull never
   overwrites a record that still has a queued local change.
7. **Deletes are tombstones**, so they propagate to every device.
8. **Pull with a cursor** (server `version`). The cursor is saved only *after* a page is
   committed, so a crash means re-pulling, never skipping.
9. **Failure handling.** If the device is offline, the run stops and ops are untouched (no retry
   budget burned). On 5xx/429 errors, ops back off exponentially with jitter. After 8 failures an
   op is marked *dead* but **kept**; it is visible in Settings with **Retry failed**, and editing
   the record revives it.
10. **Triggers.** Sync runs on network reconnect (NetInfo), app foreground, 2 s after local edits
    (debounced), every 60 s, an OS background task (~15 min), and the manual **Sync** button.
    Only one sync runs at a time; concurrent triggers join it.

Each of these guarantees has a test in `__tests__/syncEngine.test.ts`.

---

## 7. Testing

```bash
npm test               # 55 tests
npm run test:coverage  # enforces ≥80% lines/statements/functions, ≥70% branches
```
- The DB-backed tests run the **real migrations and SQL** on Node's built-in SQLite (`node:sqlite`),
  which is why Node 22.13+ is required.
- `syncEngine.test.ts` simulates multiple devices sharing one server, offline periods, lost
  responses, flaky servers, conflicts and edits made mid-push.
- `mockServer.test.ts` runs the Axios client against the HTTP server over real sockets.

CI (`.github/workflows/ci.yml`) runs the type check and tests with coverage on every push and PR.
`eas-build.yml` triggers EAS builds manually from the Actions tab. It needs the secrets
`EXPO_TOKEN`, `GOOGLE_MAPS_API_KEY` and `EAS_PROJECT_ID`.

---

## 8. Demo script (for the evaluation video)

1. Home → **Load demo trips**. Show the stats and the Photo Map with two colored routes.
2. Settings → **Simulate offline** ON. The offline banner appears.
3. Create a trip → **Add photo** (camera) → see the pin at your location. **Record route** and walk
   a little, or use **Pin here**. Edit the title twice. The trip shows **Pending** and Settings
   shows the pending count.
4. Settings → **Dark mode**. The map switches style too.
5. Simulate offline OFF. Sync runs on its own within a second: pending → 0, badges show **Synced**.
6. Optional: turn on **Flaky mock server** to show retries/backoff, or run `npm run mock-server`
   on a laptop and switch the backend to REST to show real HTTP traffic in the server log.

---

## 9. Performance notes (60 fps target)

- Routes are simplified with **Douglas–Peucker** before rendering, so a track of thousands of
  points draws a few hundred vertices.
- Custom photo markers turn off `tracksViewChanges` once their thumbnail loads. Markers that keep
  tracking cause most of the map jank on Android.
- GPS fixes are buffered and written in batches (one transaction per 5 fixes / 15 s). Fixes with
  accuracy worse than 50 m are dropped.
- Lists use `FlatList` windowing. Queries re-run only when data actually changes.

## 10. Known limitations

- **Base map tiles** come from Apple/Google Maps and are cached by the OS, not guaranteed offline.
  Pins, routes and coordinates always render offline. Full offline basemaps would need a tile pack
  (e.g. `UrlTile` with `tileCachePath`, or MapLibre).
- Route recording runs while the app is in the **foreground**. Background location tracking needs
  a dev build plus `expo-location` background permissions.
- Conflict resolution is record-level last-write-wins, which relies on reasonably correct device
  clocks. Field-level merges would need server support.
- The bundled REST server has no auth. `HttpRemoteApi` accepts a `getAuthToken` hook for adding a
  Bearer token.
