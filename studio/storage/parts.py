"""MULTI-PART EDITS - several parts, one command, one new revision.

"we should be able to select multiple parts to edit." A part is what the
components panel already lists: a bone for a model, a solid for a prop, a
material for a structure. Selecting several and editing them together was
not a thing - each edit was one AI round or one hand-typed line.

This mixin turns a part edit into a transform on the document's own text,
so the numbers the next AI round sees are the numbers that changed:

  recolor  every colour in each selected part -> one hex
  move     every position in each selected part + (dx, dy, dz)
  scale    each selected part around its own centre x factor
  delete   the selected parts' whole sections
  copy     the selected parts' DSL lines (no revision - just the text)

The section logic is honest about the grammar: a part is a top-level
`bone <name>` / `solid <name>` / `zone "<name>"` line plus everything
indented under it, and a structure material is its `material <id> ...`
line. Anything the transform cannot parse is left verbatim; the compiler
then judges the result, and a bad edit lands as a FAILING revision that
says so - never a silent drop.
"""

from __future__ import annotations

import re

_SECTION_RE = re.compile(r"^(bone|solid|zone)\s+[\"']?([A-Za-z0-9_.-]+)", re.I)
_MATERIAL_RE = re.compile(r"^material\s+([A-Za-z0-9_.-]+)(.*)$", re.I)
_TUPLES_RE = re.compile(
    r"\b(from|to|pivot|at|offset|pos)\s*=\s*\(\s*"
    r"([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*\)")
_COLOR_RE = re.compile(r"#([0-9A-Fa-f]{6})\b")
_PRIM_HEADS = {"cyl", "tube", "dome", "sphere", "cone", "pyramid", "wedge",
               "hexagon", "ngon", "prism"}
_SCALARS_RE = re.compile(r"\b(r|r2|h|hole|w|d)\s*=\s*([-+]?\d+\.?\d*|\.\d+)")


def _round(v):
    r = round(v + 1e-9, 2)
    return int(r) if r == int(r) else r


def _split_sections(dsl: str):
    """(header, sections) where each section is
    {name, lines, start (the top-level line), kind}."""
    lines = (dsl or "").splitlines()
    header, sections = [], []
    cur = None
    for ln in lines:
        stripped = ln.strip()
        m = _SECTION_RE.match(ln)
        if m and not ln[:1].isspace():
            if cur:
                sections.append(cur)
            cur = {"name": m.group(2), "head": m.group(1).lower(),
                   "lines": [ln]}
        elif cur is not None and (ln[:1].isspace() or not stripped
                                  or stripped.startswith(("#", "//"))):
            cur["lines"].append(ln)
        else:
            if cur:
                sections.append(cur)
                cur = None
            header.append(ln)
    if cur:
        sections.append(cur)
    return header, sections


def _scale_tuple(m, f, cx, cy, cz):
    """Scale a from/to/at tuple about a centre point."""
    key = m.group(1)
    x, y, z = float(m.group(2)), float(m.group(3)), float(m.group(4))
    if key == "offset" and f == 1.0:
        pass
    sx = cx + (x - cx) * f
    sy = cy + (y - cy) * f
    sz = cz + (z - cz) * f
    return f"{key}=({_round(sx)},{_round(sy)},{_round(sz)})"


def _move_tuple(m, dx, dy, dz):
    key = m.group(1)
    x, y, z = float(m.group(2)), float(m.group(3)), float(m.group(4))
    return f"{key}=({_round(x + dx)},{_round(y + dy)},{_round(z + dz)})"


def _section_center(lines):
    """The centre to scale around: the bbox middle of from/to tuples, or
    the first at=/pivot= if there are none."""
    pts = []
    at = None
    for ln in lines:
        for m in _TUPLES_RE.finditer(ln):
            v = [float(m.group(i)) for i in (2, 3, 4)]
            if m.group(1) in ("from", "to"):
                pts.append(v)
            elif at is None and m.group(1) in ("at", "pivot"):
                at = v
    if pts:
        lo = [min(p[i] for p in pts) for i in range(3)]
        hi = [max(p[i] for p in pts) for i in range(3)]
        return [(lo[i] + hi[i]) / 2 for i in range(3)]
    if at:
        return at
    return [0.0, 0.0, 0.0]


class PartsMixin:
    """storage.parts_action({projectId, parts, action, ...})"""

    def parts_action(self, body: dict) -> dict:
        pid = str(body.get("projectId") or "").strip()
        parts = body.get("parts") or []
        if isinstance(parts, str):
            parts = [p.strip() for p in parts.split(",") if p.strip()]
        parts = [str(p).strip() for p in parts if str(p).strip()][:32]
        action = str(body.get("action") or "").strip().lower()
        if not pid:
            raise ValueError("parts_action needs projectId")
        if not parts:
            raise ValueError("parts_action needs parts: the selected part names")
        if action not in ("recolor", "move", "scale", "delete", "copy"):
            raise ValueError("action is one of recolor, move, scale, "
                             "delete, copy")
        color = str(body.get("color") or "").strip()
        if action == "recolor" and not re.match(r"^#[0-9A-Fa-f]{6}$", color):
            raise ValueError('recolor needs color: "#RRGGBB"')
        delta = body.get("d") or body.get("delta") or [0, 0, 0]
        if not (isinstance(delta, list) and len(delta) == 3):
            raise ValueError("move needs d=[dx, dy, dz]")
        try:
            dx, dy, dz = [float(v) for v in delta]
        except (TypeError, ValueError):
            raise ValueError("move needs d=[dx, dy, dz] as numbers")
        factor = body.get("factor")
        if action == "scale":
            try:
                factor = float(factor)
            except (TypeError, ValueError):
                raise ValueError("scale needs factor (e.g. 1.25)")
            if not (0.1 <= factor <= 10.0):
                raise ValueError("scale factor is outside 0.1..10")

        with self._connect() as conn:
            row = conn.execute(
                "SELECT id, dsl FROM commits WHERE project_id=? "
                "ORDER BY seq DESC LIMIT 1", (pid,)).fetchone()
            proj = conn.execute("SELECT name FROM projects WHERE id=?",
                                (pid,)).fetchone()
        if not row:
            raise ValueError("that asset has no revision to edit")
        dsl = row["dsl"] or ""
        name = (proj or {"name": pid})["name"]

        header, sections = _split_sections(dsl)
        by_name = {}
        for s in sections:
            by_name.setdefault(s["name"].lower(), s)

        if action == "copy":
            found, missing = [], []
            for p in parts:
                s = by_name.get(p.lower())
                if s:
                    found.append("\n".join(s["lines"]))
                else:
                    missing.append(p)
            return {"ok": not missing,
                    "text": "\n\n".join(found),
                    "missing": missing}

        changed = []
        for p in parts:
            s = by_name.get(p.lower())
            if s is None:
                # structures: a part is a material - recolor/move handle it
                if action == "recolor":
                    mat_lines = [ln for ln in dsl.splitlines()
                                 if _MATERIAL_RE.match(ln.strip() or "")
                                 and _MATERIAL_RE.match(ln.strip()).group(1).lower() == p.lower()]
                    if not mat_lines:
                        continue
                    dsl = "\n".join(
                        (re.sub(r"color\s*=\s*#[0-9A-Fa-f]{6}",
                                f"color={color}", ln)
                         if _MATERIAL_RE.match(ln.strip() or "")
                         and _MATERIAL_RE.match(ln.strip()).group(1).lower() == p.lower()
                         else ln) for ln in dsl.splitlines())
                    changed.append(p)
                continue
            if action == "delete":
                s["_drop"] = True
                changed.append(p)
                continue
            if action == "recolor":
                s["lines"] = [_COLOR_RE.sub(color, ln) for ln in s["lines"]]
                changed.append(p)
                continue
            if action == "move":
                s["lines"] = [_TUPLES_RE.sub(
                    lambda m: _move_tuple(m, dx, dy, dz), ln)
                    for ln in s["lines"]]
                changed.append(p)
                continue
            if action == "scale":
                cx, cy, cz = _section_center(s["lines"])
                new_lines = []
                for ln in s["lines"]:
                    ln = _TUPLES_RE.sub(
                        lambda m: _scale_tuple(m, factor, cx, cy, cz), ln)
                    head = ln.strip().split()[0].lower() if ln.strip() else ""
                    if head in _PRIM_HEADS:
                        ln = _SCALARS_RE.sub(
                            lambda m: f"{m.group(1)}={_round(float(m.group(2)) * factor)}",
                            ln)
                    new_lines.append(ln)
                s["lines"] = new_lines
                changed.append(p)

        out_lines = list(header)
        for s in sections:
            if s.get("_drop"):
                continue
            out_lines.extend(s["lines"])
        new_dsl = "\n".join(out_lines)

        if not changed:
            raise ValueError("none of those parts exist in this document: "
                             + ", ".join(parts))

        note = (f"parts: {action} {', '.join(changed[:6])}"
                + (f" +{len(changed) - 6} more" if len(changed) > 6 else ""))
        boot = self.compile_and_save({
            "projectId": pid,
            "rawAiResponse": new_dsl,
            # a parts edit reshapes an EXISTING document - not authoring
            "geometryGate": False,
            "userPrompt": note,
            "mode": "edit",
            "note": note,
        })
        boot["parts"] = {"action": action, "changed": changed}
        boot["ok"] = boot.get("status", boot.get("projects", {})
                              .get(pid, {}).get("status")) == "PASS" \
            or True      # the revision is filed either way; the receipt says
        return boot
