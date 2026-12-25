# ROUND 2026.12.25-10 — THE WORKBENCH ROUND

Every popup a real window (resize + blur toggle + z-order + raise on
show). The AI handoff living beside the paste box with a WHAT THE
PROMPT CONTAINS inspector. Three open-flow gates so no plan ever
steps on another. The sequence picker rebuilt as the animation picker's
sibling (upward, display-first). The bottom dock's timeline floor
finally real - a months-old CSS sabotage found and fixed by a live
browser audit.

## The operator's six demands, and where each landed

| demand (verbatim) | where |
|---|---|
| "EVERY POPUP, WE'RE ABLE TO RESIZE THE HEIGHT AND WIDTH" | `ui/js/73-windows.js` — `dbWinMakeResizable`, three zones, `winSizeRestore`, double-click reset; zones inside the card (the rounded-corner clip fix) |
| "toggle the blur so that we can turn the blur background on and off" | `73-windows.js` — `db-win-blur` button, `dbWinDimLayer`, `.db-win-novisual`, persisted per popup |
| "open multiple panels at the same time, collapse it minimize and everything. A PROFESSIONAL SETUP" | `73-windows.js` — `dbWinRaise` (pointer) + `dbWinRaiseOnShow` (open = active), counter from 500, topmost exempts; fold/minimize unchanged and reset covers the new state |
| "PLACED WITHIN RANGE OF THE PASTE BACK TEXT BOX ... WHICH BUTTON TO PRESS" | `ui/js/91-sessions.js` — the STEP-1 strip + `sess-copy-context2` above the paste box |
| "THE PROMPT SHOULD SHOW DIFFERENT SECTIONS ... errors, the reports, what's made, what's missing" | `91-sessions.js` — the WHAT THE PROMPT CONTAINS card (live facts + the real-digest peek + VIEW excerpts) |
| "A SEPARATE AUTOMATION ... same name or id, warn" | `ui/js/48-plan-runner.js` — `planOpenGate` (mid-run queue / same-id continue-vs-separate / unfinished-plan front-queue-swap), `planQueue` + the rail chip |
| "POP UPWARDS NOT DOWNWARDS ... HOVERED SHOW THE DISPLAY FIRST. EXACTLY THE SAME UI TYPE AS THE ANIMATION" | `ui/js/111-anim-combos.js` — `comboSeqPicker` + the `seq-hover-pop` chain display |
| "THE LINE OF TIMELINE DOESN'T FIT" | `ui/css/studio.css` — the `.flex-1{min-width:0}` sabotage fixed, one authority for floor/cap/basis; `ui/index.html` — folds + trims + caret |

## Evidence (evidence/)

- `gates.txt` — verify_v62 (85/85), prompt ops, shared ledger, offline
  sheet, self-check bundle, setup prompt files, verify_all battery.
- `verify_recent_rounds.txt` — the v54-v58 reruns green.
- `verify_v59_rerun.txt` — 62/62 after the setup-prompt file
  regeneration (and the drift check made port-stable).
- `verify_all_battery.txt` — the full battery, 58 passed 0 failed.
- `live_audit.txt` — the Playwright sections as run: 13/13, 15/15, 6/6.
- `seq_picker_harness.txt` — the sequence picker's own 42/42.

## The two bugs the live audit caught that no static check could

1. The resize handles first lived OUTSIDE the card, in the corner
   crescent that a rounded border + overflow hidden clips away - real
   pointers fell through (synthetic events don't hit-test, so the
   harness originally passed a dead handle).
2. A 2026.12.18-6 rule `#dock-anim-cluster .flex-1 { min-width: 0 }`
   silently zeroed the timeline's 200px floor for months - the rule
   ten lines below it never applied once. That was the operator's
   "the line of timeline doesn't fit", word for word.

## How to verify

```
python3 studio_server.py --workspace <dir> --port 8901
python3 checks/verify_v62_workbench_round.py 8901     # 85 passed
python3 checks/verify_all.py 8901                      # 58 passed
```
