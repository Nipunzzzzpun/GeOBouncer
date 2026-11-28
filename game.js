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

  const $ = (id) => document.getElementById(id);
  const screen = $('game-screen');
  const view = $('game-view');
  const viewRot = $('game-view-rot');
  const viewWait = $('game-view-wait');
  const viewWaitText = $('game-view-wait-text');
  const tabs = $('game-tabs');
  const timerEl = $('game-timer');
  const compass = $('game-compass');
  const needle = $('game-needle');
  const mapEl = $('game-map');
  const stick = $('game-stick');
  const knob = $('game-stick-knob');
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
  const focusables = [compass, stick, listBtn, okBtn, redoBtn];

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

  // Drag sideways to look around, scroll to zoom
  let turnPointer = null;
  let turnX = 0;
  let viewKey = null;
  view.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.game-compass, .game-tabs') || !viewSpot) return;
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
    if (!viewSpot) return;
    e.preventDefault();
    viewZoom = Math.max(13, Math.min(18.5, viewZoom - Math.sign(e.deltaY) * 0.5));
    viewMap.setView([viewSpot.lat, viewSpot.lng], viewZoom, { animate: false });
  }, { passive: false });

  // Compass: click to face north again (smoothly)
  compass.addEventListener('click', () => {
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

  // Several runners: a tab for each one's view
  let chosenView = null;
  function renderTabs(views) {
    const show = views.length > 1;
    tabs.hidden = !show;
    if (!show) return;
    tabs.innerHTML = '';
    views.forEach((v) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'game-tab';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(v.runnerId === chosenView));
      b.textContent = youOr(v.runnerId, 'You');
      b.addEventListener('click', () => { chosenView = v.runnerId; render(); });
      tabs.appendChild(b);
    });
  }

  // ---------- Right: the circle map ----------
  const map = L.map(mapEl, {
    zoomControl: false, attributionControl: false, doubleClickZoom: false,
    boxZoom: false, keyboard: false, zoomSnap: 0, zoomDelta: 0.5, wheelPxPerZoomLevel: 90,
    inertia: false,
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
  function centerOn(spot) {
    center = spot;
    map.invalidateSize();
    fitZoom = zoomForRange(spot.lat);
    map.setMinZoom(fitZoom - 0.5);
    map.setView([spot.lat, spot.lng], fitZoom, { animate: false });
  }
  map.on('zoomend', () => { if (!revealing) drawHistory(); });

  function pin(spot, color, size, label) {
    const m = L.circleMarker([spot.lat, spot.lng], {
      radius: size, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1, interactive: Boolean(label),
    });
    if (label) m.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -size - 1], className: 'game-pin-label' });
    return m;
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
  function colorFor(id) {
    if (id === playerId()) return RED;
    if (isRunnerId(id)) return BLUE;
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
    const mine = playerId();
    room.players.forEach((p, i) => {
      if (!p.pos || !p.connected || p.id === mine) return;   // your own pin is drawn with the aim
      pin(near(p.pos, center), isRunnerId(p.id) ? BLUE : GRAY, 6, displayName(p, i)).addTo(pinLayer);
    });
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

  function drawAim() {
    aimLayer.clearLayers();
    const m = me();
    if (!m || !m.pos || !center) return;
    const from = near(m.pos, center);
    if (aim) {
      L.polyline([[from.lat, from.lng], [aim.lat, aim.lng]], { color: RED, weight: 3, opacity: 1, interactive: false }).addTo(aimLayer);
      L.circleMarker([aim.lat, aim.lng], { radius: 5, color: '#fff', weight: 2, fillColor: RED, fillOpacity: 1, interactive: false }).addTo(aimLayer);
    }
    pin(from, RED, 7).addTo(aimLayer);
  }

  // Move the aim by a number of screen pixels (so zooming in gives finer control)
  function nudgeAim(dx, dy) {
    const m = me();
    if (!m || !center) return;
    const from = near(m.pos, center);
    const start = aim || from;
    const p = map.latLngToContainerPoint([start.lat, start.lng]).add([dx, dy]);
    const ll = map.containerPointToLatLng(p);
    let next = near({ lat: Math.max(-85, Math.min(85, ll.lat)), lng: ll.lng }, from);
    if (distKm(from, next) > MAX_KM) next = near(towards(from, next, MAX_KM), from);
    aim = next;
    drawAim();
    updateButtons();
    keepAimInView();
  }
  // If the aim gets near the edge of the circle, slide the map along with it
  function keepAimInView() {
    if (!aim) return;
    const size = mapEl.clientWidth;
    const p = map.latLngToContainerPoint([aim.lat, aim.lng]);
    const c = size / 2;
    const dx = p.x - c;
    const dy = p.y - c;
    const dist = Math.hypot(dx, dy);
    const limit = c * 0.78;
    if (dist > limit) map.panBy([(dx / dist) * (dist - limit), (dy / dist) * (dist - limit)], { animate: false });
  }

  // ---------- Joystick (slingshot: pull back, the aim goes the other way) ----------
  const stickTarget = { x: 0, y: 0 };   // where your finger is (-1..1)
  const stickPos = { x: 0, y: 0 };      // where the knob is drawn (follows smoothly)
  let stickPointer = null;
  const keys = new Set();
  let lastFrame = 0;

  function stickFromEvent(e) {
    const box = stick.getBoundingClientRect();
    const r = box.width / 2;
    let x = (e.clientX - (box.left + r)) / (r * 0.62);   // the knob can travel ~62% of the radius
    let y = (e.clientY - (box.top + r)) / (r * 0.62);
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    stickTarget.x = x;
    stickTarget.y = y;
  }
  stick.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !canAim()) return;
    stickPointer = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    stick.classList.add('is-pulling');
    stickFromEvent(e);
  });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickPointer) stickFromEvent(e); });
  const letGo = (e) => {
    if (e.pointerId !== stickPointer) return;
    stickPointer = null;
    stickTarget.x = 0;
    stickTarget.y = 0;   // the knob springs back; the aim stays where it is
    stick.classList.remove('is-pulling');
  };
  stick.addEventListener('pointerup', letGo);
  stick.addEventListener('pointercancel', letGo);

  // Arrow keys / WASD move the aim directly
  const KEY_DIRS = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
  document.addEventListener('keydown', (e) => {
    if (!visible || !KEY_DIRS[e.code] || e.target.closest('input, textarea')) return;
    e.preventDefault();
    keys.add(e.code);
  });
  document.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - (lastFrame || now)) / 1000);
    lastFrame = now;
    if (!visible) return;

    // Knob glides toward your finger (and back to the middle when you let go)
    const follow = 1 - Math.pow(0.0001, dt);   // smooth, same feel at any frame rate
    stickPos.x += (stickTarget.x - stickPos.x) * follow;
    stickPos.y += (stickTarget.y - stickPos.y) * follow;
    const box = stick.clientWidth / 2 * 0.62;
    knob.style.transform = `translate(${(stickPos.x * box).toFixed(2)}px, ${(stickPos.y * box).toFixed(2)}px)`;

    if (canAim()) {
      // Slingshot: the aim moves away from where you pull. Further pull = faster.
      const pull = Math.hypot(stickPos.x, stickPos.y);
      if (stickPointer !== null && pull > 0.04) {
        const speed = 560 * Math.pow(pull, 1.7);   // px per second at full pull
        nudgeAim((-stickPos.x / pull) * speed * dt, (-stickPos.y / pull) * speed * dt);
      }
      let kx = 0;
      let ky = 0;
      keys.forEach((k) => { kx += KEY_DIRS[k][0]; ky += KEY_DIRS[k][1]; });
      if (kx || ky) {
        const len = Math.hypot(kx, ky);
        nudgeAim((kx / len) * 260 * dt, (ky / len) * 260 * dt);
      }
    }
    tickTimer();
  }
  requestAnimationFrame(frame);

  redoBtn.addEventListener('click', () => {
    if (!canAim()) return;
    aim = null;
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

  function commit() {
    if (!aim || !canAim()) { cancelHold(); return; }
    locked = true;
    okBtn.classList.remove('is-holding');
    sendToServer({ type: 'shoot', lat: aim.lat, lng: wrapLng(aim.lng) });
    updateButtons();
    render();
  }

  function updateButtons() {
    const can = canAim();
    okBtn.disabled = !can || !aim;
    redoBtn.disabled = !can || !aim;
    okBtn.classList.toggle('is-locked', locked);
    stick.classList.toggle('is-off', !can);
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
    // Out of time with an aim ready: send it
    if (left <= 350 && aim && canAim()) commit();
    const secs = Math.ceil(left / 1000);
    shownSeconds = secs;
    const clock = secs >= 60 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : `0:${String(secs).padStart(2, '0')}`;
    writeBottom(`${round} · ${clock}`, secs <= 5);
  }

  // ---------- Player list ----------
  const MODE_NAMES = { bounces: 'Most Bounces', catches: 'Most Catches', points: 'Most Points' };
  const SCORE_WORD = { bounces: ['Bounce', 'Bounces'], catches: ['Catch', 'Catches'], points: ['Point', 'Points'] };
  const TICK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const DOTS_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

  function renderBoard() {
    if (!room) return;
    const mode = room.settings.mode;
    boardRound.textContent = `Round ${room.round}`;
    boardList.innerHTML = '';
    const mine = playerId();
    room.players.forEach((p, i) => {
      const li = document.createElement('li');
      li.className = 'game-board-row' + (p.connected ? '' : ' is-gone') + (isRunnerId(p.id) ? ' is-runner' : '');
      const name = document.createElement('span');
      name.className = 'game-board-name';
      const b = document.createElement('b');
      b.textContent = displayName(p, i) + (p.id === mine ? ' (you)' : '');
      name.appendChild(b);
      // Locked in this turn? (only people whose turn it is)
      const theirTurn = (room.phase === 'runner' && isRunnerId(p.id)) || (room.phase === 'taggers' && !isRunnerId(p.id));
      if (theirTurn && p.connected) {
        const mark = document.createElement('span');
        mark.className = 'game-board-mark' + (p.hasShot ? '' : ' is-waiting');
        mark.innerHTML = p.hasShot ? TICK_SVG : DOTS_SVG;
        mark.title = p.hasShot ? 'Locked in' : 'Not done';
        name.appendChild(mark);
      }
      const score = document.createElement('span');
      score.className = 'game-board-score';
      const n = p.stats[mode];
      score.textContent = `${n} ${SCORE_WORD[mode][n === 1 ? 0 : 1]}`;
      li.append(name, score);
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
      locked = false;
      okBtn.classList.remove('is-holding');
      headings.clear();
      chosenView = null;
      if (m.pos) centerOn(m.pos);
    }
    if (m.hasShot) {
      locked = true;
      if (m.shot && m.shot.to && !aim && center) aim = near(m.shot.to, center);
    }

    // Left side
    const views = room.phase === 'taggers' ? (room.views || []) : [];
    if (room.phase === 'runner') {
      renderTabs([]);
      if (amRunner) { setViewWait(''); viewKey = 'me'; showSpot(m.pos, 'me'); }
      else { setViewWait(runners.length > 1 ? `${runnerNames} are bouncing…` : `${runnerNames} is bouncing…`); showSpot(null); }
    } else if (room.phase === 'taggers') {
      if (!views.some((v) => v.runnerId === chosenView)) chosenView = views.some((v) => v.runnerId === m.id) ? m.id : (views[0] && views[0].runnerId);
      renderTabs(views);
      const v = views.find((x) => x.runnerId === chosenView);
      const spot = v && v.spot;
      setViewWait(spot ? '' : 'Loading the view…');
      viewKey = chosenView;
      showSpot(spot, chosenView);
    } else {
      renderTabs([]);
    }

    // Status line
    const waitingForStart = room.turnStart && serverNow() < room.turnStart;
    if (room.phase === 'runner') {
      if (amRunner) setStatus(prefix + (locked ? 'Bounced! Waiting for the taggers…' : 'Bounce away! Pull the joystick back to aim, then hold ✓.'));
      else setStatus(prefix + `${runnerNames} ${runners.length > 1 ? 'are' : 'is'} running. Get ready to chase!`);
    } else if (room.phase === 'taggers') {
      const taggers = room.players.filter((p) => p.connected && !isRunnerId(p.id));
      const done = taggers.filter((p) => p.hasShot).length;
      if (amRunner) setStatus(prefix + `Hiding… ${done}/${taggers.length} taggers locked in`);
      else if (locked) setStatus(prefix + `Locked in! Waiting for the others (${done}/${taggers.length})`);
      else setStatus(prefix + `Where did ${runners.length > 1 ? 'the runners' : runnerNames} land? Pull the joystick back to aim, then hold ✓.`);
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
    stickTarget.x = 0;
    stickTarget.y = 0;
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
    map.setMinZoom(1);
    if (spots.length) {
      const bounds = L.latLngBounds(spots.map((p) => [p.lat, p.lng]));
      const pad = mapEl.clientWidth * 0.22;
      map.flyToBounds(bounds, { padding: [pad, pad], duration: 0.8, maxZoom: 9 });
      await wait(850);
    }
    flights.forEach((f) => pin(L.latLng(f.pts[0][0], f.pts[0][1]), f.color, 5).addTo(revealLayer));

    // Every tagger's shot flies at the same time
    await Promise.all(flights.map((f) => animateLine(f.pts, { color: f.color, weight: 3, opacity: 0.9, interactive: false }, 1300)));
    result.shots.forEach((s) => {
      const color = s.id === playerId() ? RED : GRAY;
      const end = near(s.to, base);
      const label = s.km === null || s.km === undefined ? nameOf(s.id) : `${youOr(s.id)} · ${fmtKm(s.km)}`;
      pin(end, color, 6, label).addTo(revealLayer);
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
    if (runners[0]) { setViewWait(''); viewKey = 'reveal'; showSpot(runners[0].pos, 'reveal'); }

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
    keys.clear();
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

  // When the "Get ready" pause ends, redraw so the joystick wakes up
  setInterval(() => {
    if (visible && !revealing && room && room.turnStart && Math.abs(serverNow() - room.turnStart) < 600) render();
  }, 250);

  window.addEventListener('resize', () => {
    if (!visible || revealing || !center) return;
    map.invalidateSize();
    viewMap.invalidateSize();
    fitZoom = zoomForRange(center.lat);
    map.setMinZoom(fitZoom - 0.5);
    if (viewSpot) viewMap.setView([viewSpot.lat, viewSpot.lng], viewZoom, { animate: false });
  });

  window.Game = {
    onState,
    hide,
    lost() { if (visible) setNotice('Lost connection to the game server'); },
  };
}());
