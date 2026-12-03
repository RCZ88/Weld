"""Identity cards - one popup's worth of truth about an asset or a folder.

Split from http_api.py. The card is deliberately assembled server-side:
the interesting facts (what applies, from where, who signed it) live in
five different tables, and the UI should render rather than re-derive.

Two shapes:

  identity_card(storage, {"asset": "watchtower"})
      The asset: where it lives, how big it is, what it inherits, who
      signed it, what it is bound to.

  identity_card(storage, {"folder": "village/watch"})
      The folder: what is in it, and the whole override ladder - which
      lock and which default wins at this level, and which level set it.
"""

import re



def _count_model(dsl: str):
    """Boxes and bones from a model document, the same cheap scan the
    statistics screen uses (no compile: the card must stay fast)."""
    boxes = bones = 0
    for line in (dsl or "").splitlines():
        s = line.strip()
        if re.match(r"^(box|part)\s", s):
            boxes += 1
        elif re.match(r"^(bone|pivot)\s", s):
            bones += 1
    return boxes, bones



def _lines(dsl: str) -> int:
    return len((dsl or "").splitlines())



def _asset_card(storage, name: str) -> dict:
    boot = storage.get_bootstrap_state()
    projects = boot.get("projects") or {}
    pid = None
    p = None
    for k, v in projects.items():
        if (v.get("name") or "").lower() == name.lower() or k == name:
            pid, p = k, v
            break
    if not p:
        for k, v in projects.items():
            if name.lower() in (v.get("name") or "").lower():
                pid, p = k, v
                break
    if not p:
        return {"ok": False, "error": f"No asset matching {name!r}"}

    head = p.get("headCommitId") or ""
    commits = p.get("commits") or []
    head_row = next((c for c in commits if c.get("id") == head), None) or \
        (commits[-1] if commits else {}) or {}
    dsl = head_row.get("dsl") or ""

    boxes, bones = _count_model(dsl) if (p.get("track") or "") in ("model", "auto", "") else (None, None)
    try:
        slots = storage.asset_slots(pid)
        colours = [s.get("hex") for s in (slots.get("slots") or []) if s.get("hex")]
    except Exception:
        colours = []

    card = {
        "ok": True, "kind": "asset",
        "name": p.get("name") or pid, "id": pid,
        "folder": p.get("folder") or "",
        "track": p.get("track") or "auto",
        "created": p.get("createdAt") or "",
        "updated": p.get("updated") or "",
        "head": {
            "id": head,
            "tag": head_row.get("tag") or "",
            "branch": head_row.get("branch") or "",
            "status": head_row.get("status") or "",
            "note": head_row.get("note") or "",
        },
        "revisions": p.get("commitCount") if isinstance(p.get("commitCount"), int) else len(commits),
        "branches": len(p.get("branches") or {}),
        "sourceLines": _lines(dsl),
        "boxes": boxes, "bones": bones,
        "colours": colours,
        "brief": p.get("brief") or p.get("lastInstruction") or "",
    }

    # What applies to it, and from where - the two halves of inheritance.
    try:
        card["lock"] = storage.resolved_lock(pid)
    except Exception:
        card["lock"] = {"text": "", "applied": []}
    try:
        card["defaults"] = storage.resolved_settings(pid)
    except Exception:
        card["defaults"] = {}
    try:
        card["boundTextures"] = storage.resolved_slot_bindings(pid)
    except Exception:
        card["boundTextures"] = {}
    try:
        own = storage.get_meta(pid, "block_shape") or {}
        card["blockshape"] = {
            "own": bool(own.get("on")) if "on" in own else None,
            "resolved": storage.resolved_blockshape(pid),
        }
    except Exception:
        card["blockshape"] = {"own": None, "resolved": False}
    try:
        card["provenance"] = storage.get_meta(pid, "provenance") or []
    except Exception:
        card["provenance"] = []
    return card



def _folder_card(storage, folder: str) -> dict:
    folder = (folder or "").strip().strip("/")
    boot = storage.get_bootstrap_state()
    projects = boot.get("projects") or {}

    direct = total = 0
    by_track, revisions, newest, oldest = {}, 0, "", ""
    for pid, p in projects.items():
        f = (p.get("folder") or "").strip("/")
        if not f:
            continue
        inside = f == folder or f.startswith(folder + "/") if folder else True
        if not inside:
            continue
        total += 1
        revisions += p.get("commitCount") if isinstance(p.get("commitCount"), int) \
            else len(p.get("commits") or [])
        tr = p.get("track") or "auto"
        by_track[tr] = by_track.get(tr, 0) + 1
        up = p.get("updated") or p.get("createdAt") or ""
        if up:
            newest = max(newest, up)
            oldest = oldest or up
            oldest = min(oldest, up)
        if f == folder:
            direct += 1

    card = {
        "ok": True, "kind": "folder",
        "path": folder or "(the root)",
        "total": total, "direct": direct,
        "byTrack": by_track,
        "revisions": revisions,
        "newest": newest, "oldest": oldest,
    }

    # The override ladder: which lock level and which scoped default wins
    # at this folder, and which levels set anything on the way down.
    try:
        card["locks"] = storage.lock_chain_for_folder(folder)
    except Exception:
        card["locks"] = {"chain": [], "text": "", "innermost": None}
    try:
        card["defaults"] = storage.defaults_chain_for_folder(folder)
    except Exception:
        card["defaults"] = {}
    try:
        card["animLock"] = storage.anim_lock_for_folder(folder)
    except Exception:
        card["animLock"] = {"clips": []}

    # The folder's children, so the card can say what is inside without a
    # second query. Direct sub-folders with counts, capped.
    kids = {}
    for pid, p in projects.items():
        f = (p.get("folder") or "").strip("/")
        if not f.startswith((folder + "/") if folder else ""):
            continue
        rest = f[len(folder):].strip("/") if folder else f
        if not rest:
            continue
        head_kid = rest.split("/")[0]
        kids[head_kid] = kids.get(head_kid, 0) + 1
    card["subFolders"] = [{"name": k, "count": v}
                          for k, v in sorted(kids.items())]
    return card



def identity_card(storage, params: dict) -> dict:
    """The one door: ?asset=NAME or ?folder=PATH (or a JSON body with the
    same keys, so an agent can ask a card the same way the UI does)."""
    def one(key):
        v = params.get(key)
        if isinstance(v, list):
            return str(v[0]) if v else ""
        return str(v or "")

    asset = one("asset").strip()
    folder = one("folder").strip()
    if asset:
        return _asset_card(storage, asset)
    if folder or one("root") == "1":
        return _folder_card(storage, folder)
    return {"ok": False,
            "error": "Pass ?asset=<name> or ?folder=<path>."}
