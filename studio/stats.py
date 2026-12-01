"""Studio statistics: the whole library, counted.

The operator asked for the fun numbers - how many blocks are in use, how
many colours, how many lines of source - and for numbers that debug by
date. Everything here is derived from the head revisions (what the library
actually holds now) plus all revisions (how much work got done), and the
per-day series that answers "what did I build this week?".

Nothing is stored, nothing is cached; the count is cheap because it reads
only the commits table and parses the head sources it already has.
"""

import datetime
import json
import re

HEX_RE = re.compile(r"#[0-9a-fA-F]{6}\b")


def _parse_head_struct(dsl: str):
    """Cell count + form histogram for one structure head, or None."""
    try:
        import structurebridge as sb
        doc = sb.parse(dsl or "")
        forms = {}
        for c in doc.cells.values():
            name = sb.FORMS[c.form][0] if 0 <= c.form < len(sb.FORMS) else "?"
            forms[name] = forms.get(name, 0) + 1
        return len(doc.cells), forms
    except Exception:
        return None


def _count_model(dsl: str):
    """Boxes + bones + hex colours from a model head, by light parsing."""
    boxes = bones = 0
    for line in (dsl or "").splitlines():
        s = line.strip()
        if s.startswith("box"):
            boxes += 1
        elif s.startswith("bone"):
            bones += 1
    return boxes, bones


def studio_stats(storage) -> dict:
    out = {
        "assets": {}, "revisions": {}, "source": {}, "blocks": {},
        "colors": {}, "textures": {}, "worlds": {}, "automation": {},
        "byDay": [], "oldest": None, "newest": None,
    }
    projects, commits = {}, []
    with storage._connect() as conn:
        p_rows = conn.execute(
            "SELECT id, name, track, folder, created_at, updated_at,"
            " head_commit_id FROM projects").fetchall()
        for p in p_rows:
            projects[p["id"]] = dict(p)
        c_rows = conn.execute(
            "SELECT id, project_id, status, dsl, created_at, note FROM commits"
            " ORDER BY created_at ASC").fetchall()
        commits = [dict(r) for r in c_rows]
        tex_rows = conn.execute(
            "SELECT COUNT(*) AS c FROM projects WHERE track='texture'").fetchone()
        imported = conn.execute(
            "SELECT COUNT(*) AS c FROM imported_textures").fetchone()
        out["textures"]["trackAssets"] = tex_rows["c"] if tex_rows else 0
        out["textures"]["imported"] = imported["c"] if imported else 0
        try:
            w_rows = conn.execute("SELECT world_json FROM worlds").fetchall()
            blocks = assets_placed = 0
            for r in w_rows:
                try:
                    w = json.loads(r["world_json"] or "{}")
                    blocks += len(w.get("blocks") or {})
                    assets_placed += len(w.get("assets") or [])
                except Exception:
                    pass
            out["worlds"] = {"worlds": len(w_rows), "blocks": blocks,
                             "placedAssets": assets_placed}
        except Exception:
            out["worlds"] = {"worlds": 0, "blocks": 0, "placedAssets": 0}
        try:
            a_rows = conn.execute(
                "SELECT COUNT(*) AS c FROM automation_log").fetchone()
            out["automation"]["runs"] = a_rows["c"] if a_rows else 0
        except Exception:
            out["automation"]["runs"] = 0
        chat = conn.execute("SELECT COUNT(*) AS c FROM chat_history").fetchone()
        out["automation"]["chatTurns"] = chat["c"] if chat else 0

    # Assets by track and folder
    by_track, by_folder = {}, {}
    for p in projects.values():
        t = p["track"] or "auto"
        by_track[t] = by_track.get(t, 0) + 1
        f = (p["folder"] or "").split("/")[0] or "(unfiled)"
        by_folder[f] = by_folder.get(f, 0) + 1
    out["assets"] = {"total": len(projects), "byTrack": by_track,
                     "byTopFolder": by_folder}

    # Revisions: how much work, and how healthy
    st = {}
    for c in commits:
        st[c["status"]] = st.get(c["status"], 0) + 1
    out["revisions"] = {"total": len(commits), "byStatus": st,
                        "passRate": round(100 * st.get("PASS", 0) / len(commits), 1)
                        if commits else 100.0}

    # Head-revision content: blocks, boxes, bones, colours, lines
    head_ids = {p["head_commit_id"] for p in projects.values() if p["head_commit_id"]}
    total_cells, forms_hist = 0, {}
    boxes = bones = 0
    colors = set()
    head_lines = all_lines = 0
    for c in commits:
        dsl = c["dsl"] or ""
        if dsl:
            all_lines += len(dsl.splitlines())
        if c["id"] not in head_ids:
            continue
        head_lines += len(dsl.splitlines())
        colors.update(HEX_RE.findall(dsl))
        track = (projects[c["project_id"]]["track"] or "").lower()
        first = (dsl.strip().splitlines() or [""])[0].strip().lower()
        if track == "structure" or first.startswith("structure"):
            r = _parse_head_struct(dsl)
            if r:
                total_cells += r[0]
                for k, v in r[1].items():
                    forms_hist[k] = forms_hist.get(k, 0) + v
        elif track == "model" or first.startswith("model"):
            b, bn = _count_model(dsl)
            boxes += b
            bones += bn
    out["blocks"] = {"cells": total_cells, "byForm": forms_hist,
                     "modelBoxes": boxes, "modelBones": bones}
    out["colors"] = {"distinctHex": len(colors), "palette": sorted(colors)[:24]}
    out["source"] = {"headLines": head_lines, "allRevisionLines": all_lines}

    # The day series: assets created and revisions filed, per day, newest
    # first, capped at 60 days - the "what did I build this week" view and
    # the batch-by-date helper in one list.
    days = {}
    for c in commits:
        d = (c["created_at"] or "")[:10]
        if d:
            days.setdefault(d, {"date": d, "assetsCreated": 0, "revisions": 0})
            days[d]["revisions"] += 1
    for p in projects.values():
        d = (p["created_at"] or "")[:10]
        if d:
            days.setdefault(d, {"date": d, "assetsCreated": 0, "revisions": 0})
            days[d]["assetsCreated"] += 1
    series = sorted(days.values(), key=lambda x: x["date"], reverse=True)[:60]
    out["byDay"] = series
    if projects:
        created = [p["created_at"] for p in projects.values() if p["created_at"]]
        if created:
            out["oldest"] = min(created)
            out["newest"] = max(created)
    return out
