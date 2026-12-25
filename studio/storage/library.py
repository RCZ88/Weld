"""Texture groups and the error overview.

Two read-mostly library services that did not belong anywhere else:

TEXGROUPS. A named set of texture names, saved so it survives the
session. Groups can be built by hand in the UI or seeded from a folder's
style lock (the palette entries a lock names), and the texture library +
the world builder render their grids per group. Created with IF NOT
EXISTS; nothing existing is touched.

ERROR OVERVIEW. Every asset whose head revision fails, counted per
folder and for the whole studio - the number the header badge shows and
the errors panel drills into. Read-only; the fixing itself goes through
the batch repair round that already exists.
"""

import datetime
import json
import uuid


def _now() -> str:
    return datetime.datetime.now().isoformat(timespec="seconds")


class LibraryMixin:
    """Mixed into StudioStorage (see studio/storage/__init__.py)."""

    # ------------------------------------------------------------------
    # (2026.12.16-5) THE WORKSPACE'S BANK VOCABULARY
    #
    # "how the model is able to use the existing visual effects or sound
    # effects that have been created and which link with which" - the
    # answer is: the studio knows. Every sfx/vfx asset's head revision is
    # parsed here (banks are cheap - a few lines each), giving one map of
    # every effect and cue the workspace defines and the asset each came
    # from. Model compiles use it so an event's fx=/sfx= may name a bank
    # effect; the mesh payload merges the bank's own numbers in so the
    # viewport fires the real thing; the model prompt carries the names so
    # the AI can pick a real one; and the bank prompts carry the model
    # names so example=<model> resolves to an asset that exists.
    # ------------------------------------------------------------------
    def library_bank_defs(self) -> dict:
        """{"fx": {name: {"def": resolved, "bank": asset, "projectId": id,
        "commitId": id}}, "sfx": {...}, "models": [{name, projectId,
        commitId}]} - every bank the workspace defines, by name.

        Local definitions always win when a name collides: the merge in
        mesh_json puts the asset's own fx/sfx over these.

        (2026.12.19-6) "fx2"/"sfx2" carry the V2 SPEC of every bank
        effect/cue (serialized by studio.vfx2.spec_json/cue_json), so a
        model's events can fire a v2 bank effect by name and the
        viewport renders the real recipe - not just the v1 defs.

        (2026.12.21-1) MEMOIZED on the library generation: this read
        re-parses EVERY bank head on EVERY mesh/prompt/scope call, which
        is O(library) per request. The memo empties on every mutation
        (the same bump the mesh cache keys on). The returned dict is a
        fresh top-level copy each call, so a caller that mutates the
        shape cannot poison the memo; the per-name def dicts are shared
        read-only, exactly what every existing caller does with them.
        """
        # (2026.12.21-1, fixed same day) MID-COMPOSITE-WRITE HONESTY. An
        # intake round journals its per-document writes SUPPRESSED and
        # files one journal entry at the end - so a bank filed moments
        # ago does not bump the generation yet, and a model compiling in
        # the SAME batch would have read this memo and missed it (the
        # v44 regression: the third document's fx= landed as an error).
        # While a composite writer is mid-flight the memo is not trusted
        # and not written: fresh read, correct answer, and the final
        # journal() bumps the generation for the normal path anyway.
        mid_write = bool(getattr(self, "_journal_suppress", False))
        gen = self.library_generation()
        memo = getattr(self, "_library_banks_memo", None)
        if memo is None:
            memo = self._library_banks_memo = {}
        hit = None if mid_write else memo.get(gen)
        if hit is not None:
            return {"fx": dict(hit["fx"]), "sfx": dict(hit["sfx"]),
                    "fx2": dict(hit["fx2"]), "sfx2": dict(hit["sfx2"]),
                    "models": list(hit["models"])}
        out = {"fx": {}, "sfx": {}, "fx2": {}, "sfx2": {}, "models": []}
        try:
            boot = self.get_bootstrap_state()
        except Exception:
            return out
        for pid, proj in (boot.get("projects") or {}).items():
            try:
                head = (proj.get("commits") or [{}])[0]
            except Exception:
                head = {}
            dsl = head.get("dsl") or ""
            if not dsl.strip():
                continue
            try:
                from studio.dsl import detect_kind_from_source
                kind = detect_kind_from_source(dsl)
            except Exception:
                kind = ""
            if kind == "sfx":
                try:
                    from studio.vfx2 import has_v2_statements
                    if has_v2_statements(dsl):
                        from studio.vfx2 import (parse_bank_v2, cue_json,
                                                 spec_json as _spec_json)
                        v2doc = parse_bank_v2(dsl, "sfx")
                        for nm, c in (v2doc.cues or {}).items():
                            out["sfx2"].setdefault(nm, {
                                "spec": cue_json(c),
                                "bank": proj.get("name") or pid,
                                "projectId": pid,
                                "commitId": head.get("id") or ""})
                            # (2026.12.19-6) THE NAME REGISTERS IN THE V1
                            # INDEX TOO: a model event's sfx=<v2 cue> must
                            # resolve at compile time (the check is
                            # membership in library['sfx']); the stub is
                            # marked v2 so every consumer knows the real
                            # recipe lives in sfx2.
                            out["sfx"].setdefault(nm, {
                                "def": {"voice": "v2bank", "v2": True,
                                        "dur": 0.4, "gain": 0.8},
                                "bank": proj.get("name") or pid,
                                "projectId": pid,
                                "commitId": head.get("id") or ""})
                        for nm, sp in (v2doc.effects or {}).items():
                            out["fx2"].setdefault(nm, {
                                "spec": _spec_json(sp),
                                "bank": proj.get("name") or pid,
                                "projectId": pid,
                                "commitId": head.get("id") or ""})
                except Exception:
                    pass
                try:
                    from studio.soundbank import parse_soundbank, group_payload
                    from designbridge import sfx_resolved
                    doc = parse_soundbank(dsl)
                    for nm, d in (doc.sfx or {}).items():
                        out["sfx"].setdefault(nm, {
                            "def": sfx_resolved(d), "bank": proj.get("name") or pid,
                            "projectId": pid, "commitId": head.get("id") or ""})
                    # (2026.12.17-2) the sfx groups, same as the fx ones
                    # above: a model event's sfx=<group> is a real cue.
                    for gname, g in (group_payload(doc) or {}).items():
                        out["sfx"].setdefault(gname, {
                            "def": {"kind": "group", "layers": g.get("layers") or [],
                                    "seconds": g.get("seconds") or 0},
                            "bank": proj.get("name") or pid,
                            "projectId": pid, "commitId": head.get("id") or ""})
                except Exception:
                    pass
            elif kind == "vfx":
                try:
                    from studio.vfx2 import has_v2_statements
                    if has_v2_statements(dsl):
                        from studio.vfx2 import parse_bank_v2, spec_json, cue_json
                        v2doc = parse_bank_v2(dsl, "vfx")
                        for nm, sp in (v2doc.effects or {}).items():
                            out["fx2"].setdefault(nm, {
                                "spec": spec_json(sp),
                                "bank": proj.get("name") or pid,
                                "projectId": pid,
                                "commitId": head.get("id") or ""})
                            # (2026.12.19-6) same registration as the cues:
                            # the name resolves at compile time, the stub
                            # is marked v2, the real recipe rides fx2.
                            out["fx"].setdefault(nm, {
                                "def": {"kind": "v2bank", "v2": True,
                                        "count": 1, "life": 0.4},
                                "bank": proj.get("name") or pid,
                                "projectId": pid,
                                "commitId": head.get("id") or ""})
                        for nm, c in (v2doc.cues or {}).items():
                            out["sfx2"].setdefault(nm, {
                                "spec": cue_json(c),
                                "bank": proj.get("name") or pid,
                                "projectId": pid,
                                "commitId": head.get("id") or ""})
                except Exception:
                    pass
                try:
                    from studio.vfxbank import parse_vfxbank, group_payload
                    from designbridge import fx_resolved
                    doc = parse_vfxbank(dsl)
                    for nm, d in (doc.fx or {}).items():
                        out["fx"].setdefault(nm, {
                            "def": fx_resolved(d), "bank": proj.get("name") or pid,
                            "projectId": pid, "commitId": head.get("id") or ""})
                    # (2026.12.17-2) GROUPS ARE CUES TOO. A model event may
                    # fire a bank's compound group by name ("events fire
                    # group names with fx=/sfx= like any other cue") - the
                    # index has to carry them or the reference is an error.
                    # The def is the group's own payload: kind=group with
                    # the layers resolved (delay included), so the runtime
                    # fires one cue and the milliseconds do the rest.
                    for gname, g in (group_payload(doc) or {}).items():
                        out["fx"].setdefault(gname, {
                            "def": {"kind": "group", "layers": g.get("layers") or [],
                                    "seconds": g.get("seconds") or 0},
                            "bank": proj.get("name") or pid,
                            "projectId": pid, "commitId": head.get("id") or ""})
                except Exception:
                    pass
            elif kind in ("model", "prop", "flora", "structure"):
                out["models"].append({"name": proj.get("name") or pid,
                                      "projectId": pid,
                                      "commitId": head.get("id") or ""})
        if len(memo) > 4:          # a few generations back is plenty; the
            memo.clear()           # bump already emptied the live caches
        if not mid_write:
            memo[gen] = {"fx": dict(out["fx"]), "sfx": dict(out["sfx"]),
                         "fx2": dict(out["fx2"]), "sfx2": dict(out["sfx2"]),
                         "models": list(out["models"])}
        return out

    def _library_compile_map(self) -> dict:
        """The flat {fx, sfx} def map compile_source wants."""
        libs = self.library_bank_defs()
        return {"fx": {n: v["def"] for n, v in libs["fx"].items()},
                "sfx": {n: v["def"] for n, v in libs["sfx"].items()}}

    # ------------------------------------------------------------------
    # Texture groups
    # ------------------------------------------------------------------
    def _ensure_texgroups_table(self):
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS texgroups (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    group_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """)

    def list_texgroups(self) -> list:
        """Every saved group: {id, name, textures, source, at}."""
        self._ensure_texgroups_table()
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, name, group_json, updated_at FROM texgroups"
                " ORDER BY name COLLATE NOCASE").fetchall()
        out = []
        known = set()
        for r in rows:
            try:
                g = json.loads(r["group_json"] or "{}")
            except Exception:
                g = {}
            entry = {
                "id": r["id"], "name": r["name"],
                "textures": [str(t) for t in (g.get("textures") or []) if t][:200],
                "source": str(g.get("source") or "manual"),
                "at": r["updated_at"],
            }
            # Two groups with the same name is a confusion, not a feature;
            # the first (alpha) wins and the rest are shadowed.
            if entry["name"] in known:
                continue
            known.add(entry["name"])
            out.append(entry)
        return out

    def save_texgroup(self, payload: dict) -> dict:
        """Create or update one group by name.

        payload: {name, textures: [names], source?, id?}. An explicit id
        updates that row; a name that already exists updates in place -
        SAVE means save, not duplicate.
        """
        self._ensure_texgroups_table()
        name = str(payload.get("name") or "").strip()[:48]
        if not name:
            raise ValueError("A group needs a name.")
        textures = []
        seen = set()
        for t in (payload.get("textures") or []):
            t = str(t or "").strip()[:48]
            if t and t not in seen:
                seen.add(t)
                textures.append(t)
        gid = (payload.get("id") or "").strip()
        source = str(payload.get("source") or "manual")[:24]
        doc = json.dumps({"textures": textures, "source": source})
        with self._connect() as conn:
            if not gid:
                row = conn.execute(
                    "SELECT id FROM texgroups WHERE name=?", (name,)).fetchone()
                gid = row["id"] if row else "tg_" + uuid.uuid4().hex[:8]
            old = conn.execute(
                "SELECT created_at FROM texgroups WHERE id=?", (gid,)).fetchone()
            conn.execute(
                "INSERT INTO texgroups (id, name, group_json, created_at, updated_at)"
                " VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET"
                " name=excluded.name, group_json=excluded.group_json,"
                " updated_at=excluded.updated_at",
                (gid, name, doc,
                 (old["created_at"] if old else _now()) or _now(), _now()))
        # (2026.12.17-1) captured + reversible: the previous group (or its
        # absence) rides the undo op.
        prev_row = self.capture_row("texgroups", "id", gid)
        self.record_action(
            "texgroup", f"texture group '{name}' saved ({len(textures)} texture(s))",
            undo=self.restore_row_op("texgroups", prev_row)
                if prev_row else self.delete_row_op("texgroups", "id", gid),
            redo={"op": "restore_row", "table": "texgroups",
                  "row": {"id": gid, "name": name, "group_json": doc,
                          "created_at": (old["created_at"] if old else _now()) or _now(),
                          "updated_at": _now()}},
            meta={"group": name, "textures": textures})
        return {"ok": True, "id": gid, "groups": self.list_texgroups()}

    def delete_texgroup(self, payload: dict) -> dict:
        self._ensure_texgroups_table()
        # (2026.12.17-1) captured + reversible.
        key = (payload.get("id") or "").strip() or (payload.get("name") or "").strip()
        prev_row = self.capture_row("texgroups", "id", key) \
            or self.capture_row("texgroups", "name", key)
        with self._connect() as conn:
            conn.execute("DELETE FROM texgroups WHERE id=? OR name=?",
                         ((payload.get("id") or "").strip(),
                          (payload.get("name") or "").strip()))
        self.record_action(
            "texgroup", f"texture group '{(prev_row.get('name') or key)}' deleted",
            undo=self.restore_row_op("texgroups", prev_row) if prev_row else None,
            redo=self.delete_row_op("texgroups", "id",
                                    prev_row.get("id") if prev_row else key),
            meta={"group": key})
        return {"ok": True, "groups": self.list_texgroups()}

    # ------------------------------------------------------------------
    # The error overview
    # ------------------------------------------------------------------
    def error_overview(self) -> dict:
        """Every failing head revision, counted at every scope.

        Returns the studio total, per-folder rows (folders with at least
        one failing asset), and the asset rows themselves - the same
        error counts the repair prompt is built from, so the badge, the
        panel and the round can never disagree.
        """
        broken = []
        try:
            boot = self.get_bootstrap_state()
            projects = boot.get("projects") or {}
        except Exception:
            projects = {}
        for pid, p in projects.items():
            # The slim bootstrap carries the head commit of the active
            # branch; that is exactly what "is this asset broken" means.
            head = None
            hid = p.get("headCommitId")
            for c in (p.get("commits") or []):
                if hid and c.get("id") == hid:
                    head = c
                    break
                head = head or c
            if not head:
                continue
            if (head.get("status") or "PASS") == "PASS" and not head.get("errors"):
                continue
            try:
                errs = int(head.get("errors") or 1)
            except (TypeError, ValueError):
                errs = 1
            broken.append({
                "id": pid, "name": p.get("name") or pid,
                "folder": (p.get("folder") or "").strip("/"),
                "track": p.get("track") or "auto",
                "tag": head.get("tag") or "",
                "errors": errs,
            })
        broken.sort(key=lambda b: (-b["errors"], (b["folder"] or ""), b["name"].lower()))

        folders = {}
        for b in broken:
            key = b["folder"] or "(unfiled)"
            row = folders.setdefault(key, {"folder": key, "assets": 0, "errors": 0})
            row["assets"] += 1
            row["errors"] += b["errors"]
        return {
            "ok": True,
            "total": sum(b["errors"] for b in broken),
            "assets": broken,
            "folders": sorted(folders.values(),
                              key=lambda r: (-r["errors"], r["folder"])),
            # (2026.12.23-9) THE SCENE ROLLUP. "the ai should be able to
            # see the groupings of the errors from which scene" - the same
            # broken rows, folded by the SCENE each asset is placed in, so
            # a repair round can be aimed at "the boss arena" instead of
            # "every folder that happens to contribute to it". An asset no
            # scene placed lands in (not in any scene) - it is never
            # silently dropped from the picture.
            "scenes": self._scenes_error_rollup(broken),
        }

    def _scenes_error_rollup(self, broken: list) -> list:
        """Broken rows folded by scene membership, worst scene first."""
        try:
            scenes = self.list_scenes() or []
        except Exception:
            scenes = []
        rows, placed = [], set()
        for sc in scenes:
            # A scene item is {"asset": <project id>, "pos", ...} - the
            # id is the join key; the name is only a stale-cache fallback.
            ids, names = set(), set()
            for it in (sc.get("items") or []):
                if not isinstance(it, dict):
                    continue
                pid = str(it.get("asset") or "").strip()
                if pid:
                    ids.add(pid)
                nm = str(it.get("name") or "").strip()
                if nm:
                    names.add(nm.lower())
            hit = [b for b in broken
                   if b.get("id") in ids
                   or str(b.get("name") or "").strip().lower() in names]
            if not hit:
                continue
            for b in hit:
                placed.add(b.get("id"))
            rows.append({
                "scene": sc.get("name") or sc.get("id") or "(unnamed scene)",
                "assets": len(hit),
                "errors": sum(int(b.get("errors") or 1) for b in hit),
                "names": [b.get("name") for b in hit][:24],
            })
        stray = [b for b in broken if b.get("id") not in placed]
        if stray:
            rows.append({
                "scene": "(not in any scene)",
                "assets": len(stray),
                "errors": sum(int(b.get("errors") or 1) for b in stray),
                "names": [b.get("name") for b in stray][:24],
            })
        rows.sort(key=lambda r: (-r["errors"], str(r["scene"]).lower()))
        return rows
