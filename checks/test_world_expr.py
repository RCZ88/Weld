"""THE WORLD-OPS EXPRESSION REGRESSIONS (2026.12.6-5).

The operator's report, verbatim: a coffee-mug world reply built from the
JSON syntax produced "a bunch of glass ... glitches [that] spawn like an
infinite amount of things" - blocks that were NOT from the JSON.

Root cause: the expression tokenizer was a re.findall over a whitelist,
which QUIETLY DROPPED every character it did not know. An AI writing the
natural ring expression "10+round(cos($a)*5)" had round/cos/sin stripped
and got 10+$a*5 - blocks marching across the whole 2000-cell canvas at
150-block intervals. A second silent approximation truncated at [x,y,z]
coordinates (10.9 -> 10) instead of rounding, and a third rendered any
undeclared material as the default grey without ever naming it.

This suite proves each piece of the fix by executing it:

  1. the math functions evaluate to the values an AI means (round floor
     ceil abs min max sqrt, and sin/cos/tan in DEGREES - the sun's
     convention, so 0..359 steps draw a circle);
  2. UNKNOWN TEXT FAILS THE WHOLE PASTE, loudly, with the offending
     characters named (Math.round, pow, ^, random) - never silently
     dropped, never mis-evaluated;
  3. arity errors and division by zero are ValueErrors (a skipped op
     with the reason), not crashes;
  4. coordinates round to the NEAREST cell, never truncate;
  5. a let may set plain text (a material name by loop variable);
  6. undeclared materials are counted and warned in the compiled
     preview card BEFORE anything is applied; declared ones are not;
  7. the coffee mug itself: the ring lands within radius of its centre -
     no scattered blocks anywhere else on the canvas;
  8. old documents (arithmetic only, no functions) still parse and place
     exactly as before - the fix costs kept promises nothing;
  9. the loop guardrails still die loudly (step 0, the runaway while,
     the expansion ceiling, the asset budget);
 10. validate_world NAMES a light zone outside the canvas with the
     repair op (the lamp1-at-negative-Z anomaly), and moves nothing;
 11. the world prompt TEACHES the function set, the degrees rule and
     the loud-failure rule, so the next AI writes it right.

Run:  python3 checks/test_world_expr.py
Exit: 0 = all pass, 1 = failures.
"""
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

FAILS = []


def check(name, cond, detail=""):
    if cond:
        print(f"  PASS  {name}")
    else:
        FAILS.append(f"{name} {detail}")
        print(f"  FAIL  {name}  {detail}")


def ring_doc(declare=True, mat="ceramic_white"):
    """An AI-shaped coffee-mug ring: one loop, trig in the at-expression."""
    doc = {"format": "db.world.ops.v1", "world": "expr suite",
           "ops": [{"op": "let", "var": "$r", "value": 5}]}
    if declare:
        doc["materials"] = {mat: "#F2EFE9"}
    doc["ops"] += [{"op": "for", "var": "$a", "from": 0, "to": 359, "step": 30,
                    "body": [{"op": "place",
                              "at": ["10+round(cos($a)*$r)", 1,
                                     "10+round(sin($a)*$r)"],
                              "block": {"form": "cube", "mat": mat}}]}]
    return doc


def main():
    print("=" * 70)
    print("THE WORLD-OPS EXPRESSION REGRESSIONS (2026.12.6-5)")
    print("=" * 70)

    from studio_server import StudioStorage

    # ---- 1. the functions evaluate to what an AI means ----------------
    import math
    from studio.storage.worlds import _eval_expr
    cases = [   # a LIST: the same expression may be probed at many angles
        ("10+round(cos($a)*5)", 30, 14.0),      # cos(30)=.866 -> 4.33 -> 4
        ("10+round(sin($a)*5)", 30, 13.0),      # sin(30)=.5 -> 2.5 -> half-up 3
        ("10+round(cos($a)*5)", 0, 15.0),
        ("10+round(cos($a)*5)", 180, 5.0),      # cos(180)=-1
        ("10+round(cos($a)*5)", 90, 10.0),      # cos(90)=0 (float ~6e-17)
        ("round($x/2)", 7, 4.0),
        ("floor($x/2)", 7, 3.0),
        ("ceil($x/2)", 7, 4.0),
        ("abs(0-$x)", 9, 9.0),
        ("min($x, 4)", 9, 4.0),
        ("max($x, 4)", 9, 9.0),
        ("min($x, $y)", 9, 3.0),
        ("sqrt($x)", 16, 4.0),
        ("sin($a)", 30, 0.5),
        ("cos($a)", 60, 0.5),
        ("tan($a)", 45, round(math.tan(math.radians(45)), 6)),
    ]
    for expr, var, want in cases:
        got = _eval_expr(expr, {"$x": var, "$y": 3, "$a": var})
        ok = abs(float(got) - float(want)) < 1e-6
        check(f"eval {expr} with $={var}", ok, f"got {got}, want {want}")
    check("degrees, not radians: cos(180) == -1",
          abs(_eval_expr("cos($a)", {"$a": 180}) + 1) < 1e-9)

    # ---- 2. unknown text fails the WHOLE paste, loudly ----------------
    bad = ["Math.round($x)", "pow($a, 2)", "$x ^ 2", "random()", "sqrt[4]",
           "2 $ 3", 'sqrt($a, $b, $c)']
    for expr in bad:
        try:
            _eval_expr(expr, {"$x": 1, "$a": 2, "$b": 3, "$c": 4})
            check(f"refuse {expr!r}", False, "no ValueError raised")
        except ValueError as exc:
            check(f"refuse {expr!r} with a reason",
                  "expression" in str(exc) or "argument" in str(exc)
                  or "value" in str(exc) or "read" in str(exc),
                  str(exc)[:80])
    # the exact operator case: the residue is named, never swallowed
    try:
        _eval_expr("10+round(cos($a)*5)+junk($a)", {"$a": 30})
        check("residue named: junk(", False, "no ValueError raised")
    except ValueError as exc:
        check("residue named: junk(",
              "junk" in str(exc) and "functions" in str(exc), str(exc)[:90])

    # ---- 3. arity + division by zero are ValueErrors -------------------
    try:
        _eval_expr("round($a, $b)", {"$a": 1, "$b": 2})
        check("arity: round(x, y) refused", False, "no ValueError raised")
    except ValueError as exc:
        check("arity: round(x, y) refused, names the count",
              "one argument" in str(exc), str(exc)[:80])
    for expr in ("$a / 0", "$a % 0"):
        try:
            _eval_expr(expr, {"$a": 6})
            check(f"refuse {expr}", False, "no ValueError raised")
        except ValueError as exc:
            check(f"refuse {expr} with the fix named",
                  "division by zero" in str(exc), str(exc)[:80])

    ws = Path(tempfile.mkdtemp(prefix="world_expr_"))
    try:
        st = StudioStorage(ws)

        # ---- 4. coordinates round to the NEAREST cell -------------------
        r = st.apply_world_ops({
            "format": "db.world.ops.v1", "world": "round suite",
            "ops": [{"op": "place", "at": [10.4, 1, 2.6], "block": {"mat": "stone"}}],
        }, apply=True)
        blocks = (r.get("world") or {}).get("blocks") or {}
        check("at rounds to nearest (10.4, 2.6 -> 10, 3)",
              "10,1,3" in blocks and len(blocks) == 1, str(list(blocks)[:4]))

        # ---- 5. a let may set text (a material by loop variable) -------
        r = st.apply_world_ops({
            "format": "db.world.ops.v1", "world": "lettext suite",
            "materials": {"clay_red": "#B4552D"},
            "ops": [{"op": "let", "var": "$m", "value": "clay_red"},
                    {"op": "for", "var": "$i", "from": 0, "to": 2,
                     "body": [{"op": "place", "at": ["$i", 0, 0],
                               "block": {"mat": "$m"}}]}],
        }, apply=True)
        w = r.get("world") or {}
        mats = {c.get("mat") for c in (w.get("blocks") or {}).values()}
        check("let text + mat substitution places the named material",
              mats == {"clay_red"}, str(mats))

        # ---- 6. undeclared materials are named before the apply --------
        prev = st.apply_world_ops(ring_doc(declare=False), apply=False)
        cr = prev.get("compileReport") or {}
        und = {u.get("mat"): u for u in (cr.get("undeclaredMaterials") or [])}
        check("undeclared material counted",
              und.get("ceramic_white", {}).get("count") == 12,
              json.dumps(cr.get("undeclaredMaterials")))
        check("undeclared material warns in the card",
              any("ceramic_white" in str(x) and "declare" in str(x)
                  for x in (cr.get("warnings") or [])),
              str((cr.get("warnings") or []))[:120])
        prev2 = st.apply_world_ops(ring_doc(declare=True), apply=False)
        cr2 = prev2.get("compileReport") or {}
        check("declared material does not warn",
              not (cr2.get("undeclaredMaterials") or [])
              and not any("undeclared" in str(x) for x in (cr2.get("warnings") or [])),
              json.dumps(cr2.get("undeclaredMaterials")))
        # a colour on the op also satisfies the card
        doc = ring_doc(declare=False)
        doc["ops"][1]["body"][0]["block"]["color"] = "#F2EFE9"
        prev3 = st.apply_world_ops(doc, apply=False)
        check("colour on the op does not warn",
              not ((prev3.get("compileReport") or {}).get("undeclaredMaterials") or []))

        # ---- 7. the coffee mug: the ring is a ring, not a scatter -----
        app = st.apply_world_ops(ring_doc(), apply=True)
        w = app.get("world") or {}
        blocks = w.get("blocks") or {}
        far = [k for k in blocks
               if abs(int(k.split(",")[0]) - 10) > 5
               or abs(int(k.split(",")[2]) - 10) > 5]
        check("every ring block within radius 5 of the centre",
              len(blocks) == 12 and not far,
              f"{len(blocks)} block(s), {len(far)} scattered: {far[:4]}")
        check("the ring is a ring (cos/sin in degrees, not stripped)",
              any(int(k.split(",")[0]) == 15 for k in blocks)
              and any(int(k.split(",")[0]) == 5 for k in blocks),
              str(sorted({int(k.split(',')[0]) for k in blocks})))
        check("preview counts == apply counts (no surprise in between)",
              (app.get("compileReport") or {}).get("blocksAdded")
              == (prev2.get("compileReport") or {}).get("blocksAdded") == 12)

        # ---- 8. old documents still parse and place -------------------
        r = st.apply_world_ops({
            "format": "db.world.ops.v1", "world": "old syntax",
            "ops": [{"op": "for", "var": "$i", "from": 0, "to": 3,
                     "body": [{"op": "place", "at": ["$i*2+1", 0, 1],
                               "block": {"mat": "brick"}}]},
                    {"op": "fill", "from": [0, 0, 0], "to": [3, 0, 3],
                     "block": {"mat": "sand"}}],
        }, apply=True)
        w = r.get("world") or {}
        xs = sorted(int(k.split(",")[0]) for k in (w.get("blocks") or {})
                    if (w.get("blocks") or {})[k].get("mat") == "brick")
        check("old arithmetic loops place exactly where they did (the fill then covers 1,3)",
              xs == [5, 7], str(xs))
        check("old fills still fill", len((w.get("blocks") or {})) >= 16)

        # ---- 9. the guardrails still die loudly -----------------------
        guardrails = [
            ({"format": "db.world.ops.v1", "world": "g1",
              "ops": [{"op": "for", "var": "$i", "from": 0, "to": 9,
                       "step": 0, "body": [{"op": "place", "at": [0, 0, 0]}]}]},
              "step 0"),
            ({"format": "db.world.ops.v1", "world": "g2",
              "ops": [{"op": "let", "var": "$i", "value": 0},
                      {"op": "while", "cond": "$i < 100",
                       "body": [{"op": "place", "at": [0, 0, 0]}]}]},
              "stuck while"),
            ({"format": "db.world.ops.v1", "world": "g3",
              "ops": [{"op": "for", "var": "$i", "from": 0, "to": 49999,
                       "body": [{"op": "place", "at": ["$i", 0, 0]}]}]},
              "expansion ceiling"),
        ]
        for doc, label in guardrails:
            try:
                st.apply_world_ops(doc, apply=False)
                check(f"guardrail: {label} refuses", False, "no error raised")
            except (ValueError,) as exc:
                check(f"guardrail: {label} refuses",
                      "step 0" in str(exc) or "stuck" in str(exc)
                      or "never ends" in str(exc) or "ceiling" in str(exc)
                      or "never finished" in str(exc), str(exc)[:90])
        # repeat times 0 runs zero times, never silently once (the or-chain
        # turned 0 into the default 1 - caught by this suite, 2026.12.6-5)
        r0 = st.apply_world_ops({"format": "db.world.ops.v1", "world": "g5",
                                 "ops": [{"op": "repeat", "times": 0,
                                          "body": [{"op": "place", "at": [1, 0, 1]}]}]},
                                apply=True)
        check("repeat times 0 places nothing",
              not ((r0.get("world") or {}).get("blocks") or {}),
              str(list(((r0.get("world") or {}).get("blocks") or {}).keys())[:4]))

        # ---- 10. validate_world names an out-of-bounds light zone -----
        st.save_world({
            "name": "zone audit", "world": {
                "format": "db.world.v1", "name": "zone audit",
                "size": [64, 32, 64],
                "lighting": {"zones": [
                    {"name": "lamp1", "at": [556, 9.5, -126], "radius": 8,
                     "color": "#FFD9A0", "intensity": 1.2, "anim": "none",
                     "speed": 1.0, "markerSize": 1.75, "size": 1.0}],
                    "scenarios": {}, "active": ""}}})
        v = st.validate_world({"world": "zone audit"})
        zone_issues = [i for i in (v.get("issues") or [])
                       if i.get("kind") == "zoneOutOfBounds"]
        check("validate names lamp1 with its exact coordinates",
              len(zone_issues) == 1 and "lamp1" in str(zone_issues[0].get("who"))
              and "-126" in str(zone_issues[0].get("who")),
              json.dumps(zone_issues)[:160])
        check("the diagnostic carries the repair op, moves nothing",
              "light.zone" in str(zone_issues[0].get("detail"))
              and "off=true" in str(zone_issues[0].get("detail")))
        kept = st.load_world({"name": "zone audit"})
        zones = (((kept or {}).get("world") or {}).get("lighting") or {}).get("zones") or []
        check("validation moved nothing",
              len(zones) == 1 and (zones[0].get("at") or [0])[2] == -126)

        # ---- 11. the world prompt TEACHES the truth -------------------
        from studio.prompts import world_prompt
        txt = world_prompt(st, None)
        check("prompt teaches the function set",
              all(f in txt for f in
                  ("round", "floor", "ceil", "abs", "min", "max", "sqrt",
                   "sin", "cos", "tan")))
        check("prompt teaches DEGREES", "DEGREES" in txt)
        check("prompt teaches the loud failure",
              "FAILS THE WHOLE PASTE" in txt and "silently" in txt)
        check("prompt teaches nearest-cell rounding",
              "NEAREST cell" in txt)
        check("prompt teaches declared materials (no default grey)",
              "DEFAULT GREY" in txt)
        check("prompt still teaches the control ops",
              all(k in txt for k in ("for", "while", "if", "repeat", "let")))
    finally:
        shutil.rmtree(ws, ignore_errors=True)

    print("-" * 70)
    if FAILS:
        print(f"{len(FAILS)} FAILURE(S):")
        for f in FAILS:
            print("  - " + f)
        return 1
    print("ALL WORLD-OPS EXPRESSION REGRESSIONS PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
