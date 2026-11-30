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
check("health", "Studio is up" in r["result"]["content"][0]["text"], r)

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
plan = json.dumps({"format": "strata.plan.v2", "steps": [
    {"op": "folder", "path": "mcp/test"},
    {"op": "create", "name": "mcp_probe", "track": "model", "folder": "mcp/test"},
    {"op": "ask_human", "title": "Say hi", "message": "hello from the test", "expect": "confirm"},
]})
r = call_tool("validate_plan", {"plan": plan})
check("validate_plan ok", '"ok": true' in r["result"]["content"][0]["text"].lower()
      or '"ok": true' in r["result"]["content"][0]["text"])
r = call_tool("apply_plan", {"plan": plan})
text = r["result"]["content"][0]["text"]
check("apply_plan runs steps and stops at ask_human",
      "step(s) done" in text and "STOP FOR THE HUMAN" in text, text[:400])

# --- scopes ---
r = call_tool("scopes", {"asset": "mcp_probe"})
check("scopes resolves", '"resolved"' in r["result"]["content"][0]["text"])

# --- slotmap (scoped) ---
mapping = json.dumps({"format": "strata.slotmap.v2",
                      "assets": [{"asset": "mcp_probe", "bind": {}}]})
r = call_tool("slotmap", {"mapping": mapping, "scope": "global"})
check("slotmap answers (even an empty bind)", "result" in r)

# --- export ---
r = call_tool("export_asset", {"asset": "mcp_probe", "format": "dsl"})
check("export_asset writes a file", "Wrote" in r["result"]["content"][0]["text"])

# --- unknown tool ---
r = call_tool("does_not_exist", {})
check("unknown tool is a soft error", r["result"].get("isError") is True)

# --- cleanup the probe ---
import urllib.request
urllib.request.urlopen(urllib.request.Request(
    "http://127.0.0.1:8765/api/projects/mcp_probe", method="DELETE")).read()
print("probe cleaned up")

proc.stdin.close()
proc.wait(timeout=10)
print()
if fails:
    print("FAILURES:", fails)
    sys.exit(1)
print("MCP SERVER: ALL CHECKS PASSED")
