(function () {
  const API = 'https://api.spotify.com/v1';

  async function request({ method, url, token, body, query }) {
    const fullUrl = url.startsWith('http') ? url : API + url;
    const u = new URL(fullUrl);
    if (query) {
      Object.keys(query).forEach((k) => {
        if (query[k] !== undefined && query[k] !== null) u.searchParams.set(k, String(query[k]));
      });
    }

    const res = await fetch(u.toString(), {
      method,
      headers: {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined
    });

    if (res.status === 204) return null;

    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }

    if (!res.ok) {
      const msg = (data && data.error && data.error.message) ? data.error.message : String(data);
      const err = new Error('Spotify API error ' + res.status + ': ' + msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  async function getMe(token) {
    return request({ method: 'GET', url: '/me', token });
  }

  async function pagedGetItems({ token, url, itemKey }) {
    const out = [];
    let next = url;
    while (next) {
      const data = await request({ method: 'GET', url: next, token });
      const items = (data && data[itemKey]) ? data[itemKey] : (data && data.items ? data.items : []);
      out.push(...items);
      next = data && data.next ? data.next : null;
    }
    return out;
  }

  async function getAllMyPlaylists(token) {
    return pagedGetItems({ token, url: '/me/playlists?limit=50', itemKey: 'items' });
  }

  async function getPlaylistTracks(token, playlistId) {
    // Note: items[].track can be null.
    const items = await pagedGetItems({ token, url: '/playlists/' + encodeURIComponent(playlistId) + '/tracks?limit=100', itemKey: 'items' });
    return items;
  }

  async function getAllLikedTracks(token) {
    const items = await pagedGetItems({ token, url: '/me/tracks?limit=50', itemKey: 'items' });
    return items;
  }

  async function createPlaylist(token, userId, { name, description, public: isPublic }) {
    return request({
      method: 'POST',
      url: '/users/' + encodeURIComponent(userId) + '/playlists',
      token,
      body: {
        name,
        description: description || '',
        public: Boolean(isPublic)
      }
    });
  }

  function chunk(arr, size) {
    const out = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
  }

  async function addTracksToPlaylist(token, playlistId, uris) {
    // Spotify allows up to 100 URIs per request
    const batches = chunk(uris, 100);
    for (const batch of batches) {
      await request({
        method: 'POST',
        url: '/playlists/' + encodeURIComponent(playlistId) + '/tracks',
        token,
        body: { uris: batch }
      });
    }
  }

  async function saveLikedTracks(token, ids) {
    // Up to 50 ids per request
    const batches = chunk(ids, 50);
    for (const batch of batches) {
      await request({ method: 'PUT', url: '/me/tracks', token, query: { ids: batch.join(',') } });
    }
  }

  window.SMBSpotify = {
    request,
    getMe,
    getAllMyPlaylists,
    getPlaylistTracks,
    getAllLikedTracks,
    createPlaylist,
    addTracksToPlaylist,
    saveLikedTracks,
    chunk
  };
})();
