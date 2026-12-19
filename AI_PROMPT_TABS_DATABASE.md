# Prompt for another AI — persist DesignBridge window tabs in the database

You are working in the Strata DesignBridge Studio repository (normally `/home/clementzhao/dev/designbridge`).

## Task

The operator asked:

> "tabs opened are SAVED TO THE DATABASE so that they survive and are persistent"

Implement database-backed persistence for the popup **window tab bar** (the tabs in `ui/js/73-windows.js`) using the studio's existing settings storage:

- SQLite `ui_settings` through `GET/PUT /api/settings`
- returned inside `GET /api/bootstrap` as `boot.settings`
- already synced client-side by `syncSettings()` in `ui/js/01-api.js`
- localStorage (`designbridge.win.tabs`, `designbridge.win.restoreTabs`) should remain only as an offline/first-paint mirror and legacy migration source

Do not create a new database table or endpoint unless you find a concrete blocker.

## Current partial implementation — inspect this first

A partial edit is already present in the working tree:

- `studio/storage/base.py` — `VIEW_STATE_KEYS` already includes `"openTabs"` and `"restoreTabs"` so tab saves do not create action-ledger rows.
- `ui/js/73-windows.js` — already contains:
  - `DB_TAB_SETTINGS_KEY = 'openTabs'`
  - `DB_TAB_RESTORE_KEY = 'restoreTabs'`
  - `let dbTabsRestoreOn`, `let dbTabsReady`
  - `dbTabClean()`, `dbTabWriteLocal()`, `dbTabSave(opts)`
  - `dbTabEnsureEntry()`
  - updated `dbTabNormalizeBoot(restoreOpen)`
  - `window.dbTabsHydrate(settings)`

**But the feature is not finished and has known bugs:**

1. `dbTabsHydrate()` is never called from boot / `applyBootstrapState()`.
2. `dbTabsHydrate()` uses `dbTabSave()` after normalizing migrated tabs, which can lose the pre-reload open-vs-minimized distinction; review the logic below.
3. `dbWinResetAll()` still only clears localStorage and assigns `dbTabs = {}` (which also breaks the `window.dbTabs` reference). It does not clear `openTabs` in the database, so reset tabs return on reload.
4. The `RESTORE TABS: ON/OFF` button in the settings modal still writes only `localStorage['designbridge.win.restoreTabs']`; it does not persist `restoreTabs` in the database and does not update `dbTabsRestoreOn`.
5. `dbTabNormalizeBoot()` still runs at the bottom of `73-windows.js` before boot hydration, and writes a normalized local mirror. Prefer deferring normalization until `dbTabsHydrate()` so the raw local state can be migrated correctly. Provide an offline fallback call if `/api/bootstrap` fails.
6. `dbTabClean()` currently persists derived runtime fields (`dormant`, `wasOpen`) and uses `minimized: !!t.minimized`. A tab that was open before reload is restored as a dormant chip with `minimized = true, wasOpen = true`; if another save happens it gets written back as user-minimized. Persist only the meaningful state (`minimized: !!t.minimized && !t.wasOpen`).
7. `syncSettings(..., true)` fires concurrent async PUTs in `01-api.js`. Rapid tab actions can complete out of order and let an older payload overwrite the newest tab state. Serialize settings flush requests.
8. Existing unrelated edits in the working tree are from the FX round; do not revert them. Keep persisted settings `vfxOn: true` and `vfxSfxOn: false` — do not enable audio.

## Intended behavior / invariants

- Every popup tab registered by the window system is tracked in `dbTabs`.
- Opening, minimizing, restoring/focusing, or closing a popup must update `dbTabs` and persist `openTabs` to the database.
- `mem:` volatile tabs are never persisted.
- Only real bar tabs are persisted: `open || minimized` entries that are not `mem:`. Closed/hidden static modals are runtime-only bookkeeping and must not accumulate in the database.
- A minimized plan runner saves its `resume: { kind: 'plan-runner', text }` payload inside its tab record and can reopen from the database after reload.
- On reload:
  - previously minimized tabs return as dormant chips;
  - previously open tabs return as dormant chips when `restoreTabs` is true (default);
  - when `restoreTabs` is false, only minimized tabs return; non-minimized open tabs are dropped and that trimmed state is persisted back to `openTabs`;
  - inaccessible/unopenable records are pruned (`dbTabPrune()`), and removals are persisted;
  - restored open tabs carry `wasOpen = true` so existing behavior knows they were open, but the database still stores them as open, not minimized.
- `restoreTabs` also persists in `ui_settings.restoreTabs`.
- In a fresh browser profile / cleared localStorage, the server's `boot.settings.openTabs` must restore the tabs.
- Keep localStorage mirrored every save so the app still paints offline / before `/api/bootstrap`.
- `VIEW_STATE_KEYS` in `studio/storage/base.py` must keep `"openTabs"` and `"restoreTabs"`.
- Do **not** add `openTabs: {}` to `DEFAULT_SETTINGS`: absence of the key is how first-run migration from localStorage is detected.

## Exact changes to make

### 1. Persisted schema and `dbTabClean()` (`ui/js/73-windows.js`)

Use a minimal schema:

```js
function dbTabClean(map) {
  const clean = {};
  Object.keys(map || {}).forEach(k => {
    const t = map[k];
    if (!t || !k || k.startsWith('mem:') || !(t.open || t.minimized)) return;
    const row = {
      key: k,
      title: String(t.title || 'POPUP'),
      modal: String(t.modal || ''),
      open: true,
      minimized: !!t.minimized && !t.wasOpen,
      ts: t.ts || Date.now(),
    };
    if (t.resume && typeof t.resume === 'object') row.resume = t.resume;
    clean[k] = row;
  });
  return clean;
}
```

`dbTabSave(opts)` should keep writing the localStorage mirror always, return early without a network write if `opts && opts.localOnly`, and once `dbTabsReady` is true write:

```js
const patch = {};
patch[DB_TAB_SETTINGS_KEY] = clean;
syncSettings(patch, true);
```

### 2. Clear `wasOpen` when a restored chip becomes a real open window

Whenever a tab is actually opened/focused, minimized, or closed, clear the restored-open marker:

- `dbTabFocus()`: set `t.minimized = false; t.open = true; t.dormant = false; t.wasOpen = false;`
- `dbTabWatch()` visible branch: set `t.open = true; t.minimized = false; t.dormant = false; t.wasOpen = false;`
- `dbTabMinimize()`: set `t.wasOpen = false;`
- `dbTabClose()`: set `t.wasOpen = false;`

This prevents a restored-open chip from being persisted as user-minimized later.

### 3. `dbTabNormalizeBoot(restoreOpen)` (`ui/js/73-windows.js`)

The first branch must not treat a restored-open chip (`wasOpen = true`) as a user-minimized tab:

```js
function dbTabNormalizeBoot(restoreOpen) {
  const restore = typeof restoreOpen === 'boolean' ? restoreOpen : dbTabsRestoreOn;
  Object.keys(dbTabs).forEach(k => {
    const t = dbTabs[k];
    if (!t) return;
    if (t.minimized && !t.wasOpen) {
      t.open = true;
      t.dormant = true;
      t.wasOpen = false;
    } else if (t.open && restore && !t.volatile
               && t.modal && DB_TAB_OPENERS[t.modal]) {
      t.open = true;
      t.dormant = true;
      t.minimized = true;
      t.wasOpen = true;
    } else {
      t.open = false;
      t.dormant = false;
      t.minimized = false;
      t.wasOpen = false;
    }
  });
  // Local mirror only: never overwrite the database's raw open/minimized state
  // merely because boot converted open tabs into dormant chips.
  dbTabSave({ localOnly: true });
}
```

### 4. Replace `dbTabsHydrate(settings)` with coherent hydration

Add a helper that preserves the `window.dbTabs` object identity:

```js
function dbTabSetAll(next) {
  Object.keys(dbTabs).forEach(k => delete dbTabs[k]);
  if (next) Object.assign(dbTabs, next);
  window.dbTabs = dbTabs;
}
```

Then make `dbTabsHydrate(settings)` idempotent with `if (dbTabsReady) return;` and follow this flow:

1. Accept `settings = state.settings` / `boot.settings` object.
2. Determine:
   - `hasTabs`: `settings` has own property `openTabs` and it is a plain object (not array).
   - `hasRestore`: `settings.restoreTabs` is boolean.
   - `savedLocalRestore`: whether `localStorage['designbridge.win.restoreTabs']` currently exists.
3. Resolve restore preference:
   - if `hasRestore`, `dbTabsRestoreOn = settings.restoreTabs !== false` and mirror to localStorage;
   - else read localStorage fallback into `dbTabsRestoreOn`.
4. If `hasTabs`:
   - Replace non-volatile store entries with records loaded from `settings.openTabs`:
     - validate `rec && typeof rec === 'object'`;
     - skip `mem:` keys;
     - create runtime record `{ key, title: String(rec.title || DB_TAB_TITLES[rec.modal] || 'POPUP'), modal: String(rec.modal || ''), open: rec.open !== false, minimized: !!rec.minimized, dormant: false, volatile: false, ts: rec.ts || Date.now() }`;
     - preserve `resume` if object;
     - do **not** load/persist `wasOpen` or `dormant` from DB.
   - Keep any existing `mem:` runtime entries from the current `dbTabs` object.
   - Use `dbTabSetAll(next)`.
5. Reconcile live cards (dedupe existing):
   - every `dbTabCards` card and every DOM `[data-win-tab-key]` card calls `dbTabEnsureEntry(card, key, card.dataset.winModal || '')` so runtime cards not saved in DB still exist as runtime-only records (hidden/closed ones are filtered out by `dbTabClean`).
6. Run `dbTabNormalizeBoot(dbTabsRestoreOn)` and `const pruned = dbTabPrune()` **while `dbTabsReady === false`** so those steps only update the local mirror, not the database.
7. Set `dbTabsReady = true`, `window.dbTabs = dbTabs` (or use `dbTabSetAll` helper), and `dbTabRender()`.
8. Update the settings modal's `#restore-tabs-btn` label if present:
   `RESTORE TABS: ${dbTabsRestoreOn ? 'ON' : 'OFF'}`.
9. Database writes at the end — carefully preserve raw open/minimized state:
   - If `!hasTabs` (first run / migration from localStorage):
     - Build patch: `openTabs = dbTabClean(dbTabs)` **after normalization** (because `wasOpen` lets clean reconstruct open vs minimized correctly), and include `restoreTabs: dbTabsRestoreOn` if `!hasRestore`.
     - Call `syncSettings(patch, true)` if available. Always write `openTabs` (including `{}`) so the DB becomes authoritative for future boots.
   - If `hasTabs`:
     - if `!dbTabsRestoreOn`: call `dbTabSave()` to drop non-restored open tabs from the DB (minimized tabs survive);
     - else if `pruned`: call `dbTabSave()` to remove stale records;
     - if `!hasRestore && savedLocalRestore`: also `syncSettings({ restoreTabs: dbTabsRestoreOn }, true)`;
     - otherwise do not write normalized chip state back to the database.
10. Return.

### 5. Wire hydration into boot and offline fallback

In `ui/js/02-state.js`, inside `applyBootstrapState()` immediately after:

```js
if (boot.settings) Object.assign(state.settings, boot.settings);
if (boot.settings && boot.settings.styles) state.styles = boot.settings.styles;
```

add a guarded call:

```js
if (typeof window.dbTabsHydrate === 'function') {
  try { window.dbTabsHydrate(boot.settings || state.settings || {}); } catch (err) { console.warn('tabs hydrate failed:', err); }
}
```

This runs before the initial `renderAll()` in `45-boot.js`, and the `dbTabsReady` guard makes later `applyBootstrapState()` calls no-ops.

In `ui/js/73-windows.js`, remove the unconditional top-level `dbTabNormalizeBoot();` near the bottom (before `dbWinWireHud()`/`dbWinWirePopups()`/`dbWinAutoWireStatic()`). Keep the rest of the boot wiring.

In `ui/js/45-boot.js`, in the offline/failure fallback path after `API.LIVE = false;` and before `renderAll()` / `rebuildStage()`, add:

```js
if (typeof window.dbTabsHydrate === 'function') {
  try { window.dbTabsHydrate({}); } catch {}
}
```

so local tabs still normalize as chips when the server is unreachable. (With `API.LIVE === false`, `syncSettings` does not send requests.)

Replace both remaining direct `dbTabs = {};` assignments (in `dbWinResetAll()` and `dbWinBuildStampReset()`) with `dbTabSetAll({});` so `window.dbTabs` remains the same live object. Note: `dbWinBuildStampReset()` runs at script evaluation after `dbTabSetAll` is hoisted; that is fine. A build-stamp reset now only clears the local mirror; the database remains the truth and hydration restores tabs from DB.

### 6. Persist RESET ALL WINDOWS and RESET/restoreTabs toggle

In `dbWinResetAll()` (`ui/js/73-windows.js`):

- Keep clearing localStorage `designbridge.win.*` keys (and local `DB_TABS_STORE`).
- Use `dbTabSetAll({})`.
- Reset `dbTabsRestoreOn = true` and mirror `localStorage.setItem(DB_WIN_STORE + 'restoreTabs', '1')`.
- If `dbTabsReady` and `syncSettings` exists, persist:
  ```js
  syncSettings({ [DB_TAB_SETTINGS_KEY]: {}, [DB_TAB_RESTORE_KEY]: true }, true);
  ```
- Repaint `#restore-tabs-btn` label if it exists.
- Keep existing fold/unfold/position clear and toast behavior.

In `wireResetButton()`'s `#restore-tabs-btn` click handler:

- Read current state from `dbTabsRestoreOn` (not localStorage).
- `dbTabsRestoreOn = !dbTabsRestoreOn;`
- Mirror to `localStorage.setItem(DB_WIN_STORE + 'restoreTabs', dbTabsRestoreOn ? '1' : '0')`.
- If `dbTabsReady && typeof syncSettings === 'function'`, call `syncSettings({ [DB_TAB_RESTORE_KEY]: dbTabsRestoreOn }, true)`.
- Make `paintRt()` paint from `dbTabsRestoreOn`, and keep the existing toast text/key.

### 7. Serialize settings network saves (`ui/js/01-api.js`)

Replace the concurrent fire-and-forget `syncSettings` flush with an ordered promise chain so rapid `dbTabSave()` calls cannot land in the database out of order:

```js
let settingsTimer = null;
let pendingPatch = {};
let settingsFlushChain = Promise.resolve();
function syncSettings(patch, immediate = false) {
  Object.assign(state.settings, patch);
  if (!API.LIVE) return;
  Object.assign(pendingPatch, patch);
  if (settingsTimer) clearTimeout(settingsTimer);
  const flush = () => {
    const payload = { ...pendingPatch };
    pendingPatch = {};
    if (!Object.keys(payload).length) return;
    settingsFlushChain = settingsFlushChain.then(async () => {
      try {
        const r = await apiCall('/api/settings', { method: 'PUT', body: JSON.stringify(payload) });
        if (r && r.settings) Object.assign(state.settings, r.settings);
      } catch (err) { console.warn('settings sync failed:', err.message); }
    });
  };
  if (immediate) flush(); else settingsTimer = setTimeout(flush, 260);
}
```

Keep all other behavior of `syncSettings` unchanged.

### 8. Repo hygiene / cache-busting

- Bump the build stamp from `2026.12.19-6` to `2026.12.19-7` per project convention if appropriate, updating:
  - `studio/http_api.py` `BUILD_ID`
  - `ui/index.html` `window.DB_BUILD`, CSS `?v=`, and every script `?v=` tag (so the browser loads the modified `01-api.js`, `02-state.js`, `73-windows.js`)
  - `CHANGELOG.md`, `COMMIT_LOG.md`, `PROMPT_FOR_NEXT_AI.md` if this repo expects those updates.
- If you do not bump the stamp, at minimum verify the browser is not serving cached old JS.
- No new Tailwind classes are expected in this change.

## Verification required

1. Syntax checks:
   - `node --check ui/js/73-windows.js ui/js/45-boot.js ui/js/01-api.js ui/js/02-state.js` (run each file or loop)
   - `python3 -m py_compile studio/storage/base.py studio/http_api.py`
2. Restart `python3 studio_server.py` (the currently running process may predate backend changes).
3. API persistence check:
   - `PUT /api/settings` with an `openTabs` object (use a harmless test tab or restore the user's real tabs after), then `GET /api/settings` / `GET /api/bootstrap` and confirm the exact object comes back.
   - Confirm `GET /api/settings` still has `vfxOn: true` and `vfxSfxOn: false`.
   - Confirm tab saves do not create `setting` action-ledger rows (because both keys are in `VIEW_STATE_KEYS`).
4. Live browser check (use a scratch profile or the existing workspace carefully; close browser after):
   - Open a popup (e.g. Settings/Find), minimize another if possible.
   - Confirm `/api/settings` `openTabs` updates with the tab keys.
   - Reload the page (and ideally simulate a fresh browser by clearing localStorage in a new profile): tabs return as dormant chips from the database.
   - Click a chip and confirm it opens and `minimized` updates to `false` in `/api/settings`.
   - Toggle `RESTORE TABS` OFF, reload, and confirm only minimized tabs return and `restoreTabs: false` persisted in DB.
   - Click `RESET ALL WINDOWS`, reload, and confirm tabs stay cleared (database `openTabs: {}`).
   - Close all test browsers and ensure no audio is playing.
5. Run applicable repo checks (`checks/verify_v35_error_center_and_controls.py` checks tab source tokens, `checks/verify_all.py` if appropriate) and report results.

## Output format

If you have filesystem access, apply the changes directly and report changed files plus verification output. If you do not have filesystem access, output copy-paste-ready full replacement files or exact replacement blocks for every changed file/function, in the order above, with no omitted lines.
