#!/usr/bin/env python3
"""End-to-end test of the MCP server: speak JSON-RPC over stdio like a real
MCP client would, and check every tool answers sanely against the running
studio. Run with the studio server up on 127.0.0.1:8765."""
import json
import subprocess
import sys
import os

ROOT = __import__("os").path.dirname(__import__("os").path.dirname(__import__("os").path.abspath(__file__)))
MCP = os.path.join(ROOT, "mcp_server.py")
sys.path.insert(0, ROOT)
from studio.http_api import BUILD_ID   # the one stamp /api/health must echo

proc = subprocess.Popen(
    [sys.executable, MCP],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    text=True, bufsize=1)

req_id = 0
def rpc(method, params=None, notify=False):
    global req_id
    msg = {"jsonrpc": "2.0", "method": method}
    if params is not None:
        msg["params"] = params
    if not notify:
        req_id += 1
        msg["id"] = req_id
    proc.stdin.write(json.dumps(msg) + "\n")
    proc.stdin.flush()
    if notify:
        return None
    line = proc.stdout.readline()
    return json.loads(line)

def call_tool(name, args):
    return rpc("tools/call", {"name": name, "arguments": args})

fails = []
def check(label, cond, extra=""):
    print(("PASS  " if cond else "FAIL  ") + label + (f"  {extra}" if extra and not cond else ""))
    if not cond:
        fails.append(label)

# --- handshake ---
r = rpc("initialize", {"protocolVersion": "2024-11-05",
                       "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}})
check("initialize returns server info",
      r.get("result", {}).get("serverInfo", {}).get("name") == "designbridge-studio")
rpc("notifications/initialized", notify=True)
r = rpc("ping")
check("ping", "result" in r)

# --- tools/list ---
r = rpc("tools/list")
tools = [t["name"] for t in r.get("result", {}).get("tools", [])]
print("tools:", ", ".join(tools))
check("tools/list has the core set",
      {"list_assets", "get_asset", "validate_plan", "apply_plan", "slotmap"} <= set(tools))

# --- health ---
r = call_tool("health", {})
health_txt = r["result"]["content"][0]["text"]
check("health", "Studio is up" in health_txt, r)
# (2026.12.23-7) WHY-FIRST: the operator demanded the MCP "WORKING
# PROPERLY" - and the health answer used to omit the build, so nothing
# could prove the tools were talking to the build they were promised.
# The tool stamps it now; this is the proof it really does.
check("health names the live build",
      f"Build {BUILD_ID}" in health_txt, health_txt)

# --- list_assets ---
r = call_tool("list_assets", {})
listing = r["result"]["content"][0]["text"]
print("assets:", listing.replace("\n", " | ")[:160])
check("list_assets shows stalker_mob", "stalker_mob" in listing)

# --- get_asset ---
r = call_tool("get_asset", {"asset": "stalker_mob"})
text = r["result"]["content"][0]["text"]
check("get_asset returns a report + slots", "COLOUR SLOTS" in text and "REPORT" in text)

# --- read_asset_source ---
r = call_tool("read_asset_source", {"asset": "stalker_mob"})
src = r["result"]["content"][0]["text"]
check("read_asset_source returns a document", "model" in src.lower() or "prop" in src.lower())

# --- plan_prompt ---
r = call_tool("plan_prompt", {})
check("plan_prompt teaches the protocol", "strata.plan.v2" in r["result"]["content"][0]["text"])

# --- validate + apply a tiny plan ---
# (2026.12.23-7) WHY-FIRST: the probe name is now UNIQUE per run. The
# fixed name "mcp_probe" collided with the studio's trash on the second
# run against the same workspace: delete #1 moves projects/mcp_probe to
# trash/mcp_probe, and the next run's cleanup then 400s ("Destination
# path .../trash/mcp_probe/mcp_probe already exists" - a storage-side
# delete-twice bug this test must not trip over just to clean up after
# itself). A per-run name makes the test repeatable forever.
PROBE = f"mcp_probe_{os.getpid() % 100000:05d}"
plan = json.dumps({"format": "strata.plan.v2", "steps": [
    {"op": "folder", "path": "mcp/test"},
    {"op": "create", "name": PROBE, "track": "model", "folder": "mcp/test"},
    {"op": "ask_human", "title": "Say hi", "message": "hello from the test", "expect": "confirm"},
]})
r = call_tool("validate_plan", {"plan": plan})
check("validate_plan ok", '"ok": true' in r["result"]["content"][0]["text"].lower()
      or '"ok": true' in r["result"]["content"][0]["text"])
r = call_tool("apply_plan", {"plan": plan})
text = r["result"]["content"][0]["text"]
check("apply_plan runs steps and stops at ask_human",
      "step(s) done" in text and "STOP FOR THE HUMAN" in text, text[:400])

# --- list_textures ---
# (2026.12.23-7) WHY-FIRST: this tool used to read a key /api/bootstrap
# never carries, so it ALWAYS said "no textures yet" - and no test
# noticed, because the list was never compared to the real door. The
# tool answers from /api/query?what=textures now; this check compares
# the two, so they can never disagree again.
import urllib.request as _ur
with _ur.urlopen("http://127.0.0.1:8765/api/query?what=textures", timeout=10) as h:
    _tex = json.loads(h.read().decode()).get("textures") or []
r = call_tool("list_textures", {})
tex_txt = r["result"]["content"][0]["text"]
_missing = [t["name"] for t in _tex if t["name"] not in tex_txt]
check("list_textures names every texture the real door lists",
      not _missing, f"missing: {_missing}")

# --- scopes ---
r = call_tool("scopes", {"asset": PROBE})
check("scopes resolves", '"resolved"' in r["result"]["content"][0]["text"])

# --- slotmap ---
# (2026.12.23-7) WHY-FIRST: the old check only asserted the envelope had
# a "result" key - true even for a soft error - so the empty-bind call
# it made was ALWAYS the server's honest refusal ("no bindings in it"),
# and the check passed while verifying nothing. Now both halves are
# proven: a REAL per-asset bind applies (ok: true), and the scoped
# empty bind is refused with the honest message, not silently accepted.
if _tex:
    mapping = json.dumps({"format": "strata.slotmap.v2",
                          "assets": [{"asset": PROBE,
                                      "bind": {"#2d323f": _tex[0]["name"]}}]})
    r = call_tool("slotmap", {"mapping": mapping})
    check("slotmap applies a real per-asset bind",
          '"ok": true' in r["result"]["content"][0]["text"].lower(),
          r["result"]["content"][0]["text"][:300])
else:
    print("SKIP  slotmap real per-asset bind (this library has no textures yet)")
empty_scoped = json.dumps({"format": "strata.slotmap.v2",
                           "assets": [{"asset": PROBE, "bind": {}}]})
r = call_tool("slotmap", {"mapping": empty_scoped, "scope": "global"})
check("slotmap refuses a scoped mapping with no bindings (honestly)",
      r["result"].get("isError") is True
      and "no bindings" in r["result"]["content"][0]["text"],
      r["result"]["content"][0]["text"][:300])

# --- export ---
r = call_tool("export_asset", {"asset": PROBE, "format": "dsl"})
check("export_asset writes a file", "Wrote" in r["result"]["content"][0]["text"])

# --- unknown tool ---
r = call_tool("does_not_exist", {})
check("unknown tool is a soft error", r["result"].get("isError") is True)

# --- cleanup the probe ---
# (2026.12.23-7) same stamp as PROBE above: a failed cleanup used to be
# an unhandled traceback; now it is an honest FAIL line like any other.
import urllib.request
try:
    urllib.request.urlopen(urllib.request.Request(
        f"http://127.0.0.1:8765/api/projects/{PROBE}", method="DELETE")).read()
    print("probe cleaned up")
except Exception as exc:
    check("cleanup the probe", False, f"{PROBE}: {exc}")

proc.stdin.close()
proc.wait(timeout=10)
print()
if fails:
    print("FAILURES:", fails)
    sys.exit(1)
print("MCP SERVER: ALL CHECKS PASSED")
