"""db.settings.v1 — the whole settings tree as ONE JSON document.

"why doesnt the setting have a full on connection with the json ai input
output setting for it? wheres the prompt for the ai to configure those? ...
why is not every single section of the settings have the copy prompt and
paste the result? and like one prompt in json output that can set
everything? and like the json should be able to set which setting goes to
which path and stuff like that." (2026.12.5-3)

The answer is one document format, one prompt builder, one applier —
following the studio's standing JSON contract rules (JSON_FORMATS.md §1):
explicit fields over implicit chains, every scope named, no silent drops.

THE FORMAT (db.settings.v1):

    {
      "format": "db.settings.v1",
      "sections": [
        { "section": "styleLock",    "scope": "dir:mobs",
          "value": "Palette: #2d323f base..." },
        { "section": "animLock",     "scope": "dir:mobs",
          "value": { "clips": [{"name": "idle", "desc": "..."}],
                    "notes": "..." } },
        { "section": "slotBindings", "scope": "dir:mobs",
          "value": {"#8A7A5A": "planks_worn"} },
        { "section": "blockshape",   "scope": "global",
          "value": {"on": true} },
        { "section": "targetSize",   "scope": "dir:mobs", "value": "24" },
        { "section": "style",        "scope": "dir:mobs",
          "value": {"complexity": 2, "detail": "medium"} },
        { "section": "exportFormats","scope": "dir:mobs",
          "value": {"model": "json", "texture": "jpg"} },
        { "section": "engine",       "scope": "global",
          "value": {"llmEnabled": true, "provider": "ollama",
                    "model": "...", "endpoint": "...", "autoCompile": true} },
        { "section": "exportMirror", "scope": "global",
          "value": {"dir": "/abs/path", "enabled": true} }
      ]
    }

`scope` is how a setting says WHICH PATH it targets — the studio's standing
scope vocabulary: "global" (the whole studio), "dir:<folder>" (a folder and
everything under it). The applier never invents targets: an unknown section
or a malformed value is REFUSED and reported, and one bad row never blocks
the good ones.
"""

import json
import os
import re

# The sections a settings document may carry, what each means, and which
# scopes accept it. The order is the settings page's own order.
SETTINGS_SECTIONS = {
    "styleLock": {
        "label": "colour palette & art direction",
        "scopes": ["global", "dir:", "prj:"],
        "kind": "text",
        "what": "Standing palette and art direction text, restated on every "
                "prompt for every asset in the scope. A more specific scope "
                "layers on top.",
    },
    "animLock": {
        "label": "animation defaults",
        "scopes": ["global", "dir:", "prj:"],
        "kind": "object",
        "what": "Required clips every model in the scope must carry, each "
                "with a description the AI obeys, plus notes. Judged by the "
                "coverage check and the compile report.",
        "example": {"clips": [{"name": "idle", "desc": "a 2s breathing loop, "
                              "small y-sway, arms still"}],
                    "notes": "combat clips must telegraph 0.25s before impact"},
    },
    "slotBindings": {
        "label": "slot bindings",
        "scopes": ["global", "dir:", "prj:"],
        "kind": "object",
        "what": "Colour -> texture bindings ({\"#RRGGBB\": \"texture_name\"}) "
                "every model and prop in the scope inherits.",
    },
    # (2026.12.15-3) THE TEXTURE SOURCING SCOPE: which folder's textures
    # are offered at all - "so the AI is not going to go blindly with all
    # the textures in different locations." '' is the whole workspace.
    "textureScope": {
        "label": "texture sourcing",
        "scopes": ["global", "dir:", "prj:"],
        "kind": "text",
        "what": "Which folder's textures the prompts and binding pickers "
                "offer for assets in the scope: a folder path (with "
                "everything under it) or \"\" for the whole workspace.",
    },
    "blockshape": {
        "label": "block shape",
        "scopes": ["global", "dir:", "prj:"],
        "kind": "object",
        "what": "Whether new models in the scope are authored as ONE block "
                "shape by default ({\"on\": true|false}).",
    },
    "targetSize": {
        "label": "target size",
        "scopes": ["global", "dir:", "prj:"],
        "kind": "text",
        "what": "The preferred voxel budget for new assets in the scope "
                "(e.g. \"24\").",
    },
    "style": {
        "label": "style budget",
        "scopes": ["global", "dir:", "prj:"],
        "kind": "object",
        "what": "The shape budget (complexity, detail, symmetry, "
                "proportions) new assets in the scope follow.",
    },
    "exportFormats": {
        "label": "export format mapping",
        "scopes": ["global", "dir:", "prj:"],
        "kind": "object",
        "what": "Which file each KIND of asset becomes when exported: "
                "model/prop/texture/structure/flora/sfx/vfx -> format "
                "(json/glb/obj/stl/png/jpg/wav/native).",
        "example": {"model": "json", "texture": "jpg"},
    },
    # (2026.12.18-2) THE BANK POLICIES, FINALLY SETTABLE. vfx_policy and
    # sfx_policy existed in storage since the 2026.12.16-7 round (keys,
    # cleaners, deep-merge resolvers, the audit) but were never wired into
    # the AI round-trip or the SETTINGS page - the operator saw no section
    # for them and the applier actively refused ("unknown section").
    "vfxPolicy": {
        "label": "vfx bank policy",
        "scopes": ["global", "dir:", "prj:"],
        "kind": "object",
        "what": "What VFX banks in the scope must satisfy: required "
                "trigger prefixes (e.g. impact_, step_), the palette "
                "effects may use (#RRGGBB list), the particle ceiling, "
                "and the default showcase/host model every new bank "
                "demonstrates on (optional - a bank without one plays "
                "standalone).",
        "example": {"required_triggers": ["impact_", "step_"],
                    "palette_allow": ["#1CE8FF", "#FFFFFF"],
                    "max_particles_per_fx": 64,
                    "default_showcase_model": "gate_keeper_sentinel"},
    },
    "sfxPolicy": {
        "label": "sfx bank policy",
        "scopes": ["global", "dir:", "prj:"],
        "kind": "object",
        "what": "What sound banks in the scope must satisfy: required "
                "cue prefixes, the gain headroom for regular cues "
                "(lo..hi) with the boom ceiling, the impact duration "
                "ceiling, and the default showcase/host model every new "
                "bank is heard against (optional - a bank without one "
                "plays standalone).",
        "example": {"required_cues": ["hit_", "swing_"],
                    "regular_gain_range": [0.35, 0.7],
                    "boom_max_gain": 0.9,
                    "impact_max_dur": 0.22,
                    "default_showcase_model": "gate_keeper_sentinel"},
    },
    "engine": {
        "label": "engine & LLM relay",
        "scopes": ["global"],
        "kind": "object",
        "what": "The studio-wide direct LLM relay: provider (ollama / "
                "openai / gemini), model name, endpoint URL, auto-compile, "
                "enabled. The API key is never carried in the document.",
    },
    "exportMirror": {
        "label": "export mirror",
        "scopes": ["global"],
        "kind": "object",
        "what": "Every finished export also lands in this folder, same "
                "name ({\"dir\": \"/abs/path\", \"enabled\": true}).",
    },
}

_SCOPED_KEYS = {
    "styleLock": ("_style_lock", "style_lock"),
    "animLock": ("anim_lock",),
    "slotBindings": ("slot_bindings",),
    "textureScope": ("texture_scope",),
    "blockshape": ("blockshape", "block_shape"),
    "targetSize": ("target_size", "targetSize"),
    "style": ("style",),
    "exportFormats": ("export_formats",),
    # (2026.12.18-2) the bank policies join the scoped round-trip
    "vfxPolicy": ("vfx_policy",),
    "sfxPolicy": ("sfx_policy",),
}


def _norm_scope(scope) -> str:
    s = str(scope or "").strip()
    if s in ("global", "*", "studio", ""):
        return "global"
    return s


def _style_lock_rows(storage):
    """Every style lock row (scope + body), straight from the locks table."""
    try:
        return storage.list_locks()
    except Exception:
        return []


def _scope_key_for(section):
    return (_SCOPED_KEYS.get(section) or (None,))[0]


def settings_ai_json(storage, body=None) -> dict:
    """The current settings as ONE db.settings.v1 document.

    `sections` (a list) narrows the document to the named sections — the
    per-section COPY PROMPT on the settings page asks for exactly one
    card's worth. `scopes` narrows it by scope the same way.
    """
    body = body or {}
    want_sections = [str(s).strip() for s in (body.get("sections") or [])
                     if str(s).strip()]
    want_scopes = [_norm_scope(s) for s in (body.get("scopes") or [])
                   if str(s).strip()]

    sections = []
    scoped_rows = {}
    try:
        for r in storage.list_scope_settings():
            scoped_rows[(r.get("scope") or "", r.get("key"))] = r.get("value")
    except Exception:
        pass

    # The scoped sections, every scope that sets one
    for section, key_synonyms in _SCOPED_KEYS.items():
        if want_sections and section not in want_sections:
            continue
        for (scope, key), value in sorted(scoped_rows.items()):
            if key not in key_synonyms:
                continue
            sc = _norm_scope(scope)
            if want_scopes and sc not in want_scopes:
                continue
            sections.append({"section": section, "scope": sc,
                             "value": _plain(value)})
    # The style locks live in their own table: emit one row per scope that
    # actually sets one (including the global one).
    if not want_sections or "styleLock" in want_sections:
        for r in _style_lock_rows(storage):
            sc = _norm_scope(r.get("scope"))
            if want_scopes and sc not in want_scopes:
                continue
            sections.append({"section": "styleLock", "scope": sc,
                             "value": str(r.get("body") or "")})
    # Engine (studio-wide)
    if not want_sections or "engine" in want_sections:
        st = storage.get_settings()
        sections.append({
            "section": "engine", "scope": "global",
            "value": {
                "llmEnabled": bool(st.get("llmEnabled")),
                "provider": str(st.get("llmProvider") or "ollama"),
                "model": str(st.get("llmModel") or ""),
                "endpoint": str(st.get("llmEndpoint") or ""),
                "autoCompile": bool(st.get("llmAutoCompile")),
            }})
    # Export mirror (studio-wide)
    if not want_sections or "exportMirror" in want_sections:
        st = storage.get_settings()
        sections.append({
            "section": "exportMirror", "scope": "global",
            "value": {
                "dir": str(st.get("exportMirrorDir") or ""),
                "enabled": str(st.get("exportMirror") or "1").lower()
                           not in ("0", "false", "off"),
            }})
    return {"ok": True, "format": "db.settings.v1", "sections": sections,
            "doc": {"format": "db.settings.v1", "sections": sections}}


def _plain(v):
    """JSON-safe value (scopes already store clean JSON; be defensive)."""
    if isinstance(v, (dict, list, bool, int, float)) or v is None:
        return v
    s = str(v)
    try:
        return json.loads(s)
    except Exception:
        return s


def settings_ai_prompt(storage, body=None) -> dict:
    """The prompt that asks an AI to propose settings as db.settings.v1.

    Teaches the format ONCE (the shared preamble), states the scope
    vocabulary, shows the CURRENT values of the requested sections, and
    asks for the whole document back. `sections` narrows it to one card's
    worth — the per-section COPY PROMPT — with `focus` carrying the
    operator's own ask.
    """
    body = body or {}
    want = [str(s).strip() for s in (body.get("sections") or []) if str(s).strip()]
    focus = str(body.get("focus") or "").strip()
    if want:
        known = [s for s in want if s in SETTINGS_SECTIONS]
        unknown = [s for s in want if s not in SETTINGS_SECTIONS]
        if unknown:
            raise ValueError("Unknown section(s): " + ", ".join(unknown)
                             + ". The valid ones are: "
                             + ", ".join(SETTINGS_SECTIONS))
    else:
        known = list(SETTINGS_SECTIONS.keys())
    cur = settings_ai_json(storage, {"sections": known})

    P = ["DESIGNBRIDGE STUDIO — SETTINGS AS JSON (db.settings.v1)", ""]
    P.append("You are configuring a voxel game-asset studio. The operator will")
    P.append("paste your answer back into the studio, which validates and")
    P.append("applies it. Answer with ONE fenced ```json block and nothing else.")
    P.append("")
    P.append("THE FORMAT — one document, one section per row:")
    P.append("```json")
    P.append(json.dumps({
        "format": "db.settings.v1",
        "sections": [
            {"section": "<one of: " + ", ".join(SETTINGS_SECTIONS) + ">",
             "scope": "global | dir:<folder>",
             "value": "<that section's value — see WHAT EACH SECTION IS>"},
        ],
    }, indent=2))
    P.append("```")
    P.append("")
    P.append("THE SCOPES — how a setting says WHICH PATH it targets:")
    P.append('  "global"      the whole studio (the default)')
    P.append('  "dir:mobs"    one folder and everything under it')
    P.append("  A more specific scope layers on top of a broader one;")
    P.append("  only emit a section for a scope when that scope should own it.")
    P.append("")
    P.append("WHAT EACH SECTION IS:")
    for name in known:
        meta = SETTINGS_SECTIONS[name]
        P.append(f"  {name} — {meta['label']}: {meta['what']}")
        if meta.get("example") is not None:
            P.append("    example value: " + json.dumps(meta["example"]))
    P.append("")
    P.append("CURRENT VALUES (what is set right now — change what the ask")
    P.append("names, leave the rest out of your answer unless it must move):")
    cur_doc = cur["doc"]
    if cur_doc["sections"]:
        P.append("```json")
        P.append(json.dumps(cur_doc, indent=2))
        P.append("```")
    else:
        P.append("  (nothing is set yet — the studio defaults are in force)")
    if focus:
        P.append("")
        P.append("THE OPERATOR'S ASK:")
        for ln in focus.splitlines():
            P.append("  " + ln)
    P.append("")
    P.append("RULES")
    P.append("  - Emit ONLY the sections the ask needs; an absent section")
    P.append("    means 'leave it as it is', never 'delete it'.")
    P.append("  - To CLEAR a scoped setting, emit it with value null.")
    P.append("  - Colours are #RRGGBB hex. Sizes are voxel counts (16 vox = 1 m).")
    P.append("  - Export formats per track: model json/glb/obj/native,")
    P.append("    prop glb/obj/stl/native, texture png/jpg/native,")
    P.append("    structure json/native, flora json/native, sfx wav/native, vfx json/native.")
    P.append("  - Never invent folders in scopes; use folders from the current")
    P.append("    values, or \"global\".")
    text = "\n".join(P)
    return {"ok": True, "prompt": text, "length": len(text),
            "sections": known}


def _settings_current(storage, section: str, scope: str):
    """The value a section/scope carries RIGHT NOW - the dry-run preview's
    'was' side. Anything unreadable reports as None (unknown), never a
    made-up blank that would fake a diff."""
    try:
        sc = scope if scope != "global" else ""
        if section == "styleLock":
            for row in storage.list_locks():
                if (row.get("scope") or "") == sc:
                    return row.get("body") or ""
            return ""
        key = _scope_key_for(section)
        if key:
            for row in storage.list_scope_settings():
                if (row.get("scope") or "") == sc and row.get("key") == key:
                    return row.get("value")
            return None
        st = storage.get_settings() or {}
        if section == "engine":
            return {"llmEnabled": bool(st.get("llmEnabled")),
                    "autoCompile": bool(st.get("llmAutoCompile")),
                    "provider": st.get("llmProvider") or "ollama",
                    "model": st.get("llmModel") or "",
                    "endpoint": st.get("llmEndpoint") or ""}
        if section == "exportMirror":
            return {"dir": st.get("exportMirrorDir") or "",
                    "enabled": bool(st.get("exportMirror"))}
    except Exception:
        return None
    return None


def settings_ai_apply(storage, body=None) -> dict:
    """Apply a db.settings.v1 document (or a list of section rows).

    Validates every row BEFORE touching anything, applies the good ones,
    and reports every refusal with a reason — one bad row never blocks
    the rest, and nothing is dropped silently.

    `dry_run: true` applies NOTHING: every planned row comes back with
    its current value and whether it would change, so an inline paste
    well can show the operator exactly what "apply" means before it
    happens. This is the preview half of the AI paste integration.
    """
    raw = body.get("doc") if isinstance(body, dict) else body
    if raw is None and isinstance(body, dict):
        raw = body.get("json")
    if raw is None and isinstance(body, dict):
        raw = body.get("sections")
    if isinstance(raw, str):
        # The paste may arrive fenced; the AI contract says one ```json block.
        m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, re.S)
        if m:
            raw = m.group(1)
        try:
            raw = json.loads(raw)
        except Exception as exc:
            raise ValueError("That is not JSON I can read: " + str(exc))
    if isinstance(raw, dict) and isinstance(raw.get("sections"), list):
        rows = raw["sections"]
    elif isinstance(raw, list):
        rows = raw
    else:
        raise ValueError("Expected a db.settings.v1 document: "
                         '{"format": "db.settings.v1", "sections": [...]}.')

    applied, refused = [], []
    # ---- validate pass
    plan = []
    for i, row in enumerate(rows):
        if not isinstance(row, dict):
            refused.append({"index": i, "error": "not an object"})
            continue
        section = str(row.get("section") or "").strip()
        scope = _norm_scope(row.get("scope"))
        value = row.get("value", None)
        if section not in SETTINGS_SECTIONS:
            refused.append({"index": i, "section": section,
                            "error": "unknown section — valid: "
                                     + ", ".join(SETTINGS_SECTIONS)})
            continue
        meta = SETTINGS_SECTIONS[section]
        # Scope validation: the studio-wide sections only accept global;
        # the scoped sections accept global / dir:<folder> / prj:<id>.
        studio_wide = set(meta["scopes"]) == {"global"}
        if studio_wide and scope != "global":
            refused.append({"index": i, "section": section, "scope": row.get("scope"),
                            "error": f"{section} is studio-wide — scope must be global"})
            continue
        if not studio_wide and scope != "global" \
                and not (scope.startswith("dir:") or scope.startswith("prj:")):
            refused.append({"index": i, "section": section, "scope": row.get("scope"),
                            "error": "scope must be global, dir:<folder> or prj:<id>"})
            continue
        if meta["kind"] == "text" and value is not None \
                and not isinstance(value, str):
            refused.append({"index": i, "section": section,
                            "error": "value must be text (or null to clear)"})
            continue
        if meta["kind"] == "object" and value is not None \
                and not isinstance(value, dict):
            refused.append({"index": i, "section": section,
                            "error": "value must be an object (or null to clear)"})
            continue
        plan.append((section, scope, value, i))

    # ---- apply pass (validated rows only) — or the dry-run preview pass
    if body.get("dry_run") if isinstance(body, dict) else False:
        preview = []
        for section, scope, value, i in plan:
            cur = _settings_current(storage, section, scope)
            if value is None:
                would = cur is not None and cur != "" and cur is not False
                action = "would clear"
            else:
                would = (json.dumps(cur, sort_keys=True, default=str)
                         != json.dumps(value, sort_keys=True, default=str))
                action = "would save"
            preview.append({"index": i, "section": section, "scope": scope,
                            "action": action, "current": cur,
                            "value": value, "wouldChange": bool(would)})
        return {"ok": True, "dryRun": True, "preview": preview,
                "refused": refused,
                "sections": [p["section"] for p in preview]}
    for section, scope, value, i in plan:
        label = f"{section}@{scope}"
        try:
            if section == "styleLock":
                # set_lock with an empty body IS the clear (artdir.py).
                storage.set_lock(scope if scope != "global" else "",
                                 "" if value is None else str(value))
                applied.append({"section": section, "scope": scope,
                                "action": "cleared" if value is None else "saved"})
                continue
            key = _scope_key_for(section)
            if key is None:
                # engine / exportMirror live below
                if section == "engine":
                    v = value or {}
                    patch = {}
                    if "llmEnabled" in v:
                        patch["llmEnabled"] = bool(v.get("llmEnabled"))
                    if "autoCompile" in v:
                        patch["llmAutoCompile"] = bool(v.get("autoCompile"))
                    if "provider" in v:
                        patch["llmProvider"] = str(v.get("provider") or "ollama")
                    if "model" in v:
                        patch["llmModel"] = str(v.get("model") or "")
                    if "endpoint" in v:
                        patch["llmEndpoint"] = str(v.get("endpoint") or "")
                    if patch:
                        storage.update_settings(patch)
                    applied.append({"section": section, "scope": scope,
                                    "action": "saved",
                                    "keys": sorted(patch.keys())})
                    continue
                if section == "exportMirror":
                    v = value or {}
                    patch = {}
                    if "dir" in v:
                        patch["exportMirrorDir"] = str(v.get("dir") or "")
                    if "enabled" in v:
                        patch["exportMirror"] = bool(v.get("enabled"))
                    if patch:
                        d = patch.get("exportMirrorDir")
                        if d and not os.path.isabs(str(d)):
                            refused.append({"index": i, "section": section,
                                            "error": "mirror dir must be an absolute path"})
                            continue
                        storage.update_settings(patch)
                    applied.append({"section": section, "scope": scope,
                                    "action": "saved",
                                    "keys": sorted(patch.keys())})
                    continue
                refused.append({"index": i, "section": section,
                                "error": "unknown section"})
                continue
            sc = scope if scope != "global" else ""
            if value is None:
                storage.clear_scope_setting(sc, key)
                applied.append({"section": section, "scope": scope,
                                "action": "cleared"})
            else:
                storage.set_scope_setting(sc, key, value)
                applied.append({"section": section, "scope": scope,
                                "action": "saved"})
        except Exception as exc:
            refused.append({"index": i, "section": section, "scope": scope,
                            "error": str(exc)})

    # The settings page rebuilds from these rows
    try:
        fresh = settings_ai_json(storage)
    except Exception:
        fresh = {"sections": []}
    return {"ok": not refused, "applied": applied, "refused": refused,
            "sections": fresh.get("sections", []),
            "doc": fresh.get("doc")}


# =====================================================================
# (2026.12.17-2) THE AI PROVIDERS & MCP PAGE'S MODEL
# db.providers.v1
#
# "MCP and like local AI provider stuff should have like a proper
#  settings/configuration page for these technical things... external
#  provider api keys... opencode and ollama are the main ones... you can
#  insert the API key, save it, and it should be stored securely with
#  proper encryption."
#
# One provider profile per card (opencode, ollama, and a custom
# OpenAI-compatible slot). The profile rows live in the ordinary
# settings table - BUT they never carry the key itself. The key lives
# in the encrypted vault (studio/vault.py) under "llm:<provider>", and
# everything the API ever returns is the mask: hasKey + keyHint
# ("s...EF56"). The active provider syncs the legacy llmProvider /
# llmEndpoint / llmModel keys so the relay (run_direct_llm) and the
# ENGINE & RELAY panel keep working off one truth.
# =====================================================================

PROVIDER_PRESETS = {
    "opencode": {
        "label": "opencode",
        "endpoint": "http://127.0.0.1:4096/v1/chat/completions",
        "model": "",
        "about": "The local opencode server, OpenAI-compatible: "
                 "`opencode serve` then point the endpoint at its port. "
                 "The API key is the one opencode was started with "
                 "(ANTHROPIC_API_KEY / provider key); local runs often "
                 "need none - leave the key empty then.",
    },
    "ollama": {
        "label": "Ollama (local)",
        "endpoint": "http://127.0.0.1:11434/v1/chat/completions",
        "model": "qwen2.5-coder:7b",
        "about": "Ollama's own OpenAI-compatible door. Local models need "
                 "no key at all; the relay speaks to it directly. "
                 "`ollama pull qwen2.5-coder:7b` first.",
    },
    "custom": {
        "label": "OpenAI-compatible",
        "endpoint": "https://api.openai.com/v1/chat/completions",
        "model": "gpt-4o-mini",
        "about": "Any other OpenAI-compatible endpoint - LM Studio, "
                 "vLLM, OpenRouter, OpenAI itself. The key is sent as a "
                 "Bearer token and stored only in the encrypted vault.",
    },
}

PROVIDER_ORDER = ["opencode", "ollama", "custom"]


def _provider_profiles(settings: dict) -> dict:
    """The profile rows as saved (endpoints, models, enabled) - keys
    never ride this structure."""
    saved = settings.get("aiProviders") or {}
    out = {}
    for pid in PROVIDER_ORDER:
        row = dict(saved.get(pid) or {})
        preset = PROVIDER_PRESETS[pid]
        out[pid] = {
            "label": preset["label"],
            "about": preset["about"],
            "endpoint": str(row.get("endpoint") or preset["endpoint"]),
            "model": str(row.get("model") if row.get("model") is not None else preset["model"]),
            "enabled": bool(row.get("enabled", pid == "ollama")),
        }
    return out


def providers_view(storage) -> dict:
    """GET /api/settings/providers - everything the page paints, with
    the keys masked to their hint and the vault's own health stated."""
    from studio.vault import open_vault
    settings = storage.get_settings()
    vault = open_vault(storage)
    profiles = _provider_profiles(settings)
    for pid, row in profiles.items():
        row["hasKey"] = vault.has(f"llm:{pid}")
        row["keyHint"] = vault.hint(f"llm:{pid}")
    active = str(settings.get("aiActiveProvider") or "ollama")
    if active not in profiles:
        active = "ollama"
    return {
        "ok": True,
        "active": active,
        "providers": profiles,
        "order": PROVIDER_ORDER,
        "vault": {
            "ok": vault.ok,
            "error": vault.error,
            "path": str(vault.path),
            "entries": [{"id": i, "hint": vault.hint(i)} for i in vault.ids()],
            "how": "AES-class local encryption (PBKDF2-HMAC-SHA256 + "
                   "HMAC counter-mode keystream + encrypt-then-MAC), file "
                   "permissions 0600. Keys never sit in the database, in "
                   "settings.json, or in any export.",
        },
    }


def apply_provider_patch(storage, body: dict) -> dict:
    """POST /api/settings/providers. Two shapes:
       {provider, endpoint, model, enabled, apiKey?, clearKey?}  - one card
       {active: "opencode"}                                      - the switch
    An apiKey of "" (empty string) means NO CHANGE - the page sends the
    empty box when the operator only touched the endpoint. The active
    provider re-syncs the legacy relay keys."""
    from studio.vault import open_vault
    settings = storage.get_settings()
    saved = dict(settings.get("aiProviders") or {})
    vault = open_vault(storage)

    if body.get("active"):
        active = str(body["active"])
        if active not in PROVIDER_ORDER:
            return {"ok": False, "error": f"unknown provider {active!r}"}
        # Being the one the relay dials implies the card is on: switching
        # active enables it, so the relay never points at a disabled card.
        saved[active] = {**(saved.get(active) or {}), "enabled": True}
        prof = _provider_profiles({**settings, "aiProviders": saved})[active]
        legacy = {
            "aiActiveProvider": active,
            "aiProviders": saved,
            "llmProvider": "openai" if active == "custom" else active,
            "llmEndpoint": prof["endpoint"],
            "llmModel": prof["model"],
        }
        storage.update_settings(legacy)
        return {"ok": True, "active": active}

    pid = str(body.get("provider") or "")
    if pid not in PROVIDER_ORDER:
        return {"ok": False, "error": f"unknown provider {pid!r}"}
    row = dict(saved.get(pid) or {})
    if "endpoint" in body:
        row["endpoint"] = str(body.get("endpoint") or "").strip()
    if "model" in body:
        row["model"] = str(body.get("model") or "").strip()
    if "enabled" in body:
        row["enabled"] = bool(body.get("enabled"))
    saved[pid] = row
    storage.update_settings({"aiProviders": saved})

    key_id = f"llm:{pid}"
    if body.get("clearKey"):
        vault.delete(key_id)
    elif isinstance(body.get("apiKey"), str) and body["apiKey"].strip():
        if not vault.set(key_id, body["apiKey"]):
            return {"ok": False,
                    "error": "the vault refused the key: " + (vault.error or "unknown")}
    return providers_view(storage)


def test_provider(storage, body: dict) -> dict:
    """POST /api/settings/providers/test - actually talk to the provider:
    Ollama gets its own /api/tags health check (model list back), every
    OpenAI-compatible endpoint gets a one-token chat ping. The latency
    is measured; the answer names the models when the provider offers
    them, so 'is it up' and 'is the model name right' answer together."""
    import time
    import urllib.request
    from studio.vault import open_vault

    pid = str(body.get("provider") or "")
    settings = storage.get_settings()
    profiles = _provider_profiles(settings)
    if pid not in profiles:
        return {"ok": False, "error": f"unknown provider {pid!r}"}
    prof = profiles[pid]
    endpoint = str(body.get("endpoint") or prof["endpoint"]).strip()
    model = str(body.get("model") or prof["model"]).strip()
    vault = open_vault(storage)
    api_key = vault.get(f"llm:{pid}") or (settings.get("llmApiKey") or "").strip()

    t0 = time.time()
    try:
        if pid == "ollama":
            # Ollama's own health door: the model list, no key needed.
            origin = endpoint.split("/v1/")[0] if "/v1/" in endpoint else endpoint
            req = urllib.request.Request(origin.rstrip("/") + "/api/tags",
                                         method="GET")
            with urllib.request.urlopen(req, timeout=5) as resp:
                data = json.loads(resp.read().decode("utf-8", "replace"))
            models = [m.get("name") for m in (data.get("models") or [])
                      if m.get("name")]
            ms = int((time.time() - t0) * 1000)
            note = (f"{len(models)} model(s): " + ", ".join(models[:6])
                    + ("…" if len(models) > 6 else "")) if models else "up, no models pulled yet"
            if model and models and not any(model in m for m in models):
                return {"ok": True, "ms": ms, "models": models,
                        "warning": f"up in {ms} ms, but {model!r} is not in the list - check the model name."}
            return {"ok": True, "ms": ms, "models": models,
                    "note": f"{note} ({ms} ms)"}
        # OpenAI-compatible: a one-token chat is the honest ping.
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        payload = json.dumps({
            "model": model or "gpt-4o-mini",
            "messages": [{"role": "user", "content": "ping"}],
            "max_tokens": 1,
        }).encode("utf-8")
        req = urllib.request.Request(endpoint, data=payload, headers=headers,
                                     method="POST")
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace"))
        ms = int((time.time() - t0) * 1000)
        reply = ""
        try:
            reply = data["choices"][0]["message"]["content"]
        except Exception:
            reply = str(data.get("model") or "reply received")
        return {"ok": True, "ms": ms,
                "note": f"answered in {ms} ms ({(reply or 'ok')[:60]})"}
    except urllib.error.HTTPError as exc:
        ms = int((time.time() - t0) * 1000)
        detail = ""
        try:
            detail = exc.read().decode("utf-8", "replace")[:200]
        except Exception:
            pass
        hint = ""
        if exc.code in (401, 403):
            hint = " - the endpoint answered but refused the key; check the API key (or clear it for a local server)."
        return {"ok": False, "ms": ms,
                "error": f"HTTP {exc.code} in {ms} ms{hint}" + (f": {detail}" if detail else "")}
    except Exception as exc:
        ms = int((time.time() - t0) * 1000)
        return {"ok": False, "ms": ms,
                "error": f"could not reach {endpoint} ({ms} ms): {exc}"}


def mcp_info() -> dict:
    """GET /api/mcp/info - the MCP section's content: the tools an agent
    gets, and the exact client configs that turn them on."""
    try:
        from studio.mcp import TOOLS, SERVER_INFO
        tools = [{"name": t.get("name"), "description": t.get("description", "")}
                 for t in TOOLS]
        version = SERVER_INFO.get("version", "")
    except Exception:
        tools, version = [], ""
    return {
        "ok": True,
        "server": {"name": "designbridge-studio", "version": version,
                   "command": "python3 mcp_server.py",
                   "transport": "MCP over stdio (newline-delimited JSON-RPC 2.0); "
                                "every call is forwarded to the running studio "
                                "server over HTTP - start studio_server.py first.",
                   "toolCount": len(tools)},
        "tools": tools,
        "snippets": {
            "claude_desktop": {
                "label": "Claude Desktop",
                "code": '{\n  "mcpServers": {\n    "designbridge-studio": {\n'
                        '      "command": "python3",\n'
                        '      "args": ["/ABSOLUTE/PATH/TO/mcp_server.py"]\n'
                        '    }\n  }\n}'},
            "claude_code": {
                "label": "Claude Code",
                "code": 'claude mcp add designbridge-studio -- '
                        'python3 /ABSOLUTE/PATH/TO/mcp_server.py'},
            "cursor": {
                "label": "Cursor (.cursor/mcp.json)",
                "code": '{\n  "mcpServers": {\n    "designbridge-studio": {\n'
                        '      "command": "python3",\n'
                        '      "args": ["/ABSOLUTE/PATH/TO/mcp_server.py"]\n'
                        '    }\n  }\n}'},
        },
    }
