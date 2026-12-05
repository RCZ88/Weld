/* =====================================================================
 * DesignBridge Studio - 02-state.js
 * B. Application state - projects, commits, bootstrap apply.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * B. APPLICATION STATE
   * ===================================================================== */
  const state = {
    palettes: [],          // this project's region palettes
    texIntent: null,       // what the open texture is for
    slotInfo: null,        // the open model/prop's colour slots and bindings
    textureList: [],       // textures available to bind
    workspaces: [],        // projects: a top-level folder treated as a repo
    locks: [],             // style locks by scope
    blockShape: false,     // authoring this asset as a one-block shape
    lockResolved: null,    // the layered lock for the open asset
    blockPlan: null,       // the forms and materials this build agreed to
    activeProjectId: null,
    activeMode: 'edit',
    activeRightTab: 'workbench',
    branchFilter: 'ALL',
    selectedDagCommitId: null,
    newDesignTrack: 'model',
    lastInstruction: '',
    promptText: '',
    promptInfo: null,
    mesh: null,
    blocks: [],
    folders: [],
    selection: [],
    folderSelection: [],      // 2026.12.4-9: folders are selectable too
    verSelection: [],
    selectMode: false,
    settings: {
      leftWidth: 300, rightWidth: 430,
      leftCollapsed: false, rightCollapsed: false,
      orthoCollapsed: false, dockCollapsed: false,
      activeProjectId: null, activeMode: 'edit', activeRightTab: 'workbench',
      autoFork: false, includeReport: true, fullDslSpec: false, systemContext: true,
      wireframe: false, litMode: false, sunOn: false, sunAzi: 45, sunEle: 55,
      skyLevel: 100, autoRotate: false, cameraPreset: 'iso', showFloor: true,
      llmEnabled: false, llmProvider: 'ollama',
      llmEndpoint: 'http://127.0.0.1:11434/v1/chat/completions',
      llmModel: 'qwen2.5-coder:7b', llmApiKey: '', llmAutoCompile: true,
      styleLock: '', styleLockOn: true, styleLockPresets: {}, styleSpec: {}, reuseOn: true,
    },
    styles: {},
    projects: {},
  };

  const hasProjects = () => Object.keys(state.projects).length > 0;

  function getActiveProject() {
    if (state.projects[state.activeProjectId]) return state.projects[state.activeProjectId];
    const first = Object.keys(state.projects)[0];
    state.activeProjectId = first || null;
    return first ? state.projects[first] : null;
  }
  function getActiveCommit() {
    const p = getActiveProject();
    if (!p || !p.commits || !p.commits.length) return null;
    return p.commits.find(c => c.id === p.headCommitId) || p.commits[p.commits.length - 1];
  }

  /* =====================================================================
   * LAZY ASSET HISTORY
   * The bootstrap now arrives slim: every asset carries its head commit and
   * a commitCount, and the deep views - revision rail, branch DAG, chat
   * history - fetch the whole story from /api/asset/<id> the first time it
   * is needed. Before this, the bootstrap shipped every revision of every
   * asset on every load, which is why a big library took a big moment to
   * open. ================================================================ */
  const _assetLoads = {};

  function commitCountOf(p) {
    if (!p) return 0;
    return typeof p.commitCount === 'number' ? p.commitCount : (p.commits || []).length;
  }

  function isProjectLoaded(p) {
    return !!p && p.slim === false;
  }

  async function ensureProjectLoaded(pid) {
    const p = pid && state.projects[pid];
    if (!p) return false;
    if (isProjectLoaded(p)) return true;
    if (_assetLoads[pid]) return _assetLoads[pid];
    _assetLoads[pid] = (async () => {
      try {
        const r = await apiCall(`/api/asset/${encodeURIComponent(pid)}`, { method: 'GET' });
        if (r && r.ok && r.project && state.projects[pid]) {
          state.projects[pid] = r.project;
          return true;
        }
      } catch (err) { /* offline or deleted: the slim entry still stands */ }
      return false;
    })();
    try { return await _assetLoads[pid]; }
    finally { delete _assetLoads[pid]; }
  }

  function applyBootstrapState(boot, applyLayout = false) {
    if (!boot || !boot.projects) return;
    API.LIVE = true;
    API.engine = boot.engine || 'SQLITE_DISK_ENGINE';
    API.dbPath = boot.dbPath || '';
    API.workspaceDir = boot.workspaceDir || '';
    // A slim payload must not throw away history that is already on screen:
    // if the incoming entry is slim and the one in memory is loaded, keep
    // the loaded commits/chat and take only the fresh header fields.
    const incoming = boot.projects || {};
    for (const pid of Object.keys(incoming)) {
      const have = state.projects[pid];
      const next = incoming[pid];
      if (have && isProjectLoaded(have) && next && next.slim !== false) {
        next.commits = have.commits;
        next.chatHistory = have.chatHistory;
        next.commitCount = commitCountOf(have);
        next.slim = false;
      }
    }
    state.projects = incoming;
    state.blocks = boot.blocks || [];
    state.folders = boot.folders || [];
    state.workspaces = boot.workspaces || [];
    // Texture assets a building's materials can bind to. Derived here so the
    // prompt and the UI agree about what exists.
    state.textures = Object.values(boot.projects || {})
      .filter(p => {
        const head = (p.commits || []).find(c => c.id === p.headCommitId) || (p.commits || []).slice(-1)[0];
        return head && head.status === 'PASS' && detectKindFromSource(head.dsl || '') === 'texture';
      })
      .map(p => ({ name: p.name, folder: p.folder || '' }));
    // An asset that was deleted elsewhere must not stay selected.
    state.selection = (state.selection || []).filter(id => state.projects[id]);
    if (boot.settings) Object.assign(state.settings, boot.settings);
    if (boot.settings && boot.settings.styles) state.styles = boot.settings.styles;

    const s = state.settings;
    if (s.activeProjectId && state.projects[s.activeProjectId]) state.activeProjectId = s.activeProjectId;
    else if (!state.projects[state.activeProjectId]) state.activeProjectId = Object.keys(state.projects)[0] || null;
    if (s.activeMode) state.activeMode = s.activeMode;

    if (applyLayout) {
      if (typeof s.leftWidth === 'number') {
        pods.panes.left.lastOpen = s.leftWidth;
        pods.panes.left.current = pods.panes.left.target = s.leftWidth;
      }
      if (typeof s.rightWidth === 'number') {
        pods.panes.right.lastOpen = s.rightWidth;
        pods.panes.right.current = pods.panes.right.target = s.rightWidth;
      }
      pods.setCollapsed('left', !!s.leftCollapsed, true);
      pods.setCollapsed('right', !!s.rightCollapsed, true);
      pods._apply();
      setOrthoCollapsed(!!s.orthoCollapsed, true);
      setDockCollapsed(!!s.dockCollapsed, true);
      document.getElementById('toggle-autofork').checked = !!s.autoFork;
      document.getElementById('ctx-include-report').checked = s.includeReport !== false;
      document.getElementById('ctx-full-dsl').checked = !!s.fullDslSpec;
      document.getElementById('ctx-system').checked = s.systemContext !== false;
      document.getElementById('lock-on').checked = s.styleLockOn !== false;
      lockEl.value = s.styleLock || '';
      renderLockPresets();
      renderLockState();
      wireframe = !!s.wireframe;
      markToggle('cam-wireframe', wireframe);
      litMode = !!s.litMode;
      markToggle('cam-lit', litMode);
      sunOn = !!s.sunOn;
      if (s.sunGizmo !== undefined) sunGizmo = !!s.sunGizmo;
      if (s.viewFolded !== undefined) viewFolded = !!s.viewFolded;
      if (s.showEdges !== undefined) showEdges = !!s.showEdges;
      if (s.showDims !== undefined) showDims = !!s.showDims;
      if (typeof s.sunAzi === 'number') sunAzi = s.sunAzi;
      if (typeof s.sunEle === 'number') sunEle = s.sunEle;
      if (typeof s.skyLevel === 'number') skyLevel = s.skyLevel;
      autoRotate = !!s.autoRotate;
      markToggle('cam-autorotate', autoRotate);
      showFloor = s.showFloor !== false;
      markToggle('cam-floor', showFloor);
      if (gridMajor) gridMajor.visible = showFloor;
      if (gridSub) gridSub.visible = showFloor;
      if (s.cameraPreset) setCameraPreset(s.cameraPreset, true);
      if (s.activeRightTab) switchRightTab(s.activeRightTab, true);
      // The BRIGHT panel's saved values (57-light-controls.js loads before
      // this file's boot, so the hook is present).
      if (s.lightCfg && window._applyLightSettings) window._applyLightSettings(s.lightCfg);
      // The hardware readout's folded sections (62-hw-stats.js).
      if (s.hwSections && window._applyHwSections) window._applyHwSections(s.hwSections);
      // The three build steps' fold state (64-dates-stats.js).
      if (s.stepFolds && window._applyStepFolds) window._applyStepFolds(s.stepFolds);
    }
    updateEngineBadge();
  }

