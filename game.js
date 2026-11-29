// Geobouncer gameplay screen.
// Uses things from main.js (same page): room, playerId(), sendToServer(), leaveRoom(),
// lobbyMode, launching, displayName(), closeRoom(), showHud(), onGameStarted, and Leaflet as window.L.
(function () {
  const L = window.L;
  const MAX_KM = 1500;
  const CATCH_KM = 50;
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  const RED = '#e8202a';
  const BLUE = '#4a7ff7';
  const GRAY = '#8d8d8d';
  const HOLD_MS = 900;
  // Mapillary street view. This "client token" is meant to be public (it only allows reading photos).
  const MAPILLARY_TOKEN = 'MLY|29216598141334149|fb983e39e93138bc2c3e301b4e396853';
  const GRAPH = 'https://graph.mapillary.com';

  const $ = (id) => document.getElementById(id);
  const screen = $('game-screen');
  const view = $('game-view');
  const viewRot = $('game-view-rot');
  const viewWait = $('game-view-wait');
  const viewWaitText = $('game-view-wait-text');
  const landing = $('game-landing');
  const landingName = $('game-landing-name');
  const landingPrev = $('game-landing-prev');
  const landingNext = $('game-landing-next');
  const timerEl = $('game-timer');
  const compass = $('game-compass');
  const needle = $('game-needle');
  const mapEl = $('game-map');
  const listBtn = $('game-list-btn');
  const board = $('game-board');
  const boardRound = $('game-board-round');
  const boardList = $('game-board-list');
  const boardLeave = $('game-board-leave');
  const okBtn = $('game-ok');
  const redoBtn = $('game-redo');
  const statusEl = $('game-status');
  const over = $('game-over');
  const overWinner = $('game-over-winner');
  const overMode = $('game-over-mode');
  const overRows = $('game-over-rows');
  const overWait = $('game-over-wait');
  const overLeave = $('game-over-leave');
  const overAgain = $('game-over-again');
  const focusables = [compass, listBtn, okBtn, redoBtn];

  // ---------- Geography ----------
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  function distKm(a, b) {
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
      + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // Point `km` along the great circle from a toward b
  function towards(a, b, km) {
    const total = distKm(a, b);
    if (total <= km) return b;
    const f = km / total;
    const d = total / 6371;
    const [la1, ln1, la2, ln2] = [rad(a.lat), rad(a.lng), rad(b.lat), rad(b.lng)];
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(la1) * Math.cos(ln1) + B * Math.cos(la2) * Math.cos(ln2);
    const y = A * Math.cos(la1) * Math.sin(ln1) + B * Math.cos(la2) * Math.sin(ln2);
    const z = A * Math.sin(la1) + B * Math.sin(la2);
    return { lat: deg(Math.atan2(z, Math.sqrt(x * x + y * y))), lng: deg(Math.atan2(y, x)) };
  }
  // Point `km` away from p, heading `bearing` degrees (0 = north, 90 = east)
  function destination(p, bearing, km) {
    const d = km / 6371;
    const b = rad(bearing);
    const lat1 = rad(p.lat);
    const lng1 = rad(p.lng);
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
    const lng2 = lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
    return { lat: deg(lat2), lng: deg(lng2) };
  }
  // Same spot, with the longitude moved next to `ref` so lines don't wrap the long way round
  function near(p, ref) {
    let lng = p.lng;
    while (lng - ref.lng > 180) lng -= 360;
    while (lng - ref.lng < -180) lng += 360;
    return { lat: p.lat, lng };
  }
  const wrapLng = (lng) => ((((lng + 180) % 360) + 360) % 360) - 180;
  const fmtKm = (km) => (km >= 100 ? Math.round(km).toLocaleString('en-US') : km.toFixed(km < 10 ? 1 : 0)) + 'km';
  const sameSpot = (a, b) => a && b && Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(wrapLng(a.lng) - wrapLng(b.lng)) < 1e-6;

  // Slightly curved path between two spots (the dashed bounce arcs)
  function arcPoints(from, to, steps = 48) {
    const b = near(to, from);
    const dLat = b.lat - from.lat;
    const dLng = b.lng - from.lng;
    if (dLat === 0 && dLng === 0) return [[from.lat, from.lng], [b.lat, b.lng]];
    const bend = 0.18;
    const mid = { lat: (from.lat + b.lat) / 2 - dLng * bend, lng: (from.lng + b.lng) / 2 + dLat * bend };
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      pts.push([
        u * u * from.lat + 2 * u * t * mid.lat + t * t * b.lat,
        u * u * from.lng + 2 * u * t * mid.lng + t * t * b.lng,
      ]);
    }
    return pts;
  }

  // ---------- Who's who ----------
  const me = () => room && room.players.find((p) => p.id === playerId());
  const runnerIds = () => (room && room.runnerIds) || [];
  const isRunnerId = (id) => runnerIds().includes(id);
  function nameOf(id) {
    if (!room) return 'Someone';
    const i = room.players.findIndex((p) => p.id === id);
    return i < 0 ? 'Someone' : displayName(room.players[i], i);
  }
  const youOr = (id, you = 'You') => (id === playerId() ? you : nameOf(id));
  function listNames(names) {
    if (names.length <= 1) return names[0] || '';
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }

  // ---------- Server clock (for the countdown) ----------
  let clockOffset = 0;   // server time - our time
  const serverNow = () => Date.now() + clockOffset;

  // ---------- Left: the view (satellite close-up until street view is set up) ----------
  const viewMap = L.map($('game-view-map'), {
    zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false,
    doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false, zoomSnap: 0,
    fadeAnimation: false, zoomAnimation: false,
  }).setView([0, 0], 3);
  L.tileLayer(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18 }).addTo(viewMap);

  let viewSpot = null;
  let viewZoom = 16;
  let heading = 0;   // which way you're facing, in degrees (0 = north)
  const headings = new Map();   // remembers which way you faced for each runner's view

  function applyHeading() {
    viewRot.style.transform = `translate(-50%, -50%) rotate(${-heading}deg)`;
    needle.style.transform = `rotate(${-heading - 45}deg)`;   // the needle in the icon points north-east
  }
  function showSpot(spot, key) {
    if (streetOn) { setStreetOn(false); streetImage = null; }
    compass.hidden = !spot;
    if (!spot) { viewSpot = null; return; }
    if (!sameSpot(viewSpot, spot)) {
      viewZoom = 16;
      if (!headings.has(key)) headings.set(key, Math.round(Math.random() * 360));   // you land facing a random way
      heading = headings.get(key);
      applyHeading();
    }
    viewSpot = spot;
    viewMap.invalidateSize();
    viewMap.setView([spot.lat, spot.lng], viewZoom, { animate: false });
  }
  function setViewWait(text) {
    viewWaitText.textContent = text || '';
    viewWait.classList.toggle('is-visible', Boolean(text));
  }

  // ---------- Real street view (Mapillary) ----------
  const streetEl = $('game-street');
  let street = null;          // the viewer (made the first time it's needed)
  let streetOn = false;
  let streetImage = null;
  let streetFailed = false;

  function ensureStreet() {
    if (street || streetFailed) return street;
    if (!window.mapillary || !MAPILLARY_TOKEN) {
      console.warn('[Geobouncer] Street view viewer is missing (assets/street.js did not load)');
      streetFailed = true;
      return null;
    }
    try {
      street = new window.mapillary.Viewer({
        accessToken: MAPILLARY_TOKEN,
        container: streetEl,
        // Just the photo: no arrows to walk around, no map, no keyboard moves
        component: {
          cover: false, direction: false, sequence: false, spatial: false, keyboard: false,
          bearing: false, zoom: false, cache: true, attribution: true, image: true, pointer: true,
        },
      });
      street.on('bearing', (e) => {
        if (!streetOn) return;
        heading = e.bearing;
        needle.style.transform = `rotate(${-heading - 45}deg)`;
      });
    } catch (err) {
      console.warn('[Geobouncer] Street view could not start:', err && err.message);
      streetFailed = true;
      street = null;
    }
    return street;
  }

  // Show a street-view photo. Falls back to the satellite close-up (if we know the spot).
  const failedImages = new Set();   // photos that wouldn't load: don't keep retrying them
  function showStreet(imageId, spot, key) {
    const viewer = ensureStreet();
    if (!viewer || failedImages.has(imageId)) {
      if (spot) showSpot(spot, key);
      else { showSpot(null); setViewWait("Street view couldn't load"); }
      return;
    }
    setStreetOn(true);
    compass.hidden = false;
    viewSpot = null;
    if (imageId === streetImage) return;
    streetImage = imageId;
    console.info('[Geobouncer] Opening street view photo', imageId);
    viewer.resize();
    viewer.moveTo(imageId).catch((err) => {
      if (streetImage !== imageId) return;   // already moved on
      console.warn('[Geobouncer] Street view photo failed to load:', imageId, err && err.message);
      failedImages.add(imageId);
      streetImage = null;
      setStreetOn(false);
      if (spot) showSpot(spot, key);
      else setViewWait("Street view couldn't load");
    });
  }
  function setStreetOn(on) {
    streetOn = on;
    streetEl.classList.toggle('is-on', on);
    view.classList.toggle('is-street', on);
  }

  // Ask Mapillary for the photo closest to a spot (preferring 360° ones).
  // Mapillary only allows small search boxes (under 0.001 square degrees, about 3.5 km across),
  // so we try a small box, a bigger one, then the 8 boxes around it (about 10 km across in all).
  const imageCache = new Map();
  let apiDownAt = 0;   // when Mapillary last failed to answer; we wait a minute before trying again
  const apiDown = () => Date.now() - apiDownAt < 60000;

  // half = 0: Mapillary's own "best photo near this point" (closest, recent, 360° preferred)
  async function searchBox(lat, lng, half) {
    const where = half
      ? `bbox=${[lng - half, lat - half, lng + half, lat + half].map((n) => n.toFixed(5)).join(',')}&limit=50`
      : `lat=${lat.toFixed(6)}&lng=${lng.toFixed(6)}&limit=1`;
    const url = `${GRAPH}/images?access_token=${encodeURIComponent(MAPILLARY_TOKEN)}&fields=id,is_pano,computed_geometry,geometry&${where}`;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 8000);   // a stuck search shouldn't eat the turn
    try {
      const res = await fetch(url, { signal: stop.signal });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        console.warn(`[Geobouncer] Mapillary search failed (${res.status}):`, text.slice(0, 300));
        if (res.status >= 500 || res.status === 401 || res.status === 403) apiDownAt = Date.now();
        return [];
      }
      const data = await res.json();
      console.info(`[Geobouncer] Mapillary search near ${lat.toFixed(4)},${lng.toFixed(4)}: ${(data.data || []).length} photos`);
      return (data.data || []).map((im) => {
        const geo = im.computed_geometry || im.geometry;
        if (!geo || !geo.coordinates) return null;
        return { id: im.id, lng: geo.coordinates[0], lat: geo.coordinates[1], pano: Boolean(im.is_pano) };
      }).filter(Boolean);
    } catch (err) {
      console.warn('[Geobouncer] Could not reach Mapillary:', err && (err.name === 'AbortError' ? 'timed out' : err.message));
      apiDownAt = Date.now();   // can't reach Mapillary at all
      return [];
    } finally {
      clearTimeout(timer);
    }
  }
  function closestPhoto(spot, list) {
    if (!list.length) return null;
    list.forEach((im) => { im.km = distKm(spot, im); });
    // A 360° photo wins unless a normal one is much closer
    list.sort((a, b2) => (a.km - (a.pano ? 0.5 : 0)) - (b2.km - (b2.pano ? 0.5 : 0)));
    return list[0];
  }
  async function findImageNear(spot) {
    const key = `${spot.lat.toFixed(3)},${spot.lng.toFixed(3)}`;
    if (imageCache.has(key)) return imageCache.get(key);
    if (apiDown()) return null;
    let found = closestPhoto(spot, await searchBox(spot.lat, spot.lng, 0));
    if (!found && !apiDown()) found = closestPhoto(spot, await searchBox(spot.lat, spot.lng, 0.005));
    if (!found && !apiDown()) found = closestPhoto(spot, await searchBox(spot.lat, spot.lng, 0.0155));
    if (!found && !apiDown()) {
      const ring = [];
      for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) if (dx || dy) ring.push(searchBox(spot.lat + dy * 0.031, spot.lng + dx * 0.031, 0.0155));
      found = closestPhoto(spot, (await Promise.all(ring)).flat());
    }
    if (!apiDown()) imageCache.set(key, found);
    return found;
  }

  // Where a runner really lands: the nearest street-view photo to where they aimed. If there's
  // nothing near (ocean, desert), look back along the shot for the nearest place that has photos.
  async function findLanding(from, target, budgetMs = 12000) {
    const total = distKm(from, target);
    const t0 = Date.now();
    for (const f of [1, 0.95, 0.9, 0.8, 0.7, 0.55, 0.4, 0.25]) {
      if (Date.now() - t0 > budgetMs || apiDown()) break;
      const spot = f === 1 ? target : towards(from, target, total * f);
      const img = await findImageNear(spot);
      if (img) return img;
    }
    return null;
  }

  // The runner's own spot before they bounce: their last landing photo, or the nearest photo
  const lastImageOf = new Map();
  let lookingFor = null;
  function showWhereIAm(m) {
    const known = lastImageOf.get(m.id);
    if (known) { showStreet(known, m.pos, 'me'); return; }
    showSpot(m.pos, 'me');   // satellite until a photo turns up
    const key = `${m.pos.lat},${m.pos.lng}`;
    if (lookingFor === key) return;
    lookingFor = key;
    findImageNear(m.pos).then((img) => {
      if (lookingFor !== key || !img || !room || room.phase !== 'runner' || !isRunnerId(m.id)) return;
      lastImageOf.set(m.id, img.id);
      if (!finding) showStreet(img.id, m.pos, 'me');
    });
  }

  // Drag sideways to look around, scroll to zoom
  let turnPointer = null;
  let turnX = 0;
  let viewKey = null;
  view.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || streetOn || e.target.closest('.game-compass, .game-landing') || !viewSpot) return;
    turnPointer = e.pointerId;
    turnX = e.clientX;
    view.setPointerCapture(e.pointerId);
    view.classList.add('is-dragging');
  });
  view.addEventListener('pointermove', (e) => {
    if (e.pointerId !== turnPointer) return;
    heading = (heading - (e.clientX - turnX) * 0.3 + 360) % 360;
    turnX = e.clientX;
    if (viewKey) headings.set(viewKey, heading);
    applyHeading();
  });
  const endTurn = (e) => {
    if (e.pointerId !== turnPointer) return;
    turnPointer = null;
    view.classList.remove('is-dragging');
  };
  view.addEventListener('pointerup', endTurn);
  view.addEventListener('pointercancel', endTurn);
  view.addEventListener('wheel', (e) => {
    if (!viewSpot || streetOn) return;
    e.preventDefault();
    viewZoom = Math.max(13, Math.min(18.5, viewZoom - Math.sign(e.deltaY) * 0.5));
    viewMap.setView([viewSpot.lat, viewSpot.lng], viewZoom, { animate: false });
  }, { passive: false });

  // Compass: click to face north again (smoothly)
  compass.addEventListener('click', () => {
    if (streetOn && street) {
      street.getCenter().then(([x, y]) => {
        street.setCenter([(((x - heading / 360) % 1) + 1) % 1, y]);   // 360° photos: spin back to north
      }).catch(() => {});
      return;
    }
    const start = heading > 180 ? heading - 360 : heading;
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 600);
      const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      heading = (start * (1 - k) + 360) % 360;
      if (viewKey) headings.set(viewKey, heading);
      applyHeading();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

  // Whose landing you're looking at. With several runners, the arrows flip between them.
  let chosenView = null;
  let landingIds = [];
  function renderTabs(views) {
    landingIds = views.map((v) => v.runnerId);
    landing.hidden = views.length === 0;
    if (!views.length) return;
    const many = views.length > 1;
    landingPrev.hidden = !many;
    landingNext.hidden = !many;
    landingName.textContent = chosenView === playerId() ? 'Your Landing' : `${nameOf(chosenView)}'s Landing`;
  }
  function flipLanding(step) {
    if (landingIds.length < 2) return;
    const i = landingIds.indexOf(chosenView);
    chosenView = landingIds[(i + step + landingIds.length) % landingIds.length];
    render();
  }
  landingPrev.addEventListener('click', () => flipLanding(-1));
  landingNext.addEventListener('click', () => flipLanding(1));

  // ---------- Right: the circle map ----------
  // The circle map can't be zoomed or dragged: it always shows your 1,500 km range
  const map = L.map(mapEl, {
    zoomControl: false, attributionControl: false, doubleClickZoom: false, dragging: false,
    scrollWheelZoom: false, touchZoom: false, boxZoom: false, keyboard: false, zoomSnap: 0, inertia: false,
  }).setView([0, 0], 2);
  L.tileLayer(ESRI + 'World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 13 }).addTo(map);

  const historyLayer = L.layerGroup().addTo(map);
  const pinLayer = L.layerGroup().addTo(map);
  const aimLayer = L.layerGroup().addTo(map);
  const revealLayer = L.layerGroup().addTo(map);

  let center = null;    // your own spot, in the middle of the circle
  let fitZoom = 3;

  // Zoom where 1,500 km reaches the edge of the circle
  function zoomForRange(lat) {
    const radiusPx = mapEl.clientWidth / 2;
    const metersPerPx = (MAX_KM * 1000 * 1.04) / Math.max(radiusPx, 1);
    return Math.log2((156543.03392 * Math.cos(rad(lat))) / metersPerPx);
  }
  // Lock the view onto a spot. (Limits are loosened first: changing them while the map is
  // at another zoom starts an animated zoom that would throw the view off again.)
  function lockView(spot, zoom) {
    map.stop();
    map.setMinZoom(0);
    map.setMaxZoom(18);
    map.setView([spot.lat, spot.lng], zoom, { animate: false });
    map.setMinZoom(zoom);
    map.setMaxZoom(zoom);
  }
  function centerOn(spot) {
    center = spot;
    map.invalidateSize();
    fitZoom = zoomForRange(spot.lat);
    lockView(spot, fitZoom);
  }
  map.on('zoomend', () => { if (!revealing) drawHistory(); });

  function pin(spot, color, size, label) {
    const m = L.circleMarker([spot.lat, spot.lng], {
      radius: size, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1, interactive: Boolean(label),
    });
    if (label) m.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -size - 1], className: 'game-pin-label' });
    return m;
  }
  // Labels for pins that sit on top of each other are merged into one (one name per line)
  function mergedLabels(items) {
    const groups = [];
    for (const it of items) {
      const p = map.latLngToContainerPoint([it.spot.lat, it.spot.lng]);
      const g2 = groups.find((g3) => Math.hypot(g3.p.x - p.x, g3.p.y - p.y) < 14);
      if (g2) g2.labels.push(it.label);
      else groups.push({ p, spot: it.spot, labels: [it.label] });
    }
    return groups;
  }
  const escapeHtml = (t) => String(t).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  function labelAt(spot, labels, size, direction = 'top') {
    L.circleMarker([spot.lat, spot.lng], { radius: 0.1, opacity: 0, fillOpacity: 0, interactive: true })
      .bindTooltip(labels.map(escapeHtml).join('<br>'), {
        permanent: true, direction, offset: [0, direction === 'top' ? -size - 1 : size + 1], className: 'game-pin-label',
      })
      .addTo(pinLayer);
  }

  function kmLabel(points, km, color) {
    // The distance sits halfway along the arc, turned to follow it
    const i = Math.floor(points.length / 2);
    const a = map.latLngToLayerPoint(points[Math.max(0, i - 2)]);
    const b = map.latLngToLayerPoint(points[Math.min(points.length - 1, i + 2)]);
    let angle = deg(Math.atan2(b.y - a.y, b.x - a.x));
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180;
    const html = `<span style="color:${color};transform:translate(-50%,-50%) rotate(${angle}deg) translateY(-0.9em)">${fmtKm(km)}</span>`;
    return L.marker(points[i], { icon: L.divIcon({ className: 'game-km', html, iconSize: [0, 0] }), interactive: false });
  }
  // Runners are blue (you too, when you're running), you're red as a tagger, everyone else gray
  function colorFor(id) {
    if (isRunnerId(id)) return BLUE;
    if (id === playerId()) return RED;
    return GRAY;
  }

  // Dashed arcs: every bounce this round
  function drawHistory() {
    historyLayer.clearLayers();
    if (!room || !center) return;
    for (const h of room.history || []) {
      if (h.round !== room.round) continue;
      const from = near(h.from, center);
      const pts = arcPoints(from, h.to);
      const color = colorFor(h.by);
      L.polyline(pts, { color, weight: 2.4, opacity: 0.7, dashArray: '6 7', lineCap: 'round', interactive: false }).addTo(historyLayer);
      L.circleMarker(pts[0], { radius: 3.5, color, weight: 2, fill: false, opacity: 0.8, interactive: false }).addTo(historyLayer);
      if (h.km) kmLabel(pts, h.km, color).addTo(historyLayer);
    }
  }

  function drawPins() {
    pinLayer.clearLayers();
    if (!room || !center) return;
    // Where the game started
    if (room.startPos) {
      const s = near(room.startPos, center);
      L.circleMarker([s.lat, s.lng], { radius: 6, color: '#000', weight: 2.5, fill: true, fillColor: '#fff', fillOpacity: 1, interactive: true })
        .bindTooltip('Start', { permanent: true, direction: 'bottom', offset: [0, 7], className: 'game-start-label' })
        .addTo(pinLayer);
    }
    const mine = playerId();
    const labelled = [];
    room.players.forEach((p, i) => {
      if (!p.pos || !p.connected || p.id === mine) return;   // your own pin is drawn with the aim
      const spot = near(p.pos, center);
      pin(spot, isRunnerId(p.id) ? BLUE : GRAY, 6).addTo(pinLayer);
      labelled.push({ spot, label: displayName(p, i) });
    });
    mergedLabels(labelled).forEach((g2) => labelAt(g2.spot, g2.labels, 6));
  }

  // ---------- Aiming ----------
  let aim = null;          // where you're aiming (stays put until you pull again or press X)
  let locked = false;      // you held the tick this turn

  function canAim() {
    if (!room || revealing || locked) return false;
    const m = me();
    if (!m || !m.pos || m.hasShot) return false;
    if (room.turnStart && serverNow() < room.turnStart) return false;   // still showing the last result
    if (room.phase === 'runner') return isRunnerId(m.id);
    if (room.phase === 'taggers') return !isRunnerId(m.id);
    return false;
  }

  // Your slingshot: the solid line + filled circle is what you pulled back,
  // the dashed curve + ring is where you'll land (with the distance).
  function drawAim() {
    aimLayer.clearLayers();
    const m = me();
    if (!m || !m.pos || !center) return;
    const from = near(m.pos, center);
    const color = colorFor(m.id);
    if (aim) {
      const pts = arcPoints(from, aim);
      L.polyline(pts, { color, weight: 2.6, opacity: 0.95, dashArray: '6 7', lineCap: 'round', interactive: false }).addTo(aimLayer);
      L.circleMarker(pts[pts.length - 1], { radius: 4.5, color, weight: 2.4, fill: true, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(aimLayer);
      const km = distKm(from, aim);
      if (km > 1) kmLabel(pts, km, color).addTo(aimLayer);
    }
    if (pullEnd) {
      L.polyline([[from.lat, from.lng], [pullEnd.lat, pullEnd.lng]], { color, weight: 3, opacity: 1, interactive: false }).addTo(aimLayer);
      L.circleMarker([pullEnd.lat, pullEnd.lng], { radius: 7, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1, interactive: false }).addTo(aimLayer);
    }
    pin(from, color, 8).addTo(aimLayer);
  }

  // Slingshot: drag back from your pin. You fly the opposite way, twice as far as you pulled
  // (on screen). The edge of the circle is 1,500 km, so half-way to the edge is a full pull.
  let pullEnd = null;   // the end of the pulled-back line
  function aimFromPull(dx, dy) {
    const m = me();
    if (!m || !center) return;
    const from = near(m.pos, center);
    const pinPx = map.latLngToContainerPoint([from.lat, from.lng]);
    const maxPull = mapEl.clientWidth / 4;
    const len = Math.hypot(dx, dy);
    if (len > maxPull) { dx *= maxPull / len; dy *= maxPull / len; }
    const endLL = map.containerPointToLatLng(pinPx.add([dx, dy]));
    const landLL = map.containerPointToLatLng(pinPx.subtract([dx * 2, dy * 2]));
    pullEnd = near({ lat: endLL.lat, lng: endLL.lng }, from);
    let land = near({ lat: Math.max(-85, Math.min(85, landLL.lat)), lng: landLL.lng }, from);
    if (distKm(from, land) > MAX_KM) land = near(towards(from, land, MAX_KM), from);
    aim = len < 3 ? null : land;
    if (!aim) pullEnd = null;
    drawAim();
    updateButtons();
  }

  // Drag anywhere on the circle map to pull the slingshot back from your pin
  let pullPointer = null;
  function pullFromEvent(e) {
    const m = me();
    if (!m || !center) return;
    const from = near(m.pos, center);
    const pinPx = map.latLngToContainerPoint([from.lat, from.lng]);
    const p = map.mouseEventToContainerPoint(e);
    aimFromPull(p.x - pinPx.x, p.y - pinPx.y);
  }
  mapEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !canAim()) return;
    pullPointer = e.pointerId;
    mapEl.setPointerCapture(e.pointerId);
    mapEl.classList.add('is-pulling');
    pullFromEvent(e);
  });
  mapEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pullPointer || !canAim()) return;
    pullFromEvent(e);
  });
  const letGo = (e) => {
    if (e.pointerId !== pullPointer) return;
    pullPointer = null;   // the aim stays where you left it
    mapEl.classList.remove('is-pulling');
  };
  mapEl.addEventListener('pointerup', letGo);
  mapEl.addEventListener('pointercancel', letGo);

  let lastFrame = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    lastFrame = now;
    if (!visible) return;
    tickTimer();
  }
  requestAnimationFrame(frame);

  redoBtn.addEventListener('click', () => {
    if (!canAim()) return;
    aim = null;
    pullEnd = null;
    drawAim();
    updateButtons();
  });

  // Hold the tick to lock in
  let holdTimer = null;
  function startHold(e) {
    if (okBtn.disabled || locked) return;
    if (e && e.pointerId !== undefined) okBtn.setPointerCapture(e.pointerId);
    okBtn.classList.add('is-holding');
    clearTimeout(holdTimer);
    holdTimer = setTimeout(commit, HOLD_MS);
  }
  function cancelHold() {
    clearTimeout(holdTimer);
    if (!locked) okBtn.classList.remove('is-holding');
  }
  okBtn.addEventListener('pointerdown', startHold);
  okBtn.addEventListener('pointerup', cancelHold);
  okBtn.addEventListener('pointercancel', cancelHold);
  okBtn.addEventListener('lostpointercapture', cancelHold);
  okBtn.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); startHold(); } });
  okBtn.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') cancelHold(); });

  let finding = false;   // runner: looking for the street-view photo to land on
  function commit() {
    if (!aim || !canAim()) { cancelHold(); return; }
    locked = true;
    okBtn.classList.remove('is-holding');
    const m = me();
    if (room.phase === 'runner' && m && MAPILLARY_TOKEN) {
      // Runners land on the nearest real street-view photo, so taggers have something to look at
      const target = { lat: aim.lat, lng: wrapLng(aim.lng) };
      const from = m.pos;
      finding = true;
      updateButtons();
      render();
      // Don't search past the clock (keep ~1.5 s to send the bounce)
      const left = room.deadline ? room.deadline - serverNow() : 60000;
      findLanding(from, target, Math.max(1500, Math.min(12000, left - 1500))).then((img) => {
        finding = false;
        console.info('[Geobouncer] Runner landing photo:', img ? `${img.id} (${img.pano ? '360°' : 'flat'}, ${img.km.toFixed(2)} km from the search spot)` : 'none found, using satellite');
        if (img) {
          lastImageOf.set(m.id, img.id);
          sendToServer({ type: 'shoot', lat: img.lat, lng: wrapLng(img.lng), imageId: img.id });
        } else {
          sendToServer({ type: 'shoot', ...target });   // nowhere with photos: the satellite view stands in
        }
        render();
      });
      return;
    }
    sendToServer({ type: 'shoot', lat: aim.lat, lng: wrapLng(aim.lng) });
    updateButtons();
    render();
  }

  function updateButtons() {
    const can = canAim();
    okBtn.disabled = !can || !aim;
    redoBtn.disabled = !can || !aim;
    okBtn.classList.toggle('is-locked', locked);
    mapEl.classList.toggle('can-aim', can);
  }

  // ---------- Countdown ----------
  let shownSeconds = null;
  let shownText = '';
  function writeBottom(text, low) {
    if (text === shownText) return;
    shownText = text;
    statusEl.textContent = text;
    statusEl.classList.toggle('is-low', Boolean(low));
  }
  function tickTimer() {
    timerEl.hidden = true;
    if (notice) { writeBottom(notice, true); return; }
    if (!room || !visible || room.phase === 'over' || room.phase === 'lobby') { writeBottom(''); return; }
    const round = `Round ${room.round}`;
    if (revealing || !room.deadline) { shownSeconds = null; writeBottom(round); return; }
    const now = serverNow();
    const total = room.deadline - (room.turnStart || room.deadline);
    const left = now < room.turnStart ? total : Math.max(0, room.deadline - now);
    // Out of time: send what you've got. Runners send a bit early (finding the photo takes a moment),
    // and a runner who never aimed gets a random bounce.
    if (canAim() && now >= (room.turnStart || 0)) {
      const runnerTurn = room.phase === 'runner';
      if (runnerTurn && left <= 6000) {
        if (!aim) {
          const a = Math.random() * Math.PI * 2;
          const pull = (0.55 + Math.random() * 0.45) * (mapEl.clientWidth / 4);
          aimFromPull(Math.cos(a) * pull, Math.sin(a) * pull);
        }
        commit();
      } else if (!runnerTurn && left <= 350 && aim) commit();
    }
    const secs = Math.ceil(left / 1000);
    shownSeconds = secs;
    const clock = secs >= 60 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : `0:${String(secs).padStart(2, '0')}`;
    writeBottom(`${round} · ${clock}`, secs <= 5);
  }

  // ---------- Player list ----------
  const MODE_NAMES = { bounces: 'Most Bounces', catches: 'Most Catches', points: 'Most Points' };
  const SCORE_WORD = { bounces: ['Bounce', 'Bounces'], catches: ['Catch', 'Catches'], points: ['Point', 'Points'] };
  const TICK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  // Tagger: a map pin. Runner: a person standing on a ring.
  const TAGGER_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 12q.83 0 1.41-.59T14 10t-.59-1.41T12 8t-1.41.59T10 10t.59 1.41T12 12Zm0 9.63q-.2 0-.4-.08t-.35-.2Q7.6 18.13 5.8 15.36T4 10.2q0-3.75 2.41-5.98T12 2t5.59 2.22T20 10.2q0 2.4-1.8 5.16t-5.45 5.99q-.15.13-.35.2t-.4.08Z"/></svg>';
  const RUNNER_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12,23q-4.65,0-7.83-1.74T1,17q0-0.73 0.3-1.41t0.88-1.34t1.41-1.16q0.84-0.51 1.89-0.94Q5.85,12 6.21,12.19T6.7,12.77q0.13,0.38-0.06,0.74T6.08,14.05q-0.7,0.28-1.26,0.61T3.85,15.4q-0.42,0.4-0.64,0.81T3,17q0,1.6 2.7,2.8T12,21t6.3-1.2T21,17q0-0.38-0.21-0.79T20.15,15.4q-0.4-0.4-0.96-0.74t-1.26-0.61q-0.38-0.17-0.56-0.54T17.3,12.77q0.13-0.4 0.49-0.59t0.74-0.04q0.93,0.38 1.69,0.84T21.55,14q0.73,0.67 1.090,1.44T23,17q0,2.52-3.17,4.26T12,23Zm-2-4q-0.42,0-0.71-0.29Q9,18.43 9,18V8H5Q4.58,8 4.29,7.71Q4,7.43 4,7T4.29,6.29T5,6H19q0.43,0 0.71,0.29T20,7T19.71,7.71T19,8H15V18q0,0.43-0.29,0.71T14,19t-0.71-0.29Q13,18.43 13,18V14H11v4q0,0.43-0.29,0.71T10,19ZM12,5q-0.82,0-1.41-0.59T10,3q0-0.83 0.59-1.41T12,1t1.41,0.59T14,3q0,0.82-0.59,1.41T12,5Z"/></svg>';

  function renderBoard() {
    if (!room) return;
    const mode = room.settings.mode;
    boardRound.textContent = `Round ${room.round}`;
    boardList.innerHTML = '';
    const mine = playerId();
    room.players.forEach((p, i) => {
      const li = document.createElement('li');
      li.className = 'game-board-row' + (p.connected ? '' : ' is-gone');
      const name = document.createElement('span');
      name.className = 'game-board-name';
      const b = document.createElement('b');
      b.textContent = displayName(p, i) + (p.id === mine ? ' (you)' : '');
      name.appendChild(b);
      // Right side: tick (locked in this turn) · role icon · score
      const right = document.createElement('span');
      right.className = 'game-board-right';
      if (p.hasShot && p.connected) {
        const tick = document.createElement('span');
        tick.className = 'game-board-icon game-board-tick';
        tick.title = 'Locked in';
        tick.innerHTML = TICK_SVG;
        right.appendChild(tick);
      }
      const roleIcon = document.createElement('span');
      roleIcon.className = 'game-board-icon';
      roleIcon.title = isRunnerId(p.id) ? 'Runner' : 'Tagger';
      roleIcon.innerHTML = isRunnerId(p.id) ? RUNNER_SVG : TAGGER_SVG;
      const score = document.createElement('span');
      score.className = 'game-board-score';
      const n = p.stats[mode];
      score.textContent = `${n} ${SCORE_WORD[mode][n === 1 ? 0 : 1]}`;
      right.append(roleIcon, score);
      li.append(name, right);
      boardList.appendChild(li);
    });
  }
  function setBoardOpen(open) {
    listBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      board.hidden = false;
      renderBoard();
      requestAnimationFrame(() => board.classList.add('is-open'));
    } else {
      board.classList.remove('is-open');
      setTimeout(() => { if (!board.classList.contains('is-open')) board.hidden = true; }, 350);
    }
  }
  listBtn.addEventListener('click', () => setBoardOpen(board.hidden || !board.classList.contains('is-open')));
  document.addEventListener('pointerdown', (e) => {
    if (!board.hidden && !board.contains(e.target) && !listBtn.contains(e.target)) setBoardOpen(false);
  });

  // ---------- Status line ----------
  // The bottom line only shows the round and the clock. A notice (lost connection, old server)
  // replaces it until it's cleared.
  let notice = '';
  function setStatus() { /* turn messages are no longer shown at the bottom */ }
  function setNotice(text) {
    notice = text || '';
    shownSeconds = null;
    tickTimer();
  }

  // ---------- Showing a turn ----------
  let visible = false;
  let turnKey = '';       // phase + round + bounce: when it changes, a new turn started
  let revealing = false;
  let shownSeq = 0;

  function render() {
    if (!room || !visible || revealing) return;
    const m = me();
    if (!m) return;
    const amRunner = isRunnerId(m.id);
    const runners = runnerIds();
    const runnerNames = listNames(runners.map((id) => youOr(id, 'you')));
    const prefix = `Round ${room.round} · Bounce ${room.bounceInRound + 1} — `;

    const key = `${room.phase}|${room.round}|${room.bounceInRound}`;
    if (key !== turnKey) {
      turnKey = key;
      aim = null;
      pullEnd = null;
      locked = false;
      okBtn.classList.remove('is-holding');
      headings.clear();
      chosenView = null;
      finding = false;
      if (m.pos) centerOn(m.pos);
    }
    if (m.hasShot) {
      locked = true;
      if (m.shot && m.shot.to && !aim && center) aim = near(m.shot.to, center);
    }

    // Left side
    const views = room.phase === 'taggers' ? (room.views || []) : [];
    // Remember the photo of every landing we've been shown (a runner sees theirs again next turn)
    views.forEach((v) => { if (v.imageId) lastImageOf.set(v.runnerId, v.imageId); });
    if (room.phase === 'runner') {
      renderTabs([]);
      if (amRunner) {
        if (finding) setViewWait('Finding street view…');
        else setViewWait('');
        viewKey = 'me';
        showWhereIAm(m);
      } else { setViewWait(runners.length > 1 ? `${runnerNames} are bouncing…` : `${runnerNames} is bouncing…`); showSpot(null); }
    } else if (room.phase === 'taggers') {
      if (!views.some((v) => v.runnerId === chosenView)) chosenView = views.some((v) => v.runnerId === m.id) ? m.id : (views[0] && views[0].runnerId);
      renderTabs(views);
      const v = views.find((x) => x.runnerId === chosenView);
      viewKey = chosenView;
      if (v && v.imageId) { if (!failedImages.has(v.imageId)) setViewWait(''); showStreet(v.imageId, v.spot, chosenView); }
      else { setViewWait(v && v.spot ? '' : 'Loading the view…'); showSpot(v && v.spot, chosenView); }
    } else {
      renderTabs([]);
    }

    // Status line
    const waitingForStart = room.turnStart && serverNow() < room.turnStart;
    if (room.phase === 'runner') {
      if (amRunner) setStatus(prefix + (locked ? 'Bounced! Waiting for the taggers…' : 'Bounce away! Drag back on the map to aim, then hold ✓.'));
      else setStatus(prefix + `${runnerNames} ${runners.length > 1 ? 'are' : 'is'} running. Get ready to chase!`);
    } else if (room.phase === 'taggers') {
      const taggers = room.players.filter((p) => p.connected && !isRunnerId(p.id));
      const done = taggers.filter((p) => p.hasShot).length;
      if (amRunner) setStatus(prefix + `Hiding… ${done}/${taggers.length} taggers locked in`);
      else if (locked) setStatus(prefix + `Locked in! Waiting for the others (${done}/${taggers.length})`);
      else setStatus(prefix + `Where did ${runners.length > 1 ? 'the runners' : runnerNames} land? Drag back on the map to aim, then hold ✓.`);
    }
    if (waitingForStart) setStatus(prefix + 'Get ready…');

    drawHistory();
    drawPins();
    drawAim();
    updateButtons();
    if (!board.hidden) renderBoard();
    if (room.phase === 'over') showOver();
  }

  // ---------- Reveal: everyone's shots fly, then the runners show up ----------
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  function animateLine(points, style, ms) {
    const line = L.polyline([points[0]], style).addTo(revealLayer);
    return new Promise((resolve) => {
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / ms);
        const k = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        line.setLatLngs(points.slice(0, Math.max(2, Math.ceil(k * points.length))));
        if (t < 1) requestAnimationFrame(step);
        else resolve(line);
      };
      requestAnimationFrame(step);
    });
  }

  async function playReveal(result) {
    revealing = true;
    locked = false;
    aim = null;
    pullEnd = null;
    pullPointer = null;
    okBtn.classList.remove('is-holding', 'is-locked');
    setBoardOpen(false);
    aimLayer.clearLayers();
    pinLayer.clearLayers();
    historyLayer.clearLayers();
    revealLayer.clearLayers();
    renderTabs([]);
    updateButtons();
    okBtn.disabled = true;
    redoBtn.disabled = true;
    setStatus('Everyone is shooting…', true);

    const runners = result.runners || [];
    const base = center || (runners[0] && runners[0].pos) || (result.shots[0] && result.shots[0].from) || { lat: 0, lng: 0 };
    const spots = [];
    const flights = result.shots.filter((s) => !sameSpot(s.from, s.to)).map((s) => {
      const from = near(s.from, base);
      const pts = arcPoints(from, s.to);
      spots.push(from, near(s.to, from));
      return { s, pts, color: s.id === playerId() ? RED : GRAY };   // colors from this turn, not the next
    });
    const runnerSpots = runners.map((r) => ({ id: r.id, spot: near(r.pos, base) }));
    runnerSpots.forEach((r) => spots.push(r.spot));

    // Zoom out to fit everything
    map.setMinZoom(0);
    map.setMaxZoom(9);
    if (spots.length) {
      const bounds = L.latLngBounds(spots.map((p) => [p.lat, p.lng]));
      const pad = mapEl.clientWidth * 0.22;
      map.flyToBounds(bounds, { padding: [pad, pad], duration: 0.8, maxZoom: 9 });
      await wait(850);
    }
    flights.forEach((f) => pin(L.latLng(f.pts[0][0], f.pts[0][1]), f.color, 5).addTo(revealLayer));

    // Every tagger's shot flies at the same time
    await Promise.all(flights.map((f) => animateLine(f.pts, { color: f.color, weight: 3, opacity: 0.9, interactive: false }, 1300)));
    const shotLabels = [];
    result.shots.forEach((s) => {
      const color = s.id === playerId() ? RED : GRAY;
      const end = near(s.to, base);
      pin(end, color, 6).addTo(revealLayer);
      shotLabels.push({ spot: end, label: s.km === null || s.km === undefined ? youOr(s.id) : `${youOr(s.id)} · ${fmtKm(s.km)}` });
    });
    mergedLabels(shotLabels).forEach((g2) => {
      L.circleMarker([g2.spot.lat, g2.spot.lng], { radius: 0.1, opacity: 0, fillOpacity: 0 })
        .bindTooltip(g2.labels.map(escapeHtml).join('<br>'), { permanent: true, direction: 'top', offset: [0, -7], className: 'game-pin-label' })
        .addTo(revealLayer);
    });
    await wait(350);

    // Then each runner's own bounce draws in, and they appear with the 50 km catch zone
    const hops = runnerSpots.map((r) => {
      const hop = [...(room.history || [])].reverse().find((h) => h.role === 'runner' && h.by === r.id && sameSpot(h.to, r.spot));
      return { ...r, from: hop ? near(hop.from, base) : null };
    });
    await Promise.all(hops.filter((h) => h.from).map((h) => {
      pin(h.from, BLUE, 5).addTo(revealLayer);
      return animateLine(arcPoints(h.from, h.spot), { color: BLUE, weight: 3, opacity: 0.9, dashArray: '6 7', interactive: false }, 1000);
    }));
    hops.forEach((h) => {
      L.circle([h.spot.lat, h.spot.lng], {
        radius: CATCH_KM * 1000, color: BLUE, weight: 1.5, fillColor: BLUE, fillOpacity: 0.15, interactive: false,
      }).addTo(revealLayer);
      pin(h.spot, BLUE, 8, youOr(h.id)).addTo(revealLayer);
    });
    if (runners[0] && !streetOn) { setViewWait(''); viewKey = 'reveal'; showSpot(runners[0].pos, 'reveal'); }

    // What happened
    const parts = [];
    for (const c of result.catches || []) parts.push(`${youOr(c.by)} caught ${youOr(c.runnerId, 'you')}! (${fmtKm(c.km)})`);
    const escaped = runners.filter((r) => !(result.catches || []).some((c) => c.runnerId === r.id));
    if (escaped.length) {
      const names = listNames(escaped.map((r) => youOr(r.id)));
      const closest = result.shots.find((s) => s.km !== null && s.km !== undefined && escaped.some((r) => r.id === s.near));
      parts.push(`${names} escaped!${closest && !(result.catches || []).length ? ` Closest was ${youOr(closest.id, 'you')}, ${fmtKm(closest.km)} away.` : ''}`);
    }
    setStatus(parts.join(' · '), true);
    await wait(3600);

    revealLayer.clearLayers();
    revealing = false;
    turnKey = '';   // redraw the next turn from scratch
    render();
  }

  // ---------- Game over ----------
  function showOver() {
    if (!over.hidden) { fillOver(); return; }
    setBoardOpen(false);
    fillOver();
    over.hidden = false;
    requestAnimationFrame(() => over.classList.add('is-visible'));
  }
  function fillOver() {
    const mode = room.settings.mode;
    const winners = room.winners || [];
    const names = winners.map(nameOf);
    overWinner.textContent = names.length === 0 ? 'Nobody wins'
      : names.length === 1 ? `${winners[0] === playerId() ? 'You win' : names[0] + ' wins'}!`
        : `${listNames(names)} tie!`;
    overMode.textContent = MODE_NAMES[mode];
    over.querySelectorAll('th[data-col]').forEach((th) => th.classList.toggle('is-mode', th.dataset.col === mode));
    const rows = room.players.map((p, i) => ({ p, i })).sort((a, b) => b.p.stats[mode] - a.p.stats[mode]);
    overRows.innerHTML = '';
    rows.forEach(({ p, i }, rank) => {
      const tr = document.createElement('tr');
      if (winners.includes(p.id)) tr.className = 'is-winner';
      const cells = [rank + 1, displayName(p, i) + (p.id === playerId() ? ' (you)' : ''), p.stats.bounces, p.stats.catches, p.stats.points];
      cells.forEach((v, c) => {
        const td = document.createElement('td');
        td.textContent = v;
        if (['bounces', 'catches', 'points'][c - 2] === mode) td.className = 'is-mode';
        tr.appendChild(td);
      });
      overRows.appendChild(tr);
    });
    const isHost = room.hostId === playerId();
    overAgain.hidden = !isHost;
    overWait.hidden = isHost;
    setStatus('');
  }
  function hideOver() {
    over.classList.remove('is-visible');
    over.hidden = true;
  }
  overAgain.addEventListener('click', () => sendToServer({ type: 'playAgain' }));
  overLeave.addEventListener('click', () => leaveGame());
  boardLeave.addEventListener('click', () => leaveGame());

  // ---------- Show / hide ----------
  function show() {
    if (visible) return;
    visible = true;
    turnKey = '';
    locked = false;
    aim = null;
    shownSeq = room.lastResult ? room.lastResult.seq || 0 : 0;   // don't replay an old result
    hideOver();
    screen.classList.add('is-visible');
    screen.setAttribute('aria-hidden', 'false');
    focusables.forEach((el) => el.removeAttribute('tabindex'));
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    // Maps measure themselves once the screen is on
    requestAnimationFrame(() => {
      map.invalidateSize();
      viewMap.invalidateSize();
      render();
    });
  }
  function hide() {
    if (!visible) return;
    visible = false;
    revealing = false;
    clearTimeout(holdTimer);
    setBoardOpen(false);
    screen.classList.remove('is-visible');
    screen.setAttribute('aria-hidden', 'true');
    focusables.forEach((el) => el.setAttribute('tabindex', '-1'));
    setTimeout(() => { if (!visible) { hideOver(); revealLayer.clearLayers(); } }, 500);
    notice = '';
  }

  // Leave in the middle of a game (or from the results): back where you came from
  function leaveGame() {
    hide();
    if (lobbyMode === 'joined') {
      closeRoom();
      return;
    }
    leaveRoom();
    document.getElementById('launch-actions').classList.remove('is-visible');
    document.getElementById('launch-screen').classList.remove('is-lobby', 'is-active', 'is-leaving', 'is-joined', 'has-panel', 'panel-closed', 'panel-settled');
    if (window.openMap) window.openMap();
    showHud();
    launching = false;
  }

  // Every state update from the server comes through here
  function onState(state) {
    if (!state) return;
    if (Number.isFinite(state.now)) clockOffset = state.now - Date.now();
    if (state.phase === 'lobby') {
      if (visible) hide();   // the host pressed Play Again: back to the lobby
      return;
    }
    show();
    // A game from an old server (before several runners) has no runner list
    if (!Array.isArray(state.runnerIds)) {
      setViewWait('The game server needs updating: run server/setup-server.bat, then reload.');
      setNotice('Server needs updating');
      return;
    }
    if (notice === 'Server needs updating') setNotice('');
    const result = state.lastResult;
    if (result && result.seq && result.seq > shownSeq) {
      shownSeq = result.seq;
      playReveal(result);
      return;
    }
    render();
  }

  // When the "Get ready" pause ends, redraw so aiming wakes up
  setInterval(() => {
    if (visible && !revealing && room && room.turnStart && Math.abs(serverNow() - room.turnStart) < 600) render();
  }, 250);

  window.addEventListener('resize', () => {
    if (!visible || revealing || !center) return;
    map.invalidateSize();
    viewMap.invalidateSize();
    fitZoom = zoomForRange(center.lat);
    lockView(center, fitZoom);
    if (viewSpot) viewMap.setView([viewSpot.lat, viewSpot.lng], viewZoom, { animate: false });
    if (street && streetOn) street.resize();
  });

  window.Game = {
    onState,
    hide,
    lost() { if (visible) setNotice('Lost connection to the game server'); },
  };
}());
