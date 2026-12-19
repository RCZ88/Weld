"""(2026.12.19-5) THE SHARED READ CONTRACT + THE HARD TASK SCOPE.

Two things every plan read op speaks, in one module so they cannot drift:

  READ SPEC  - one vocabulary for every read (find, query, inspect, size,
               errors, validate, lint, context):
                 view:      "names" | "summary" | "meta" | "full"
                 fields:    ["name", "folder", ...] allowlist on top of view
                 limit/offset/next/max_chars on every list
               "names" is a bare string array (the cheapest page); "summary"
               adds track/folder/status/bounds and issue counts; "meta" adds
               slots, clips, refs; "full" adds the raw DSL source.

  TASK SCOPE - the plan-header fence the operator asked for:
                 "task_scope": {"folders": [...], "assets": [...],
                                "tracks": [...], "include_textures": false}
               Read ops stay INSIDE it unless a step says unscoped:true (or
               scope:"studio"); writes outside it are REFUSED. The legacy
               scopeFolder string still works and folds into the same shape.
"""

from __future__ import annotations

# ---------------------------------------------------------------- views

VIEW_NAMES = ("names", "summary", "meta", "full")

# What each view level carries, in order (each adds to the previous).
_VIEW_FIELDS = {
    "names":   ["name"],
    "summary": ["name", "track", "folder", "status", "head", "bounds",
                "errors", "issues"],
    "meta":    ["name", "track", "folder", "status", "head", "bounds",
                "errors", "issues", "slots", "clips", "updated", "refs"],
    "full":    ["name", "track", "folder", "status", "head", "bounds",
                "errors", "issues", "slots", "clips", "updated", "refs",
                "source", "sourceChars"],
}


class ReadSpec:
    """One step's read request, normalized from whatever the plan sent."""

    __slots__ = ("view", "fields", "limit", "offset", "max_chars",
                 "names_only", "detail")

    def __init__(self, view="summary", fields=None, limit=40, offset=0,
                 max_chars=6000, names_only=None, detail=None):
        self.view = view if view in VIEW_NAMES else "summary"
        self.fields = [str(f) for f in fields] if isinstance(fields, list) \
            and fields else None
        self.limit = limit
        self.offset = max(0, offset)
        self.max_chars = max_chars
        self.names_only = names_only
        self.detail = detail

    # ---- construction ------------------------------------------------
    @classmethod
    def from_step(cls, step: dict, default_view="summary",
                  default_limit=40, default_max_chars=6000):
        step = step or {}
        view = str(step.get("view") or "").strip().lower()
        # legacy aliases so old plans keep meaning the same thing
        if not view:
            if step.get("names_only") or step.get("namesOnly"):
                view = "names"
            elif step.get("detail"):
                view = "meta"
            else:
                view = default_view
        if view in ("bare",):
            view = "names"
        if view in ("rows", "slots"):
            view = "meta"
        if view in ("source", "dsl"):
            view = "full"
        try:
            limit = int(step.get("limit") or default_limit)
        except (TypeError, ValueError):
            limit = default_limit
        try:
            offset = int(step.get("offset") or 0)
        except (TypeError, ValueError):
            offset = 0
        try:
            mc = int(step.get("max_chars") or default_max_chars)
        except (TypeError, ValueError):
            mc = default_max_chars
        fields = step.get("fields")
        return cls(view=view, fields=fields, limit=max(1, min(500, limit)),
                   offset=offset, max_chars=max(500, min(200000, mc)),
                   names_only=bool(step.get("names_only") or step.get("namesOnly")),
                   detail=bool(step.get("detail")))

    # ---- use ----------------------------------------------------------
    def fields_for(self):
        """The effective field set: the view's ladder, narrowed by fields."""
        base = list(_VIEW_FIELDS[self.view])
        if self.fields:
            keep = [f for f in self.fields if f in base]
            if keep:                       # an unknown field never widens
                return keep
        return base

    def page(self, rows):
        """(page, next, truncated) for a full row list, plus the char cap.

        `next` is a ready-made follow-up object carrying this spec's keys
        so the AI can paste it as the next step. `truncated` is True when
        the page was cut by the LIMIT (not by the end of the list).
        """
        total = len(rows)
        start = min(self.offset, total)
        end = min(start + self.limit, total)
        page = rows[start:end]
        next_ = None
        if end < total:
            next_ = {"limit": self.limit, "offset": end,
                     "view": self.view}
            if self.fields:
                next_["fields"] = self.fields
        return page, next_, (end < total)


def clamp_chars(rows, spec: ReadSpec, row_chars):
    """Apply the max_chars budget: row-by-row until the cap, then stop and
    report what was held back - never a silent cut mid-row."""
    out, used, held = [], 0, 0
    for r in rows:
        n = row_chars(r)
        if used + n <= spec.max_chars:
            out.append(r)
            used += n
        else:
            held += 1
    return out, used, held


# ---------------------------------------------------------------- scope

class TaskScope:
    """The hard fence a plan declares once, in its header.

    Sources, in precedence order (all fold into one shape):
      task_scope object   {"folders": [...], "assets": [...],
                           "tracks": [...], "include_textures": bool}
      scopeFolder string  (the 2026.12.19-4 form) -> folders=[that]
      scope object        {"folder": "..."} -> folders

    Enforcement is answered by three questions, never by the caller
    remembering to check:
      allows_read(step)   -> (folder_to_read, "")   a read stays inside
      write_refusal(step) -> "" | "REFUSED (scope): ..." for mutations
      prompt_textures()   -> False when include_textures is false
    """

    def __init__(self, folders=None, assets=None, tracks=None,
                 include_textures=None, note="", unscoped_ok=False,
                 raw=None):
        self.folders = [str(f).strip().strip("/") for f in (folders or []) if str(f).strip().strip("/")]
        self.assets = [str(a).strip() for a in (assets or []) if str(a).strip()]
        self.tracks = {str(t).strip().lower() for t in (tracks or [])
                       if str(t).strip()}
        # None = "not declared - decide by track need"; False/False declared.
        self.include_textures = include_textures
        self.note = str(note or "")
        # an operator may declare the whole studio in scope explicitly
        self.unscoped_ok = bool(unscoped_ok)
        self.raw = raw or {}

    # ---- construction ------------------------------------------------
    @classmethod
    def from_plan(cls, plan: dict, payload: dict = None):
        plan = plan or {}
        payload = payload or {}
        ts = plan.get("task_scope") or plan.get("taskScope")
        folders, assets, tracks = [], [], []
        include_textures = None
        note, unscoped_ok = "", False
        if isinstance(ts, dict):
            folders = ts.get("folders") or ts.get("folder") or []
            if isinstance(folders, str):
                folders = [folders]
            assets = ts.get("assets") or ts.get("allow") or []
            if isinstance(assets, str):
                assets = [a for a in (x.strip() for x in assets.split(",")) if a]
            tracks = ts.get("tracks") or ts.get("track") or []
            if isinstance(tracks, str):
                tracks = [t for t in (x.strip() for x in tracks.split(",")) if x]
            if "include_textures" in ts:
                include_textures = bool(ts["include_textures"])
            note = str(ts.get("note") or "")
            unscoped_ok = bool(ts.get("unscoped_ok") or ts.get("studio_wide"))
            raw = ts
        elif ts:
            # a bare string: treat as one folder
            folders, raw = [str(ts)], {"folder": str(ts)}
        else:
            raw = {}
            for key in ("scopeFolder", "scopePath", "folderScope"):
                if str(plan.get(key) or "").strip():
                    folders = [str(plan.get(key)).strip()]
                    raw = {"folder": folders[0]}
                    break
            if not folders and isinstance(plan.get("scope"), dict) \
                    and str(plan["scope"].get("folder") or "").strip():
                folders = [str(plan["scope"]["folder"]).strip()]
                raw = plan["scope"]
        # the operator's session pick beats the plan's declaration
        opf = str(payload.get("scopeFolder") or "").strip()
        if opf and opf.strip("/") not in [f.lower() for f in folders]:
            folders = [opf.strip("/")]
            note = (note + " " if note else "") + \
                "(operator's session fence wins over the plan's declaration)"
        return cls(folders=folders, assets=assets, tracks=tracks,
                   include_textures=include_textures, note=note,
                   unscoped_ok=unscoped_ok, raw=raw)

    # ---- questions -----------------------------------------------------
    @property
    def active(self) -> bool:
        """A fence exists at all (anything to enforce)."""
        return bool(self.folders or self.assets or self.tracks
                    or self.include_textures is not None)

    @property
    def label(self) -> str:
        if self.folders:
            return " / ".join(self.folders) + ("/" if len(self.folders) == 1 else "")
        if self.assets:
            return f"{len(self.assets)} named asset(s)"
        if self.tracks:
            return "tracks " + ", ".join(sorted(self.tracks))
        return ""

    def _in_a_folder(self, folder: str) -> bool:
        f = str(folder or "").strip().strip("/").lower()
        if not f:
            return False        # unfiled is only inside when a name allows it
        for s in self.folders:
            sl = s.lower()
            if f == sl or f.startswith(sl + "/"):
                return True
        return False

    def _asset_ok(self, name, folder, track) -> bool:
        if self.assets and str(name or "").strip().lower() in \
                {a.lower() for a in self.assets}:
            return True
        if self.folders and self._in_a_folder(folder):
            return True
        if not self.folders and not self.assets:
            return True         # no asset fence declared
        return False

    def read_folder(self, step: dict):
        """The folder a read op should scan: the step's own, the fence's,
        or "" (whole studio) when the step explicitly opted out."""
        step = step or {}
        if str(step.get("scope") or "") == "studio" or step.get("unscoped") \
                or str(step.get("unscoped") or "").lower() == "true":
            return ""           # explicitly studio-wide, allowed
        own = str(step.get("folder") or "").strip().rstrip("/")
        if own:
            return own
        if self.folders:
            return self.folders[0]
        return ""

    def read_ok(self, step: dict, name, folder, track) -> bool:
        """May this one asset appear in this read's result?"""
        step = step or {}
        if str(step.get("scope") or "") == "studio" or step.get("unscoped"):
            return True
        if self.tracks and track and str(track).lower() not in ("", "auto"):
            if str(track).lower() not in self.tracks and not self._asset_ok(name, folder, track):
                return False
        if self.tracks and (not track or str(track).lower() in ("", "auto")):
            # auto tracks pass the track fence only when named
            if not self._asset_ok(name, folder, track):
                return False
        return self._asset_ok(name, folder, track)

    def write_refusal(self, op: str, name, folder, track) -> str:
        """'' when the write may proceed, else the refusal row text."""
        if self._asset_ok(name, folder, track):
            return ""
        if not self.active:
            return ""
        where = f"'{folder}'" if folder else "(root/unfiled)"
        return (f"REFUSED (task scope): {op} names '{name}' in {where}, "
                f"outside this plan's task scope "
                f"({self.label or 'no folders declared'}) - widen the "
                f"task_scope header or file the asset into it first")

    def prompt_textures(self) -> bool:
        """Do prompt/context sections mention textures at all?"""
        if self.include_textures is not None:
            return self.include_textures
        if self.tracks:
            return bool(self.tracks & {"texture", "model", "prop", "structure",
                                       "flora"})
        return True            # no declaration: today's behaviour

    def summary_row(self, total_assets: int, visible: int) -> str:
        txt = f"TASK SCOPE: {self.label or 'whole studio'}"
        if self.folders or self.assets:
            txt += (f" - {visible} of {total_assets} asset(s) in scope; reads"
                    f" stay inside it and writes outside it are REFUSED")
        if self.tracks:
            txt += f"; tracks: {', '.join(sorted(self.tracks))}"
        if self.include_textures is False:
            txt += "; textures are OUT of scope this task (never listed)"
        return txt
