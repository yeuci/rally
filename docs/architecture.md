# Rally — Architecture

## Context

`idea.md` describes Rally: one mobile app (iOS + Android) that hosts many small 2D/3D games with a shared social layer (friends, presence, chat, parties, servers/lobbies, progression). The open question at the start was the 3D engine (React Three Fiber vs PlayCanvas); the real decision underneath it is *how games run inside the app*, because that determines whether new games can ship without an app-store update (the "dynamic game loading" MVP requirement).

Decisions:

| Area | Decision |
|---|---|
| App shell | React Native + Expo (TypeScript, New Architecture) |
| Game runtime | Each game is a self-contained HTML5/WebGL bundle running full-screen in a WebView (WKWebView / Android Chromium WebView), talking to the shell via a Rally SDK bridge |
| 3D engine | PlayCanvas (engine-only via npm + Vite + TS). 2D MVP games also use PlayCanvas; Phaser allowed later because the SDK is engine-agnostic |
| Backend | Supabase (auth, Postgres, storage, Realtime, Edge Functions) + Colyseus (game rooms, matchmaking, state sync, reconnection) |
| Hosting | Managed: Supabase Cloud, Colyseus on a small VPS (Colyseus Cloud later, ADR 0006), Expo EAS, Supabase Storage CDN for bundles |
| Team / pace | Solo full-time developer. Fewest moving parts; make each new game cheap |
| Rooms | 2–8 players, server-authoritative, ~20 Hz, one region to start |
| Audience | 13+. Age gate, block/mute/report, profanity filter. No COPPA / Kids Category |

**Why not R3F?** Both R3F and PlayCanvas are web engines, so the engine choice does not affect the shell. R3F-on-native (expo-gl) was rejected because it has a lower perf ceiling, painful GLTF/texture loading, light maintenance, and hot-loading game code into Hermes is a policy gray area (App Store 2.5.2). PlayCanvas was preferred over Three.js/R3F in the WebView because it is a complete mobile-first *game engine* (ECS, physics, animation, particles, asset pipeline, KTX2, WebGL2 + WebGPU) with a small runtime, whereas R3F is a renderer you must build a game framework around. If an R3F-style declarative API is wanted later, `@playcanvas/react` exists.

**Verified platform facts (2026-10):**
- App Store guideline 4.7 permits HTML5/JS mini apps and mini games not embedded in the binary. Obligations on the host app: responsible for their compliance (4.7), filtering/reporting/blocking + IAP for digital goods (4.7.1), may not expose native platform APIs to them without Apple's permission (4.7.2), no sharing of user data with an individual mini game without explicit consent each time (4.7.3), must provide an index of the software with Universal Links to each item (4.7.4), must let users identify content exceeding the app's age rating (4.7.5). Reported rejections exist for apps whose "primary purpose" appears to be HTML5 games. Verify exact wording on developer.apple.com at submission time.
- Google Play's executable-code policy explicitly exempts JavaScript running in a WebView.
- Colyseus: 0.18 is current (scaffolded: `colyseus@0.18.10`, `@colyseus/sdk@0.18.8`, `@colyseus/schema@5`). Server shape is `defineServer({ rooms: { name: defineRoom(Class) }, routes, express })`; rooms declare message handlers in a `messages = {}` map; schema state uses the `schema()` / `t.*` builders (decorators still work but need `experimentalDecorators`, which conflicts with modern toolchains). Client package is `@colyseus/sdk`; 0.18 adds client-side prediction/lag compensation and is the last pre-1.0 release. `matchMaker.reserveSeatFor(room, clientOptions, authData)` makes `authData` available to the room as `client.auth`. The built-in HTTP route is `POST /matchmake/<method>/<room>` and returns `{ name, sessionId, roomId, processId }` (verified locally in M0). Colyseus Cloud: from $15/mo, no free tier, no autoscaling, many regions, deploy via `npx @colyseus/cloud deploy`, requires `@colyseus/tools`.
- PlayCanvas engine 2.23.x (scaffolded); standalone npm + Vite + TypeScript is the documented path (`npm create playcanvas@latest --format engine`); WebGPU supported. A minified engine chunk is ~2 MB / ~515 kB gzip.
- Expo SDK 55+ is New-Architecture-only. Scaffolded on SDK 58 (`react-native@0.88`, `react@19.3`, TypeScript 6). `react-native-webview@14.0.1`; its root typings declare `WebView<P = undefined>` so props collapse to `never` under strict TS — the shell wraps it (`apps/mobile/src/game-host/webview.ts`).
- react-native-webview: `file://` loading needs `allowingReadAccessToURL` (iOS) and has an `allowFileAccess` race on Android; a local static HTTP server avoids both. `@dr.pogodin/react-native-static-server` supports the New Architecture; its `extractBundledAssets()` is Android-only.
- Supabase Realtime: `postgres_changes` `in.()` filters cap at 100 values; Broadcast-from-database (`realtime.send()` in triggers) with private channels + `realtime.messages` RLS is the scalable fan-out path.

---

## 1. System overview

```
┌──────────────────────────── Phone ────────────────────────────┐
│  Expo app (shell)                                             │
│   • Dashboard, catalog, profiles, friends, chat, parties      │
│   • Supabase client (auth session, Postgres, Realtime inbox)  │
│   • Matchmaking: fetch → Colyseus HTTP (Supabase JWT)         │
│   • GameHost screen = react-native-webview + bridge           │
│        ▲ postMessage / injectJavaScript (Rally SDK protocol)  │
│   ┌────┴──────────────────────────────────────────────┐       │
│   │ Game bundle (HTML/JS/WebGL, PlayCanvas)           │       │
│   │  • @rally/sdk (bridge client)                     │       │
│   │  • @colyseus/sdk  ── wss ──────────────────────┐  │       │
│   └───────────────────────────────────────────────┼──┘       │
└──────────────────────────────────────────────────┼───────────┘
                                                   │
   Supabase Cloud                        Colyseus on a VPS (1 process)   
   • Auth (email + Apple + Google)       • One Room class per game
   • Postgres + RLS (source of truth)    • Built-in /matchmake/* routes +
   • Realtime: user:<id>, party:<channel_key>       custom /party/* routes
   • Storage + CDN: game bundles         • Verifies Supabase JWT via JWKS
   • Edge Function: send-push            • Mirrors rooms + writes results to
   • pg_cron: presence expiry              Postgres with service-role key

   apps/web (static): AASA/assetlinks + per-game Universal Link index (4.7.4)
```

**Trust boundaries**
- Game bundles are untrusted code: they never see the Supabase session or any key. They get only what the bridge hands them (identity summary, a single-use seat reservation, per-game save data).
- Colyseus server and Edge Functions are trusted; only they (and CI) hold the Supabase service-role key. All multiplayer outcomes (stats, leaderboards, achievements) are written server-side.
- The Expo app holds the user's Supabase session (anon key + user JWT); RLS bounds everything it can do.
- CI (GitHub Actions) holds the only CDN-write, Colyseus-deploy and EAS credentials.

**Monorepo** (pnpm workspaces + Turborepo, TS everywhere):

```
rally/
  apps/
    mobile/              Expo app (expo-router). UI: React Native Reusables on Uniwind (ADR 0005), components in
                         src/components/ui/. Host side of the bridge lives in src/game-host/
    game-server/         Colyseus deployment: src/registry.ts imports every games/*/server + /party routes
    web/                 Static site: apple-app-site-association, assetlinks.json, /game/<id> index pages
  packages/
    protocol/            @rally/protocol — zod schemas + TS types shared everywhere: bridge envelope +
                         methods, game manifest, room options/metadata, token claims
    sdk/                 @rally/sdk — runs inside the game WebView; typed bridge client (ESM + IIFE builds)
    game-kit/            @rally/game-kit — client: PlayCanvas boot (canvas, DPR cap, resize, safe-area),
                         touch controls, Colyseus adapter (input buffer, snapshot interpolation), audio
                         unlock, pause/resume. server: RallyRoom base class, tick loop helpers
    db/                  Supabase migrations, seed (incl. banned-word list), generated DB types
  games/
    <slug>/
      game.json          manifest (see §3)
      client/            Vite + TS + playcanvas → dist/ (hashed assets)
      server/            exports { name, version, room } — Colyseus Room subclass
      shared/            @colyseus/schema state + deterministic sim shared by client and server
  supabase/              config.toml, functions/send-push
  tooling/
    publish-game/        build client → upload to Storage → insert game_versions → flip pointer
    dev-harness/         browser page that fakes the host bridge so games run in a desktop browser
  docs/
    architecture.md      this document, maintained
    decisions/           ADRs: 0001 app shell, 0002 game runtime, 0003 engine, 0004 backend/hosting, 0005 shell UI kit
```

---

## 2. Shell ↔ game bridge ("Rally SDK")

**Transport.** Game → host: `window.ReactNativeWebView.postMessage(json)`. Host → game: `injectJavaScript("window.__rally.recv(json);true;")`. `injectedJavaScriptBeforeContentLoaded` (main frame only) installs `window.__rally = { nonce, version, recv }` before any game script runs; iframes never get the nonce.

**Envelope** (zod-validated on both sides, in `@rally/protocol`):

```ts
{ v: 1, nonce: string, id: string, kind: 'req' | 'res' | 'evt', method: string, params?: unknown, error?: { code: string; message: string } }
```
Requests resolve a promise with a 10 s timeout; `evt` is fire-and-forget.

**SDK surface (`@rally/sdk`):**
- `rally.ready()` — handshake. Host replies with the launch context: `{ game: { id, version }, user: { id, username, avatarUrl }, intent: 'solo' | 'quick' | 'joinById' | 'private' | 'party', party?: { id, leaderId, memberIds }, resume?: { reconnectionToken }, device: { safeArea, orientation, pixelRatio, locale } }` and hides the loading overlay. Host enforces a load timeout.
- `rally.session.join()` → `{ endpoint, seatReservation }`. Handed over only after `ready()` so boot time cannot burn the reservation's TTL. `rally.session.reportReconnection({ roomId, token, ttlSec })` — host persists it for rejoin.
- `rally.save.get(slot)` / `rally.save.put(slot, data, { ifVersion })` — per-game JSON ≤ 64 KB, optimistic concurrency; host writes via RPC as the user.
- `rally.save.friends(slot, { limit })` — what accepted friends last saved in this slot of this game (`{ userId, username, data, updatedAt }[]`, newest first), for games in which friends meet each other's creations without being online together. Only slots named `friends-…` are shared, under 8 KB each; every other slot stays private. The data comes from another player's device: a game checks it like any input and never shows free text from it.
- `rally.leaderboard.top(boardId, { scope: 'global' | 'friends' })`, `rally.leaderboard.submit(boardId, score)` and `rally.achievement.unlock(key)` — **single-player games only**; multiplayer results are written by the room.
- `rally.invite.open()` — host presents the native invite sheet for the current room. `rally.party.get()`.
- `rally.exit(reason?)`, `rally.ui.loading(progress, label?)`: boot progress 0…1 for the host's loading screen (the game's art blurred behind a bar), with a few plain words for what is loading now ("Downloading characters", "Joining the match"). The hold contract: a game that sends labels keeps that screen up after `ready()` (it is live: playtime, exit requests) until it sends `progress: 1` (playable: models loaded and the match joined, or its own menu / error UI showing), so the whole boot is one screen; if 1 never comes the host shows the game 25 s after `ready()` anyway. A game that never sends a label is revealed at `ready()` (which "hides the loading overlay" above). game-kit `createBootProgress` drives the host's screen and the game's own veil from weighted stages.
- Behind a kill-switch flag (4.7.2 exposure risk): `rally.haptics(kind)`, `rally.orientation.lock(mode)`.
- Host → game events: `pause`, `resume`, `exitRequested` (back button / close), `partyUpdated`, `lowMemory`.

**Security**
- `originWhitelist=[cdnOrigin]`; `onShouldStartLoadWithRequest` rejects anything outside the bundle's base path; `setSupportMultipleWindows={false}`; `allowFileAccess={false}`; `window.open` blocked.
- Host accepts a message only if it carries the per-launch nonce and `nativeEvent.url` starts with the bundle URL.
- Build step injects a CSP `<meta>` into `index.html` (`default-src 'self' <cdn>; connect-src <colyseus origins>`, no `ws:`/`wss:` wildcard once at least one Colyseus URL is configured; the shell hands the endpoint over at runtime, so the publisher lists every environment's endpoint) and SRI on every `<script src>`, stylesheet and modulepreload in it. Dynamic `import()` chunks and runtime-fetched assets are not SRI-checked until M6's per-file sha256 (`tooling/publish-game/README.md`).
- Identity for the game server travels inside the **seat reservation** created by the matchmaker: the room reads it as `client.auth` in `onJoin`, so the game cannot spoof it. Treat the reservation object as opaque (its shape changed in 0.17) and pass it straight to `consumeSeatReservation`.
- Per-method rate limits on `save.put` / `leaderboard.submit`; JSON-only save data.
- 4.7.3: first launch of each game shows a native consent sheet ("Share your Rally username and avatar with <game>?"); the decision is stored in `game_consents`.

**Colyseus socket: direct from the WebView, not relayed.** Relaying 20 Hz state through `postMessage`/`injectJavaScript` adds two serializations and thread hops per packet, duplicates schema decoding in the host, and breaks the Colyseus SDK's auto-reconnect. The host does the *matchmaking* (so it knows the room id for presence/join-friend) and hands the game a reservation; the game only calls `client.consumeSeatReservation()`.

**WebView configuration (GameHost screen):** full-screen modal route, `expo-screen-orientation` lock per manifest, `expo-keep-awake`, `mediaPlaybackRequiresUserAction={false}`, `allowsInlineMediaPlayback`, `scrollEnabled={false}`, `bounces={false}`, `overScrollMode="never"`, `allowsBackForwardNavigationGestures={false}`, `androidLayerType="hardware"`; handle `onContentProcessDidTerminate` (iOS content-process kill → "game crashed, reload") and `onRenderProcessGone` (Android). Game side: `viewport-fit=cover`, `touch-action: none`, no text selection, `maxPixelRatio` capped at 2.

---

## 3. Game packaging and delivery

**Manifest (`games/<slug>/game.json`, zod schema in `@rally/protocol`):**
```json
{ "id": "arena", "version": "1.2.0", "engine": "playcanvas", "entry": "index.html",
  "orientation": "landscape", "players": { "min": 2, "max": 8 },
  "modes": ["quick", "browser", "private", "party"],
  "server": { "room": "arena", "minVersion": 3 }, "sdk": "^1", "ageRating": "9+",
  "leaderboards": [{ "id": "kills", "sort": "desc" }], "achievements": [],
  "capabilities": ["haptics"], "minAppVersion": "1.0.0", "sizeBytes": 18400000,
  "files": [{ "path": "assets/level.glb", "sha256": "…", "size": 0 }] }
```

**Build & publish (`tooling/publish-game`):** `vite build` → `dist/` with content-hashed assets → upload to Supabase Storage public bucket `games/<slug>/<version>/…` (served through Supabase's CDN); every version-prefixed path except the entry document (`max-age=60`) gets `Cache-Control: public, max-age=31536000, immutable` → insert `game_versions` (manifest jsonb, sha256) → flip `games.current_version_id`. Rollback = flip the pointer. `min_app_version` gates incompatible bundles.

**Loading in the WebView**
- **MVP (M0–M5): remote HTTPS** from the CDN. The shell downloads the entry document itself, verifies it against `game_versions.sha256` and loads it as `source={{ html, baseUrl: <bundle directory> }}`, because Supabase Storage serves `text/html` objects as `text/plain` on purpose (anti-phishing on the shared `*.supabase.co` origin); scripts, styles and assets load straight from the CDN with their real content types, and the page keeps the CDN origin, so `'self'`, SRI and the bridge's URL gate are unchanged. Real per-game origin, secure context, WebSockets/CORS/SRI behave, HTTP cache gives best-effort warm loads. Do not add Service Workers on iOS before measuring (they require `WKAppBoundDomains`).
- **Pre-submission (M6): on-device bundle cache + bundled copies.** Download the version's files with `expo-file-system`, verify sha256 per `manifest.files`, serve from `http://127.0.0.1:<port>/<slug>/<version>/` with `@dr.pogodin/react-native-static-server` (needs an EAS dev build, which we already use). Ship the MVP games inside the binary too: iOS serves them from the app bundle directory, Android extracts them with `extractBundledAssets()` on first launch. This gives offline solo play and means the reviewed binary contains the games; remote delivery only updates them. Pitfalls: all games share one `localhost` origin, so games must persist only through the SDK and the host clears WebView storage on exit (or use a per-game port); Android needs a cleartext exception for `localhost`; iOS suspends the server in background (restart on foreground).
- **Never `file://`:** `fetch()` and ES modules break on a null origin, and the Android workaround (`allowUniversalAccessFromFileURLs`) lets a game read the app sandbox.

**Budget:** bundles ≤ ~25 MB; textures as KTX2/Basis, models as glb (Draco), audio as ogg/m4a. iOS kills the WebView content process under memory pressure with no warning; handle it.

**Catalog:** `games` + `game_versions` in Postgres read with React Query; live counts are aggregated from `game_rooms` (§4).

**Artwork:** game.json `icon` (square, dashboard tiles), `cover` (wide key art: category cards, the hero on wide windows, game page hero without screenshots, tile fallback), `feature` (tall key art for the phone hero, recommended 1200×1500) and `screenshots` (game page gallery, 0–16) are absolute URLs or files in the game folder (`art/icon.png`; png/jpg/webp, ≤ 2 MB). The publisher uploads local files content-addressed to `games/<slug>/art/<name>-<sha256[0:12]>.<ext>` (immutable cache) and rewrites them to CDN URLs, so `games.icon_url` / `cover_url` / `feature_url` / `screenshots` and `game_versions.manifest` only hold URLs. The app picks tile = icon → cover → first screenshot, the phone hero = feature → cover → first screenshot, banner/hero = cover → first screenshot, else generated art.

---

## 4. Supabase data model (RLS on every table)

| Table | Key columns | Notes |
|---|---|---|
| `profiles` | `id` (= auth.users.id), `username` citext unique, `display_name`, `avatar_url`, `bio`, `birth_date`, `privacy` jsonb | Age gate trigger rejects < 13; username passed through the word filter |
| `friendships` | `(user_id, friend_id)` PK (user_id = requester), `status` pending/accepted, `created_at`, `accepted_at` | One row per pair (unique index on the unordered pair); RLS: rows the user is on; writes via RPCs only |
| `blocks` | `(blocker_id, blocked_id)`, `created_at` | RLS: blocker only; `private.is_blocked(a,b)` hides both directions |
| `blocks` | `blocker_id`, `blocked_id` | `is_blocked(a,b)` helper hides both directions in profiles, messages, invites, presence |
| `presence` | `user_id` PK, `status` (online/away/in_game/offline), `game_id`, `room_id`, `joinable`, `party_id`, `last_seen_at` | `heartbeat` RPC every 45 s and on change; trigger fans the row to accepted friends' inbox channels; pg_cron marks > 90 s stale rows offline |
| `parties` | `id`, `leader_id`, `conversation_id`, `active_launch_id` | 2–8 members, one party per user (unique index on `party_members.user_id`); the last member leaving deletes it ([social-phase.md](social-phase.md)) |
| `party_members` | `party_id`, `user_id`, `joined_at` | Membership = row; the only client-readable row of the set (own row, for the `party:<channel_key>` channel policy) |
| `party_launches` | `id`, `party_id`, `leader_id`, `game_id`, `room_id`, `code`, `expires_at` | Written by Colyseus `/party/launch` through `server_party_launch_commit`; the seats themselves are held in the game server's memory and fetched with `/party/seat` |
| `conversations` / `conversation_members` / `dm_pairs` / `messages` | `kind` (dm/party), `party_id`; `last_read_at`, `muted`; `body`, `sender_id`, `deleted_at` | `send_message` refuses filtered bodies (`FILTERED`) and muted senders; dm messages fan out to the other member's `user:<uid>`, party chat to `party:<channel_key>` |
| `invites` | `id`, `kind` (party/room), `from_id`, `to_id`, `party_id`, `game_id`, `room_id`, `code`, `status`, `expires_at` | 10 minutes; one pending per (kind, from, to); delivered on `user:<to>` |
| `games` | `id` (slug), `title`, `description`, `genres[]`, `icon_url`, `cover_url`, `feature_url`, `screenshots`, `engine`, `orientation`, `min/max_players`, `modes[]`, `age_rating`, `status`, `featured_rank`, `current_version_id`, `min_app_version` | Public read |
| `game_versions` | `id`, `game_id`, `version`, `entry_url`, `manifest` jsonb, `sha256`, `published_at` | Public read |
| `game_rooms` | `room_id` PK, `game_id`, `mode` (public/private/party), `clients`, `max_clients`, `locked`, `owner_id`, `party_id`, `invite_code`, `metadata` jsonb, `updated_at` | Mirrored by Colyseus (throttled upserts; rows older than 60 s treated dead). Server browser, "friends in game" and live counts read this |
| `game_consents` | `(user_id, game_id)`, `granted_at` | 4.7.3 |
| `game_saves` | `(user_id, game_id, slot)` PK, `data` jsonb, `version` int, `updated_at` | Owner-only; `pg_column_size(data) < 65536`. Slots named `friends-…` (under 8 KB) can also be read by accepted friends, through `friends_saves` only |
| `game_stats` | `(user_id, game_id)` PK, `plays`, `wins`, `losses`, `playtime_s`, `best_score`, `last_played_at` | Server-written for multi; RPC for solo. Powers "recently played" |
| `favorites` | `(user_id, game_id)` | |
| `leaderboards` / `leaderboard_entries` | `id`, `game_id`, `key`, `sort`, `period`; `(leaderboard_id, period_key, user_id)`, `score`, `source` (server/client) | Friends scope = join with `friendships` |
| `achievements` / `user_achievements` | `id`, `game_id`, `key`, `title`, `icon`, `hidden`, `coins`; `(user_id, achievement_id)`, `unlocked_at` | `coins`: one-time bonus on unlock (null = the `coin_rules` default) |
| `coin_rules` / `wallets` / `coin_ledger` | `key`, `value`; `user_id`, `balance` (≥ 0), `lifetime_earned`; `user_id`, `amount`, `reason`, `ref`, `balance_after` | Coins ([coins.md](coins.md)). Rules public; wallet and ledger owner-read; written only by `private.apply_coins` from trusted paths (`server_record_match`, `submit_solo_score`, `unlock_achievement`, `buy_item`). Ledger append-only, unique `(user_id, reason, ref)` |
| `progress_rules` / `player_progress` / `xp_ledger` | `key`, `value`; `user_id`, `xp`, `level`; `user_id`, `amount`, `reason`, `ref`, `xp_after`, `level_after` | Account levels ([progress.md](progress.md)). XP from the same trusted paths as coins, ledger append-only and unique `(user_id, reason, ref)`, owner-read; level-ups pay coins once per level |
| `challenge_templates` / `daily_challenges` | `key`, `kind`, `game_id`, `target`, `tier`, `coins`, `xp`; `user_id`, `day`, `slot`, `progress`, `completed_at`, `claimed_at` | Three seeded daily challenges per user per UTC day (picked by `md5(user, date, key)`), progress in `server_record_match` / `submit_solo_score`, `claim_daily_challenge` |
| `shop_items` / `user_items` / `equipped_items` | `id`, `kind`, `name`, `price`, `data`, `available`, `sort`; `(user_id, item_id)`; `(user_id, kind)`, `item_id` | Cosmetics now, `game_unlock` ready (`owns_game`). Buy / equip via RPCs; equipped items public through `public_cosmetics` (blocks hide) |
| `reports` / `user_sanctions` / `banned_words` | `reporter_id`, `target_id`, `reason`, `note`, `game_id`, `room_id`, `target_snapshot`, `status` (open/actioned/dismissed); `user_id`, `kind` (mute/ban), `expires_at`, `revoked_at`; `word` | Reports written only by `report_user`, no client reads, reviewed in Studio ([moderation.md](moderation.md)). Sanctions enforced in RPCs and Colyseus `onAuth` |
| `notifications` / `notification_prefs` / `push_tokens` | `user_id`, `kind`, `payload`, `read_at`; `prefs` jsonb; `token`, `platform` | |

**RLS approach.** Reads: own rows; `profiles` readable by authenticated users; friend-scoped rows through a `security definer` `is_friend(a,b)`; `is_blocked(a,b)` applied everywhere. Writes: only trivial owner writes directly (`favorites`, `notification_prefs`, `read_at`); every cross-user or multi-row mutation is a `security definer` RPC with a Postgres token-bucket rate limit (`send_friend_request`, `respond_friend_request`, `create_party`, `join_party`, `send_message`, `send_invite`, `heartbeat`, `save_put`, `submit_solo_score`, `report_user`). Colyseus and Edge Functions use the service role.

**Realtime.** Each client subscribes to exactly one private channel `user:<uid>` (presence of friends, requests, invites, DMs, notifications) plus `party:<channel_key>` while in a party. Fan-out is done by DB triggers calling `realtime.send()`; `realtime.messages` RLS restricts `user:<uid>` to that user and `party:<channel_key>` to members. No per-friend channels, no `postgres_changes` RLS cost, no 100-value filter cap.

---

## 5. Presence, parties, and join flows

Who owns what: **Postgres + Realtime** = social truth (presence, parties, chat, invites). **Colyseus** = rooms and seats (gameplay truth), mirrored into `game_rooms`. **Expo app** = orchestrates both and launches the WebView.

**Matchmaking calls.** The host uses Colyseus's built-in HTTP matchmaking routes with the user's Supabase access token: `POST <colyseus>/matchmake/joinOrCreate/<room>`, `/joinById/<roomId>`, `/create/<room>` (`Authorization: Bearer <supabase jwt>`, body = room options). The room's static `onAuth` verifies the JWT against Supabase's JWKS endpoint (new projects use asymmetric signing keys) and returns `{ userId, username }`, which becomes `client.auth`. The response is the seat reservation, which the host passes to the game. Only party launch needs custom Express routes (`initializeExpress` in `app.config.ts`):
- `POST /party/launch { gameId }` — `server_party_launch_begin` verifies leadership, the game and the party size; finds a public room with ≥ N free seats (`matchMaker.query({ name, locked: false, private: false })` + free-seat check) or creates a party room (`private: true, party: true`: a join code, `metadata.partyId`, `seatReservationTimeout = 120`, titled "<leader>'s party"); `reserveSeatFor(room, {}, auth)` per member with the profile from Postgres as the `RallyAuth` (the static `onAuth` is skipped for pre-authenticated reservations; reserved seats count toward `maxClients`, so public matchmaking cannot overfill it); `server_party_launch_commit` writes `party_launches` and sets `parties.active_launch_id`, whose trigger broadcasts `launch` on `party:<channel_key>`. The seats stay in the process's memory (one pm2 instance, like the matchmaker).
- `POST /party/seat { launchId }` — a member's seat: the held reservation while it is fresh, else a new one (`server_party_member` checks membership; 410 when the room is gone, 409 when it filled).

**Flows**
- **(a) Quick play:** Play → `/game/[id]` with intent `quick` → WebView loads `entry_url` → `ready()` → `session.join()` → host `POST /matchmake/joinOrCreate/<room>` → reservation → game `consumeSeatReservation` → room `onJoin` reads `client.auth`, upserts `game_rooms`, and the host calls `heartbeat(in_game, game_id, room_id, joinable)`. Exit: `rally.exit()` or back → `exitRequested` → game `room.leave()` → host unmounts WebView → `heartbeat(online)`.
- **(b) Join a specific server:** game page's server list subscribes to `game_rooms` (`postgres_changes` filtered `game_id=eq.<id>`, or 5 s polling) → Join → intent `joinById` → `POST /matchmake/joinById/<roomId>`. Full/locked → typed error → toast.
- **(c) Private server + invite:** `POST /matchmake/create/<room> { mode: 'private' }` → room `setPrivate(true)` (hidden from listings; **not** `lock()`, since `joinById` rejects locked rooms), metadata `{ ownerId, inviteCode }`, mirrored to `game_rooms`. Invite: `send_invite({ kind: 'room', to, game_id, room_id, invite_code })` → inbox event + push → friend taps → intent `joinById` with code → `onAuth`/`onJoin` admits if the code matches or the user is on the owner's friend list.
- **(d) Party launch:** leader taps Play with party → `POST /party/launch` → `party:<channel_key>` broadcast → each member's app shows "Joining <leader> in Sumo…" (4 s, Not now) and opens the game with `join=party&launch=<id>` → `ready()` → `session.join()` → host `POST /party/seat` → reservation → game joins. Party row survives the match; on exit everyone is back on the dashboard, still partied.
- **(e) Reconnect:** short drop → Colyseus SDK auto-reconnect. Longer drop → `RallyRoom.onLeave(client, code)` with a non-consented code → `allowReconnection(client, 60)`, player flagged disconnected, slot held. App killed → the game had reported `room.reconnectionToken` via `session.reportReconnection`; host persisted `{ gameId, roomId, token, expiresAt }` in MMKV; on cold start within the window → "Rejoin match?" → launch with `resume.reconnectionToken` → `client.reconnect(token)`. Presence heals on the next heartbeat.
- **Join friend:** friend row shows `presence.in_game` + `joinable` → `/matchmake/joinById/<room_id>` (public) or requires an invite (private).

---

## 6. Colyseus server design

- **One Colyseus deployment, one Room class per game**, registered in `apps/game-server/src/registry.ts` (generated from `games/*/game.json`): `defineRoom('arena', ArenaRoom).filterBy(['mode', 'region'])`. Per-game deployments are not worth the cost/ops at this scale; nothing prevents splitting a churn-heavy game out later.
- **`RallyRoom<State>` base class (`@rally/game-kit/server`):** JWKS `onAuth` (+ `user_sanctions` check), metadata (`gameId`, `mode`, `region`, `ownerId`, `partyId`, `inviteCode`, `phase`, `serverVersion`), `game_rooms` mirroring (throttled upsert on create/join/leave/metadata/dispose), reconnection window, `setSimulationInterval` at 20 Hz, per-client input rate limits, in-room chat filtering (same word list as Postgres), `onBeforeShutdown` drain, and `reportMatchResult()` writing `game_stats` / `leaderboard_entries` / `user_achievements` with the service role.
- **Versioning:** `serverVersion` in metadata; the manifest's `server.minVersion` is checked against `GET /versions` before matchmaking; mismatch → "game updated, reloading" and a bundle refresh.
- **Netcode:** clients send intents only (sequence-numbered, ≤ 30 Hz); server clamps ranges, drops stale sequences, runs the sim and sends snapshots; clients interpolate with `@rally/game-kit` helpers. Deterministic sim code lives in `games/<slug>/shared` so client prediction can be added per game later (Colyseus 0.18 has built-in prediction helpers).
- **Deploys:** one process means a deploy restarts every room. Mitigate: CI deploys `game-server` only when `apps/game-server/**` or `games/*/{server,shared}/**` change (client publishes never touch it); graceful shutdown with a drain window; deploy in low-traffic windows.
- **Hosting ([ADR 0006](decisions/0006-game-server-hosting.md), amends 0004):** one Hetzner CX22-class VPS, Caddy (auto-TLS for `https://` matchmaking and `wss://` rooms on `game.<your-domain>`, real client IP in `X-Real-IP`) → pm2 `instances: 1` → node on `127.0.0.1:2567`; ufw 22/80/443 only; runbook and scripts in `infra/game-server/`. The server stays Colyseus Cloud-ready (`pnpm --filter @rally/game-server bundle` builds a self-contained upload); moving, or running more than one process, needs the env in the Cloud dashboard, a CSP republish if the URL changes, and Redis-backed matchmaker/presence plus shared join-code and rate-limit state.

---

## 7. Notifications and deep links

- **Push:** `expo-notifications` + Expo Push Service. Insert into `notifications` → Database Webhook → Edge Function `send-push` → batches to Expo, honoring `notification_prefs`, mutes and blocks, collapsing by `kind`. Kinds: friend_request, friend_online (throttled), dm, invite_party, invite_room, party_launch, achievement.
- **Deep links:** scheme `rally://` + Universal/App Links on `https://<domain>/…` served by `apps/web` (also the 4.7.4 index). Routes: `/game/:id`, `/join/:gameId/:roomId?code=`, `/party/:code`, `/u/:username`, `/dm/:id`. Links are queued until the session is restored.
- **In-app:** `notifications` rows arrive on the inbox channel → toast + badge; `read_at` on view.

---

## 8. Security and abuse

- Server-authoritative rooms (§6); results written only by the room.
- Solo scores are client-reported through the bridge → `submit_solo_score` RPC bounds values per board (manifest `maxScorePerMinute`), requires a host-recorded session start time, rate-limits, and defaults solo boards to friends scope. Accepted as spoofable in MVP.
- Bridge: origin pinning, per-launch nonce, zod validation, CSP + SRI, no secrets in the WebView, per-game consent (§2).
- Supabase: RLS everywhere, anon key only in the app, service role only in game server + Edge Functions + CI, JWT verified by JWKS at Colyseus.
- Supply chain: CDN write credentials only in CI; sha256-verified local serving from M6.
- 13+: neutral DOB screen at signup (under-13 refused and remembered per device); `banned_words` filter in `send_message`, usernames and room chat; blocks hide content both ways and refuse DMs/invites; `reports` with context through `report_user` from profiles and the game menu (auto-hide after N reports still to come); `user_sanctions` enforced in RPCs and `onAuth`; Supabase Studio as the admin console at first (4.7.1 requires timely responses). [moderation.md](moderation.md).
- Account deletion in the app (5.1.1(v)): `delete_my_account()` deletes the auth user, every personal row cascades, rows other players need (match history, reports they filed, bug reports) survive without the user; the app removes the user's Storage photos first ([moderation.md](moderation.md)).

---

## 9. Risks (ranked)

1. **App Store 4.7 is the existential risk.** Obligations handled by design: filtering/report/block (4.7.1), minimal bridge with haptics/orientation behind a kill switch (4.7.2), per-game consent sheet (4.7.3), `apps/web` Universal Link index (4.7.4), per-game age rating shown on the game page and app rating = max of catalog (4.7.5). "Primary purpose" risk: the native social layer must be first-class, MVP games ship inside the binary (M6), and an external TestFlight / early review submission at M2 gets Apple's reading before the social work is built.
2. **WebView 3D performance and memory** on a mid-range iPhone and a low-end Android. Validated first (M0) before any social code is written; content-process kills handled.
3. **Racing-style games need prediction** on mobile RTTs. First multiplayer game is an arena/party game; racing ships last once `game-kit` netcode has matured.
4. **Party seat reservation is custom logic.** Integration test against a local Colyseus; 120 s TTL + re-reserve fallback.
5. **Single Colyseus process + single region:** deploys drop live matches; distant users see 150–250 ms. Accept for MVP, state it in release notes, upgrade instance size before adding a region.
6. **Supabase Realtime and Storage limits:** connections/messages are plan-capped and trigger fan-out scales with friend count (cap friends at ~200). Storage egress at ~20 MB × plays needs checking against the plan once there is traffic.
7. **Solo-score spoofing.** Accepted for MVP.
8. **Out of scope for the solo MVP** (do not build now): third-party developer SDK, Discord integration, platform-wide XP, recommendations, Service Workers on iOS. Open vendor choices: Sentry + PostHog (both managed); Colyseus 0.18 unless SDK pinning causes trouble, else 0.17.

---

## 10. Milestones (solo developer)

| # | Deliverable | Proves |
|---|---|---|
| M0 | **Spike (~2 wk):** minimal monorepo (`apps/mobile`, `packages/protocol`, `packages/sdk`, `games/spike`), Expo dev build with a full-screen WebView loading a PlayCanvas test scene from Supabase Storage, bridge ping/pong with nonce, Colyseus Cloud hello room with the WebSocket opened from the WebView; measure FPS, memory and cold/warm load on a real iPhone and a cheap Android | The core bet. Stop and revisit the runtime decision if it fails |
| M1 | **Foundation:** Turborepo + CI, Supabase migrations + generated types, auth (email + Apple + Google) with age gate, profiles, `games`/`game_versions`, manifest schema, `@rally/sdk` v1 + host bridge, `tooling/dev-harness`, `tooling/publish-game`, dashboard (featured/new/search) + game page | Adding a game is "drop a folder, run publish" |
| M2 | **First solo 3D game end to end:** PlayCanvas game loaded from the CDN, save data, solo leaderboard, exit/pause/orientation, crash handlers, consent sheet, `apps/web` index; **external TestFlight + early App Review submission** | Games-in-WebView on store builds; Apple's 4.7 verdict |
| M3 | **First multiplayer game:** 2–8 player arena (PlayCanvas), `RallyRoom` with JWKS auth, `game_rooms` mirroring, quick play, server browser, private rooms + codes, reconnection, presence heartbeat, live counts | Cross-platform netcode and Colyseus integration |
| M4 | **Social:** friend requests/list, blocks, inbox channel, DMs with filtering, notifications + push, deep links, join friend, report/mute, sanctions | The social loop |
| M5 | **Parties:** party CRUD, `party:<channel_key>` channel, `/party/launch` seat reservations, follow flow, party chat, re-reserve fallback, party persists across games | "Move between games together" |
| M6 | **Progression, third game, hardening:** stats/achievements/recently played/favorites screens, server-written leaderboards, coins and the cosmetics shop ([coins.md](coins.md)), a 2D PlayCanvas game, bundled-in-binary + sha256-verified local serving, notification prefs, rate limits, admin basics, store listings, submission | The `idea.md` MVP |

---

## Status

- ADRs 0001–0005 written in `docs/decisions/`.
- M0 scaffold in place: pnpm + Turborepo monorepo, `@rally/protocol` (envelope, methods, launch context, manifest), `@rally/sdk` (ESM + IIFE), `apps/game-server` with the `hello` room, `games/spike` (PlayCanvas stress scene + HUD + Colyseus join via host matchmaking), `apps/mobile` with the spike launcher and `GameHost` (WebView config from §2, nonce bridge, pause/resume/back/crash handling). Verified locally: typecheck/build/test across workspaces, Metro export of the shell, HTTP matchmaking → seat reservation → `consumeSeatReservation` round-trip, and an SDK ↔ host bridge end-to-end test over a fake transport.
- **M0 results so far (2026-10-29, iPhone 14, iOS Safari over LAN Wi-Fi, dev server on a Windows PC):** Safari shares WebKit and the GPU path with WKWebView, so this measures the core bet directly.

  | Setting | fps | frame avg | p95 | worst | draws | canvas | ready | ws RTT |
  |---|---|---|---|---|---|---|---|---|
  | 1000 cubes, portrait, DPR 2 | 60 | 16.7 ms | 19 ms | 21 ms | 1473 | 856×1562 | 29 ms | 14 ms |
  | 1000 cubes, landscape, DPR 2 | 60 | 16.7 ms | 21 ms | 28 ms | 1973 | 1852×636 | 38 ms | 10 ms |
  | 100 cubes, landscape, DPR 2 | 60 | 16.7 ms | 17 ms | 22 ms | 197 | 1852×636 | 38 ms | 12 ms |

  Reading: pinned to the 60 Hz display; 100 cubes is a locked 60 with no missed vsync, 1000 shadowed cubes (a far heavier scene than any planned game) drops a few frames per second. Safari's toolbar reduced the landscape canvas to ~1.2 MP. Screenshots: `docs/screenshots/m0-iphone14-safari-*.png`.

  **Through the Rally shell** (same phone, Expo Go hosting `GameHost`, full-screen WebView, host matchmaking → seat reservation → game-owned socket; spike served by the Vite dev server over LAN):

  | Setting | fps | frame avg | p95 | worst | draws | canvas | ready | bridge RTT | ws RTT |
  |---|---|---|---|---|---|---|---|---|---|
  | 1000 cubes, landscape, DPR 2 | 60 | 16.7 ms | 19 ms | 24 ms | 1941 | 1852×856 | 744 ms | 1 ms | 8 ms |
  | 300 cubes, landscape, DPR 2 | 60 | 16.7 ms | 19 ms | 20 ms | 576 | 1852×856 | 744 ms | 1 ms | 7 ms |
  | 100 cubes, landscape, DPR 2 | 60 | 16.7 ms | 19 ms | 28 ms | 198 | 1852×856 | 744 ms | 2 ms | 9 ms |

  Reading: the bridge costs nothing measurable; the full-screen fill (~1.6 MP) did not change the frame-time picture. `ready` of 744 ms is dominated by Vite's dev server streaming unbundled ES modules over Wi-Fi, not by the shell; the cold/warm load criterion (< 3 s warm) is measured against a built bundle once `tooling/publish-game` exists (M1). Screenshots: `docs/screenshots/m0-iphone14-shell-*.png`. **iPhone verdict: the core bet holds** for rendering, bridge and netcode; memory is the one criterion still unmeasured (needs Xcode Instruments). **Findings:** (1) iOS Low Power Mode caps `requestAnimationFrame` at 30 Hz in Safari and WKWebView alike; games must simulate on elapsed time, never per frame (PlayCanvas `dt` already does; `game-kit` netcode must assume it). (2) Backgrounding the app for more than ~5 s while a game is served by the Vite dev server reloads the page: iOS suspends the app, the HMR client's socket drops, and Vite's client forces a full reload on reconnect. Served from a built bundle the page survives backgrounding (session clock kept counting 80 → 110 s across a background on iPhone 14); the host now also resets its handshake on any main-frame reload so a real content-process kill recovers cleanly.
- **Still to measure:** the same through the Expo shell at full-screen size (bridge RTT, load-to-ready), WebView memory via Xcode Instruments (needs a Mac), and a low-end Android. Publishing to Supabase Storage / Colyseus Cloud is deferred until those numbers are in.

- **M1 built (2026-10-29), not yet run against a live Supabase project:** CI workflow; `packages/db` migrations (identity, catalog, consents, saves, stats, grants, avatars bucket) with a PGlite test suite (47 tests) and hand-written `Database` types; `apps/mobile` auth (age gate first, email, Apple/Google via anonymous user + `linkIdentity`), profiles, dashboard, game page, consent sheet, Supabase-backed bridge handlers (32 tests); `tooling/publish-game` (CSP + SRI hardening, immutable CDN upload, version pointer; 28 tests); `tooling/dev-harness` Vite plugin (fake host for desktop development, Playwright e2e). ADR 0005: Reusables on Uniwind for the shell UI.

- **M1 verified on device (2026-10-30, iPhone 14, Expo Go, hosted Supabase):** migrations pushed with the CLI; email signup with the age gate created the profile; dashboard and game page read the seeded catalog; Play from the catalog showed the consent sheet once, launched the spike with the real profile (ready 73–80 ms from the LAN dev server, bridge 3–5 ms, socket 11–14 ms), pause/resume survived backgrounding, ✕ exited and recorded the play. Publishing to the CDN is deferred until a `wss://` game server exists (a CDN-hosted page cannot open a plain `ws://` socket to a dev machine).
- **M2 decision:** the first solo game is **Stack** (tap to drop a sliding block on the tower, overhang trimmed, score = height): one input, trivial deterministic physics for server-side score bounds, strong feel in 30-second sessions. Alternatives considered: a ball-rolling runner, an orbital golf.

- **Finding (2026-10-30, first CDN launch):** Stack published to Supabase Storage never called `ready()`: Supabase returns HTML objects as `text/plain`, so the WebView (and Safari) showed the source as text. Fixed in the shell as described under *Delivery*; the load-failure overlay now also lists page-level errors (CSP violations, failed script loads, exceptions) reported by the injected script, since no Web Inspector reaches a phone from a Windows PC.
- **Performance pass 1 (2026-10-30):** Stack launches from the CDN in about 4 s on the iPhone 14 in Expo Go (dev build, so JS is not precompiled). Done so far: `lucide-react-native` barrel imports rewritten per icon by a Babel plugin (`apps/mobile/scripts/babel-lucide-icons.js`), iOS JS bundle 8.0 MB → 4.8 MB; Stack renders its first frame and calls `ready()` before the save slot round trip instead of after it; launch timings (entry download, page load start, `ready()`) are logged in dev builds and shown on the Developer screen's last run. PlayCanvas named imports made no difference to the 2.0 MB (515 KB gzip) engine chunk; the bundler already tree-shook the namespace import, so the engine itself is the floor for a PlayCanvas game. Next: measure the timings on device, then look at the WebView cold start and the engine chunk (a 2D game does not need PlayCanvas).
- **FPS overlay:** Settings → "Show FPS in games", or Show FPS under Graphics in the in-game menu (the same device preference, `apps/mobile/src/lib/prefs.ts`). The injected host script samples `requestAnimationFrame` inside the game's page and reports once a second; the shell draws the number top-left. It measures the game's real frame rate, not the shell's.
- **M2 verified on device (2026-10-30, iPhone 14, Expo Go, CDN bundle):** Stack loads from Supabase Storage through the shell; `ready()` 1363 ms cold (engine download + WebView process start), 446 ms and 327 ms on the next launches. A full game put the score on the leaderboard (`submit_solo_score`, shown as "You" with rank 1), unlocked 3 of 5 achievements, and the game page reads best score, board and achievements back; Stack 0.1.1 republished and live. M2's remaining items (EAS build, TestFlight, early App Review) wait for the Apple Developer Program.
- **M3 built (2026-10-31), awaiting device verification:** phase 1 (`RallyRoom`, Sumo) plus phase 2 per [docs/m3-phase2.md](m3-phase2.md): join targets in the shell (quick, rooms browser, private rooms with codes, join a friend, rejoin within a 60 s grace) behind the unchanged bridge; `game_rooms` mirror, presence heartbeats, sanctions at join, server-written match results (`server_record_match`, idempotent, guests skipped) with a per-player `result` message and a Sumo result banner; friends online/in-game with Join, status on profiles, live player counts on the dashboard; a VPS hosting runbook (ADR 0006, Colyseus Cloud kept as the later path) and a Colyseus Cloud bundle target; Sumo 0.2.0 with generated art. Hardening pass across the shell, DB, publisher and server (see git log 53ace70…fbe8008). Also shipped: the dashboard redesign (full-bleed hero, tile rows, category cards, drawer), a Settings screen, shimmer skeletons, people search, public profiles, friends and privacy. Device checks and the Sumo release follow the order in games/sumo/README.md.
- **Social, part 1 (2026-10-30, M4 pulled forward):** `20261030000300_m4_social.sql` keeps requests and friendships in one table: a single `friendships` row per pair, from requester (`user_id`) to recipient (`friend_id`), `pending` until accepted. Blocks live in `blocks`. Clients only read their own rows and every change goes through security definer RPCs: `send_friend_request` (a request to someone who already asked you accepts theirs; 30 per hour; `BLOCKED` when the caller blocked the target, and a silent `'outgoing'` with no row when the target blocked the caller, so being blocked is never revealed), `respond_friend_request`, `remove_friend`, `block_user` (also drops any friendship or request), `unblock_user`; reads `friendship_with`, `my_friends`, `my_friend_requests`, `my_privacy`, `search_profiles` (linked accounts only, username prefix first, blocks hidden both ways), `public_friends`, `public_profile_games`. Writes about one pair are serialised with an advisory lock. `profiles.privacy.games` / `.friends` are `public` (default), `friends` or `private`, checked by a trigger (≤ 2 KB), and gate `public_profile_games`, `public_profile_stats.games_played` (null when hidden) and `public_friends`; strangers and anonymous viewers see public only. The leaderboard friends scope is the caller plus accepted friends. The app: shimmer skeletons for every loading component, a search screen (games + people), public profiles with stats, games played, friends and friend/block actions, a Friends screen with requests, privacy selectors. Still to come in M4: presence, Realtime inbox fan-out for requests, notifications.
- **Coins (M6 Progression, 2026-10-31), not yet pushed to the hosted project:** `20261031000400_coins.sql` with [coins.md](coins.md): earn-only coins awarded server-side (multiplayer participation, win and podium bonuses in `server_record_match`; a one-time bonus per achievement; capped solo runs in `submit_solo_score`; a daily bonus), an append-only ledger with unique `(user, reason, ref)`, a never-negative wallet under a row lock, all amounts in `coin_rules`; a shop of 15 data-drawn cosmetics (name colours, avatar frames, profile banners, badges) with `buy_item` / `equip_item`, equipped looks public through `public_cosmetics`; `game_unlock` items and `owns_game` ready for coin-only games (not enforced). The app shows the balance (profile, drawer), a Shop and a Coin history screen, cosmetics on every avatar and name, and "+25 coins" popups over the shell and games via the `user:<uid>` channel (Settings → Coin popups). Owner step: `cd packages\db` then `npx supabase db push`.
- **Account progress (M6 Progression, 2026-11-01), not yet pushed to the hosted project:** `20261101000100_progress.sql` with [progress.md](progress.md): XP from counted matches (win bonus), valid solo runs, achievements and claimed challenges through an append-only `xp_ledger`; a gentle fixed level curve (100 + 25 per level, capped at 500) shared with the app through `@rally/db`; coins once per level reached; three seeded daily challenges per user per UTC day (one per tier, picked by `md5(user, date, key)`), counted inside `server_record_match` / `submit_solo_score` and claimed for coins + XP; `my_progress`, `public_progress` (privacy.games), `progress` events on `user:<uid>`. The app draws a level ring with a badge on profiles, a Daily challenges card on the dashboard and the coin history, level-up / challenge-complete celebrations, and XP in the coin history. Owner step: `cd packages\db` then `npx supabase db push`.
- **Moderation and account deletion (App Store 1.2 / 4.7.1 / 5.1.1(v), 2026-11-02), not yet pushed to the hosted project:** `20261102000100_moderation.sql` with [moderation.md](moderation.md): `reports` and `report_user` (fixed reasons, optional note and game / room context, a snapshot of the reported profile, rate limited, one open row per reporter and target per day, the same answer whoever the target is, no client reads); `delete_my_account()` (the auth user and every personal row go, match history and reports filed by the user survive scrubbed of them, the username is freed; a bug-report check that blocked the delete fixed). The app reports from a profile's ⋯ menu and from the game menu's People list (reason, note, "Also block", thank-you toast), and Profile → Delete account deletes the user's photos, calls the RPC and signs out after typing the username. Owner step: `cd packages\db` then `npx supabase db push`.
- **Messaging, parties and invites (M4 remainder + M5, 2026-11-07), not yet pushed to the hosted project:** `20261107000100_messages.sql` and `20261107000200_parties.sql` after [social-phase.md](social-phase.md): direct messages between friends and a chat per party (`open_dm`, `send_message` refusing filtered bodies and muted senders, 30 per minute, `my_conversations`, `conversation_messages`, read marks, mutes, `delete_message`, `unread_total`, `report_user` with a message); parties of 2–8 with one leader (`create_party`, `my_party` with members' presence, `invite_to_party`, `respond_invite`, `leave_party` with leader handover, `kick_from_party`, `transfer_party_lead`), room invites from the in-game menu (`send_room_invite`), `my_invites`; broadcasts on `user:<uid>` (`dm`, `invite`, `party` removed / ended) and on the members-only `party:<channel_key>` channel (membership, leader, `launch`, chat); 90-day message retention, 1-day invites and launches. Game server: `POST /party/launch` and `POST /party/seat` (§5), party rooms, `partyId` metadata. App: Messages (drawer, threads, badges), the party bar and screen, invite banners, Play with party and the follow flow, `join=party`, the in-game Invite friends sheet, `party.get` / `partyUpdated` / `invite.open` for games.
- **M2 built (2026-10-30):** `@rally/game-kit` (boot, safe area, input, audio, lifecycle, save, solo client, metrics); `games/stack` with a deterministic elapsed-time simulation and Playwright e2e through the dev harness; leaderboards/achievements/play_sessions schema with `submit_solo_score` bounded by `max_score_per_minute` (116 DB tests); mobile play sessions, leaderboard/achievement bridge handlers, Leaderboard and Achievements sections on the game page, public profiles at `/u/<username>`; `apps/web` Universal Link index with AASA/assetlinks. Default avatars (10 bundled) assigned at signup.

## Next steps

1. **Apple Developer Program → EAS dev build + TestFlight.** Closes M2 (external TestFlight, early App Review). It also unblocks push notifications, friends installing Rally without a PC running Metro, and the native static server that offline play needs.
2. **Downloadable games and offline play** (right after TestFlight). The design is in §3, *Pre-submission (M6): on-device bundle cache + bundled copies*. Product rules:
   - A **Download** button on each game page.
   - The app fetches the version's files and verifies every sha256 against `manifest.files`; nothing unverified is ever served.
   - Downloaded games launch from `http://127.0.0.1` instantly and work offline.
   - **Background updates:** published versions are immutable, so a new version downloads in the background and replaces the old one once complete.
   - **Storage screen:** size per game; delete a download.
   - **Offline solo:** saves queue and sync when back online. Offline scores count for personal bests only, never public leaderboards (nothing can verify them offline).
   - **Multiplayer** still needs a connection (the server runs the match), but launches instantly and uses only match traffic.
   - Ship one or two solo games inside the binary, so a fresh install has something to play offline (the §9 "MVP games ship inside the binary" mitigation).
3. **M4 remainder:** push (needs 1) and deep links (`apps/web` hosting needs a domain). DMs, parties and invites shipped (2026-11-07, [social-phase.md](social-phase.md)).
4. **Coin-locked games:** enforce `owns_game` in the catalog, at launch, in `record_play`, and at game-server joins ([coins.md](coins.md)).
5. **Migrate Overrun onto the shared model pipeline** (`tooling/model-pipeline`, `packages/game-kit/src/models.ts`), as Gun Run already uses them.
6. **Parties, later:** party voice, shared queues, invite-only rooms, synchronized reactions; in-game party chat.
7. **Carried over:** Apple/Google first-run detection relies on GoTrue's "Database error saving new user" message (verify live); abandoned OAuth signups hold a username (pg_cron purge of anonymous users > 1 day); avatar upload (image picker); `@rally/sdk` bundles zod (~45 kB gzip) — consider `zod/mini`; generate `apps/game-server/src/registry.ts` from `games/*/game.json`; `apps/web` hosting + `associatedDomains`/`intentFilters` once a domain exists; timing on the Play-tap → game path and the shell's cold start; React Compiler; WebView memory and low-end Android numbers from M0.

## Verification (per milestone)

- **M0:** On a real iPhone and a low-end Android: scene renders ≥ 50 fps at DPR 2, WebView memory stays under ~300 MB, warm load < 3 s; bridge round-trip works with the nonce; a WebSocket from the WebView reaches the Colyseus Cloud hello room (visible in the Colyseus monitor).
- **M1:** `pnpm turbo typecheck lint test` green in CI; Supabase migrations apply from scratch; signup under 13 is refused; `publish-game` for the spike produces a `game_versions` row and the dashboard shows it.
- **M2:** Open the solo game from the dashboard → `ready()` within 3 s on Wi-Fi → play → score visible in `leaderboard_entries` → exit returns to the dashboard; background/foreground emits pause/resume; kill the content process → "reload" UI; consent sheet appears once per game; the `apps/web` link `/game/<id>` opens the game page in the app; TestFlight external review passes.
- **M3:** Two phones (iOS + Android) quick-play into one room; server browser shows 2/8; private join via code; airplane mode on one phone for 20 s → rejoins with state intact; kill the app mid-match → "Rejoin match?" works within 60 s; `game_rooms` reflects room lifecycle.
- **M4/M5:** Friend A sees Friend B "in game" and joins the same room; push arrives on a backgrounded phone for an invite; a party of three launches and lands in one room; leaving the game keeps the party intact.
- **M6:** Fresh install with network disabled launches a bundled solo game; sha256 mismatch on a tampered file refuses to serve; App Review submission with 4.7 notes.
