(function () {
  const CONFIG_KEY = 'smb_config_v1';

  const el = {
    clientId: document.getElementById('clientId'),
    redirectUri: document.getElementById('redirectUri'),
    btnSaveConfig: document.getElementById('btnSaveConfig'),
    btnClearConfig: document.getElementById('btnClearConfig'),
    configStatus: document.getElementById('configStatus'),

    btnLoginExport: document.getElementById('btnLoginExport'),
    btnLogoutExport: document.getElementById('btnLogoutExport'),
    exportIdentity: document.getElementById('exportIdentity'),

    btnLoginImport: document.getElementById('btnLoginImport'),
    btnLogoutImport: document.getElementById('btnLogoutImport'),
    importIdentity: document.getElementById('importIdentity'),

    btnExport: document.getElementById('btnExport'),
    exportStatus: document.getElementById('exportStatus'),

    fileImport: document.getElementById('fileImport'),
    btnDryRun: document.getElementById('btnDryRun'),
    btnImport: document.getElementById('btnImport'),
    importStatus: document.getElementById('importStatus'),

    progressBar: document.getElementById('progressBar'),
    progressText: document.getElementById('progressText')
  };

  function setStatus(target, msg) {
    target.textContent = msg || '';
  }

  function setProgress(pct, msg) {
    const clamped = Math.max(0, Math.min(100, pct));
    el.progressBar.style.width = clamped + '%';
    el.progressText.textContent = msg || '';
  }

  function loadConfig() {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  }

  function saveConfig(cfg) {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
  }

  function clearConfig() {
    localStorage.removeItem(CONFIG_KEY);
  }

  function download(filename, text) {
    const a = document.createElement('a');
    a.setAttribute('href', 'data:application/json;charset=utf-8,' + encodeURIComponent(text));
    a.setAttribute('download', filename);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function uniq(arr) {
    return Array.from(new Set(arr));
  }

  async function ensureIdentity(role) {
    const entry = await window.SMBAuth.refreshIfNeeded(role);
    if (!entry) return null;

    const me = await window.SMBSpotify.getMe(entry.access_token);
    return { me, token: entry.access_token };
  }

  function setButtonsState(state) {
    const canExport = Boolean(state.exportLoggedIn);
    const canImport = Boolean(state.importLoggedIn);

    el.btnExport.disabled = !canExport;

    const hasImportFile = Boolean(state.importFile);
    el.btnDryRun.disabled = !(canImport && hasImportFile);
    el.btnImport.disabled = !(canImport && hasImportFile);
  }

  async function refreshUi() {
    setStatus(el.configStatus, '');
    setStatus(el.exportStatus, '');
    setStatus(el.importStatus, '');

    const cfg = loadConfig();
    if (cfg) {
      el.clientId.value = cfg.clientId || '';
      el.redirectUri.value = cfg.redirectUri || '';
    }

    let exportLoggedIn = false;
    let importLoggedIn = false;

    try {
      const e = await ensureIdentity('export');
      if (e) {
        exportLoggedIn = true;
        el.exportIdentity.textContent = 'Logged in as: ' + e.me.display_name + ' (@' + e.me.id + ')';
      } else {
        el.exportIdentity.textContent = 'Not logged in.';
      }
    } catch (err) {
      el.exportIdentity.textContent = 'Not logged in.';
    }

    try {
      const i = await ensureIdentity('import');
      if (i) {
        importLoggedIn = true;
        el.importIdentity.textContent = 'Logged in as: ' + i.me.display_name + ' (@' + i.me.id + ')';
      } else {
        el.importIdentity.textContent = 'Not logged in.';
      }
    } catch (err) {
      el.importIdentity.textContent = 'Not logged in.';
    }

    setButtonsState({
      exportLoggedIn,
      importLoggedIn,
      importFile: el.fileImport.files && el.fileImport.files.length > 0
    });
  }

  async function doExport() {
    setStatus(el.exportStatus, 'Starting export…');
    setProgress(1, 'Loading export account…');

    const ident = await ensureIdentity('export');
    if (!ident) throw new Error('Not logged in for export.');

    const token = ident.token;
    const me = ident.me;

    setProgress(5, 'Fetching playlists…');
    const playlists = await window.SMBSpotify.getAllMyPlaylists(token);

    const out = {
      schema: 'spotmybackup/v2',
      exported_at: new Date().toISOString(),
      from_user: { id: me.id, display_name: me.display_name || null },
      playlists: [],
      liked_tracks: []
    };

    // Export playlist tracks
    const ownedOrCollaborative = playlists.filter(p => p && p.id);
    let done = 0;

    for (const p of ownedOrCollaborative) {
      done += 1;
      const pct = 5 + Math.floor((done / Math.max(1, ownedOrCollaborative.length)) * 55);
      setProgress(pct, 'Exporting playlist: ' + p.name);

      const items = await window.SMBSpotify.getPlaylistTracks(token, p.id);
      const uris = [];
      for (const it of items) {
        if (it && it.track && it.track.uri) uris.push(it.track.uri);
      }

      out.playlists.push({
        name: p.name,
        description: p.description || '',
        public: Boolean(p.public),
        collaborative: Boolean(p.collaborative),
        snapshot_id: p.snapshot_id || null,
        tracks: uris.map((uri) => ({ uri }))
      });
    }

    // Export liked tracks
    setProgress(65, 'Exporting liked songs…');
    const likedItems = await window.SMBSpotify.getAllLikedTracks(token);
    const likedIds = [];
    const likedUris = [];
    for (const it of likedItems) {
      if (it && it.track && it.track.id) likedIds.push(it.track.id);
      if (it && it.track && it.track.uri) likedUris.push(it.track.uri);
    }
    out.liked_tracks = uniq(likedIds).map((id) => ({ id }));

    setProgress(95, 'Preparing download…');
    const filename = 'spotmybackup_' + (me.id || 'export') + '_' + new Date().toISOString().slice(0, 10) + '.json';
    download(filename, JSON.stringify(out, null, 2));

    setProgress(100, 'Export complete.');
    setStatus(el.exportStatus, 'Exported ' + out.playlists.length + ' playlists and ' + out.liked_tracks.length + ' liked tracks.');
  }

  async function readImportFile() {
    const f = el.fileImport.files && el.fileImport.files[0];
    if (!f) return null;

    const text = await f.text();
    const json = JSON.parse(text);

    if (!json || json.schema !== 'spotmybackup/v2') {
      throw new Error('Unsupported JSON format. Expected schema spotmybackup/v2');
    }

    return json;
  }

  async function dryRunImport() {
    setStatus(el.importStatus, 'Reading import file…');
    setProgress(1, 'Reading JSON…');

    const data = await readImportFile();
    if (!data) throw new Error('No import file selected.');

    setProgress(5, 'Loading import account…');
    const ident = await ensureIdentity('import');
    if (!ident) throw new Error('Not logged in for import.');

    const token = ident.token;

    setProgress(10, 'Fetching existing playlists…');
    const existing = await window.SMBSpotify.getAllMyPlaylists(token);

    const byName = new Map();
    for (const p of existing) {
      if (!p || !p.name) continue;
      // If duplicates exist, we keep the first one (simple heuristic)
      if (!byName.has(p.name)) byName.set(p.name, p);
    }

    let missingPlaylists = 0;
    let totalTracksToAdd = 0;

    let idx = 0;
    for (const p of data.playlists || []) {
      idx++;
      setProgress(10 + Math.floor((idx / Math.max(1, data.playlists.length)) * 50), 'Comparing: ' + p.name);

      const existingPl = byName.get(p.name);
      if (!existingPl) {
        missingPlaylists++;
        totalTracksToAdd += (p.tracks || []).length;
        continue;
      }

      const items = await window.SMBSpotify.getPlaylistTracks(token, existingPl.id);
      const existingUris = new Set();
      for (const it of items) {
        if (it && it.track && it.track.uri) existingUris.add(it.track.uri);
      }

      for (const t of p.tracks || []) {
        if (t && t.uri && !existingUris.has(t.uri)) totalTracksToAdd++;
      }
    }

    // Liked songs dry run
    setProgress(65, 'Comparing liked songs…');
    const likedExisting = await window.SMBSpotify.getAllLikedTracks(token);
    const likedIds = new Set();
    for (const it of likedExisting) {
      if (it && it.track && it.track.id) likedIds.add(it.track.id);
    }
    let likedToAdd = 0;
    for (const lt of (data.liked_tracks || [])) {
      if (lt && lt.id && !likedIds.has(lt.id)) likedToAdd++;
    }

    setProgress(100, 'Dry run complete.');
    setStatus(el.importStatus,
      'Dry run result:\n' +
      '- Missing playlists to create: ' + missingPlaylists + '\n' +
      '- Playlist tracks to add: ' + totalTracksToAdd + '\n' +
      '- Liked songs to add: ' + likedToAdd
    );
  }

  async function doImport() {
    setStatus(el.importStatus, 'Reading import file…');
    setProgress(1, 'Reading JSON…');

    const data = await readImportFile();
    if (!data) throw new Error('No import file selected.');

    setProgress(5, 'Loading import account…');
    const ident = await ensureIdentity('import');
    if (!ident) throw new Error('Not logged in for import.');

    const token = ident.token;
    const me = ident.me;

    setProgress(10, 'Fetching existing playlists…');
    const existing = await window.SMBSpotify.getAllMyPlaylists(token);
    const byName = new Map();
    for (const p of existing) {
      if (!p || !p.name) continue;
      if (!byName.has(p.name)) byName.set(p.name, p);
    }

    let playlistIndex = 0;
    const playlists = data.playlists || [];
    for (const p of playlists) {
      playlistIndex++;
      setProgress(10 + Math.floor((playlistIndex / Math.max(1, playlists.length)) * 70), 'Importing playlist: ' + p.name);

      let target = byName.get(p.name) || null;
      if (!target) {
        target = await window.SMBSpotify.createPlaylist(token, me.id, {
          name: p.name,
          description: p.description || '',
          public: Boolean(p.public)
        });
        byName.set(p.name, target);
      }

      // Compare existing URIs first (avoid duplicates)
      const items = await window.SMBSpotify.getPlaylistTracks(token, target.id);
      const existingUris = new Set();
      for (const it of items) {
        if (it && it.track && it.track.uri) existingUris.add(it.track.uri);
      }

      const toAdd = [];
      for (const t of (p.tracks || [])) {
        if (t && t.uri && !existingUris.has(t.uri)) toAdd.push(t.uri);
      }

      if (toAdd.length > 0) {
        await window.SMBSpotify.addTracksToPlaylist(token, target.id, toAdd);
      }
    }

    setProgress(90, 'Importing liked songs…');
    const likedIds = (data.liked_tracks || []).map(x => x && x.id).filter(Boolean);
    if (likedIds.length > 0) {
      await window.SMBSpotify.saveLikedTracks(token, likedIds);
    }

    setProgress(100, 'Import complete.');
    setStatus(el.importStatus, 'Import finished. Playlists processed: ' + playlists.length + ', liked tracks processed: ' + likedIds.length);
  }

  function initHandlers() {
    el.btnSaveConfig.addEventListener('click', function () {
      const clientId = (el.clientId.value || '').trim();
      const redirectUri = (el.redirectUri.value || '').trim();
      if (!clientId || !redirectUri) {
        setStatus(el.configStatus, 'Client ID and Redirect URI are required.');
        return;
      }
      saveConfig({ clientId, redirectUri });
      setStatus(el.configStatus, 'Saved.');
    });

    el.btnClearConfig.addEventListener('click', function () {
      clearConfig();
      el.clientId.value = '';
      el.redirectUri.value = '';
      setStatus(el.configStatus, 'Cleared.');
    });

    el.btnLoginExport.addEventListener('click', function () {
      window.SMBAuth.startLogin('export');
    });

    el.btnLoginImport.addEventListener('click', function () {
      window.SMBAuth.startLogin('import');
    });

    el.btnLogoutExport.addEventListener('click', async function () {
      window.SMBAuth.clearRole('export');
      await refreshUi();
    });

    el.btnLogoutImport.addEventListener('click', async function () {
      window.SMBAuth.clearRole('import');
      await refreshUi();
    });

    el.btnExport.addEventListener('click', async function () {
      try {
        await doExport();
      } catch (e) {
        setStatus(el.exportStatus, String(e && e.message ? e.message : e));
      }
    });

    el.fileImport.addEventListener('change', function () {
      setButtonsState({
        exportLoggedIn: Boolean(window.SMBAuth.getRole('export')),
        importLoggedIn: Boolean(window.SMBAuth.getRole('import')),
        importFile: el.fileImport.files && el.fileImport.files.length > 0
      });
    });

    el.btnDryRun.addEventListener('click', async function () {
      try {
        await dryRunImport();
      } catch (e) {
        setStatus(el.importStatus, String(e && e.message ? e.message : e));
      }
    });

    el.btnImport.addEventListener('click', async function () {
      try {
        await doImport();
      } catch (e) {
        setStatus(el.importStatus, String(e && e.message ? e.message : e));
      }
    });
  }

  (async function main() {
    setProgress(0, '');
    initHandlers();
    await refreshUi();
    setStatus(el.configStatus, loadConfig() ? 'Config loaded.' : 'Set Client ID and Redirect URI to begin.');
  })();
})();
