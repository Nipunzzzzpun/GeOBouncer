// Game version: MAJOR.MINOR.PATCH
//   MAJOR: big releases (1.0.0 = the full game is playable)
//   MINOR: new features
//   PATCH: fixes and small changes (goes up on every "Push")
const GAME_VERSION = '0.4.3';
document.getElementById('version').textContent = `v${GAME_VERSION}`;

const video = document.getElementById('intro');
const startVideo = document.getElementById('start');
const reverseVideo = document.getElementById('reverse');
const menu = document.querySelector('.menu');
const buttons = document.querySelectorAll('.icon-btn');

let menuShown = false;
let gameStarting = false;
let introFailed = false;

// Fade the icons in over the frozen last frame of the video
function showMenu() {
  if (menuShown) return;
  menuShown = true;
  menu.classList.add('is-visible');
  buttons.forEach((btn) => btn.removeAttribute('tabindex'));
}

// Video finished: it stays on its last frame, so the menu just appears on top
video.addEventListener('ended', showMenu);

// If the video can't load or play, hide it and show the saved title image instead
function fallback() {
  introFailed = true;
  video.classList.add('is-hidden');
  showMenu();
}
video.addEventListener('error', fallback);

// Play the intro WITH sound. Browsers often block sound until the player has clicked,
// so if that's refused, play it silently and switch the sound on at the first click or key.
const soundHint = document.getElementById('sound-hint');
function enableSound() {
  document.querySelectorAll('video').forEach((v) => { v.muted = false; });
  soundHint.classList.remove('is-visible');
  window.removeEventListener('pointerdown', enableSound, true);
  window.removeEventListener('keydown', enableSound, true);
}
video.muted = false;
const playAttempt = video.play();
if (playAttempt) {
  playAttempt.catch((err) => {
    if (err && err.name === 'NotAllowedError') {
      video.muted = true;
      soundHint.classList.add('is-visible');
      window.addEventListener('pointerdown', enableSound, true);
      window.addEventListener('keydown', enableSound, true);
      video.play().catch(fallback);
    } else {
      fallback();
    }
  });
}
video.addEventListener('ended', () => soundHint.classList.remove('is-visible'));

document.addEventListener('keydown', (e) => {
  if (!menuShown || gameStarting || joinOpen) return;   // keys do nothing during videos or on the join screen
  // Enter or Space starts the game once the menu is up
  if ((e.key === 'Enter' || e.key === ' ') && document.activeElement === document.body) {
    e.preventDefault();
    handleAction('play');
  }
});

buttons.forEach((btn) => {
  btn.addEventListener('click', () => handleAction(btn.dataset.action));
});

function handleAction(action) {
  switch (action) {
    case 'play':
      startGame();
      break;
    case 'settings':
      console.log('Settings pressed');  // settings menu later
      break;
    case 'modes':
      openJoin();
      break;
  }
}

// Play pressed: fade the buttons out (center first), then play the Starting Game video
function startGame() {
  if (gameStarting) return;
  gameStarting = true;

  // Get the map ready in the background while the video plays
  if (window.preloadMap) window.preloadMap();
  menu.classList.remove('is-visible');
  menu.classList.add('is-leaving');
  buttons.forEach((btn) => btn.setAttribute('tabindex', '-1'));
  document.activeElement.blur();

  // Wait for the fade (0.15s delay + 0.45s fade) before the video starts
  setTimeout(() => {
    // Only swap videos once the new one is actually playing, so there's never a blank frame.
    // Its first frame is the same title screen, so the switch is invisible.
    startVideo.addEventListener('playing', () => {
      startVideo.classList.remove('is-hidden');
      video.classList.add('is-hidden');
      reverseVideo.classList.add('is-hidden');
    }, { once: true });

    startVideo.currentTime = 0;   // from the start, also when coming back from Exit
    startVideo.play().catch((err) => console.warn('Starting Game video could not play:', err));
  }, 650);
}

// Starting Game video finished: it stays on its last frame for now
// Starting Game video finished: the map (Solid view) appears with the buttons
startVideo.addEventListener('ended', () => {
  if (window.openMap) window.openMap();
  showHud();
});

// ---------- Buttons shown with the map ----------
const hud = document.getElementById('hud');
const hudButtons = hud.querySelectorAll('.hud-btn');

function showHud() {
  hud.classList.add('is-visible');
  hudButtons.forEach((btn) => btn.removeAttribute('tabindex'));
  updateLaunchButton();
}

// Launch only works once a starting pin is on the map
const launchBtn = document.querySelector('[data-action="launch"]');
function updateLaunchButton() {
  const ready = Boolean(window.startPoint);
  launchBtn.disabled = !ready;
  launchBtn.setAttribute('aria-label', ready ? 'Launch' : 'Launch (drop a pin on the map first)');
}
document.addEventListener('startpoint', updateLaunchButton);



hudButtons.forEach((btn) => {
  btn.addEventListener('click', () => handleHudAction(btn.dataset.action));
});

function handleHudAction(action) {
  switch (action) {
    case 'launch':
      if (!window.startPoint || launching) break;
      chooseNameAndMode().then((ok) => { if (ok) launch(); });
      break;
    case 'exit':
      exitToTitle();
      break;
    case 'list':
      console.log('List pressed');
      break;
    case 'target':
      if (window.showMyLocation) window.showMyLocation();
      break;
  }
}

// ---------- Exit: play the Returning To Title video, back to the title screen ----------
let exiting = false;

function exitToTitle() {
  if (exiting) return;
  exiting = true;

  // Hide the buttons
  hud.classList.remove('is-visible');
  hudButtons.forEach((btn) => btn.setAttribute('tabindex', '-1'));

  // Quick fade of the map, then the return video
  if (window.closeMap) window.closeMap();

  setTimeout(() => {
    reverseVideo.addEventListener('playing', () => {
      reverseVideo.classList.remove('is-hidden');
      startVideo.classList.add('is-hidden');
    }, { once: true });
    reverseVideo.currentTime = 0;
    reverseVideo.play().catch(backToTitle);
  }, 400);
}

// Return video ends on the title screen: bring the title icons back
reverseVideo.addEventListener('ended', backToTitle);

function backToTitle() {
  // The return video stays on its last frame (the title screen) under the icons.
  // If it never played, fall back to the intro's last frame.
  if (reverseVideo.classList.contains('is-hidden') && !introFailed) video.classList.remove('is-hidden');
  startVideo.classList.add('is-hidden');
  // Reset the icons to their hidden starting spot, then fade them in again
  menu.classList.remove('is-leaving', 'is-visible');
  void menu.offsetWidth;   // makes the browser notice the reset before animating
  menu.classList.add('is-visible');
  buttons.forEach((btn) => btn.removeAttribute('tabindex'));
  gameStarting = false;
  exiting = false;
}

// ---------- Launch: rocket grows and flies up, then the connect code rises in ----------
const launchScreen = document.getElementById('launch-screen');
const launchRocket = document.getElementById('launch-rocket');
const launchCode = document.getElementById('launch-code');
const launchActions = document.getElementById('launch-actions');
const launchActionButtons = launchActions.querySelectorAll('.launch-action');

const SMOOTH = 'cubic-bezier(0.65, 0, 0.35, 1)';   // slow start, slow end
const SPEED_UP = 'cubic-bezier(0.55, 0, 0.8, 0.25)'; // slow start, fast exit (rocket leaving)
const SETTLE = 'cubic-bezier(0.16, 1, 0.3, 1)';     // fast start, gentle landing (code arriving)

let launching = false;
let currentCode = '';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setCode(code) {
  currentCode = code;
  launchCode.innerHTML = '';
  [...code].forEach((ch) => {
    const span = document.createElement('span');
    span.textContent = ch;
    launchCode.appendChild(span);
  });
  launchCode.setAttribute('aria-label', `Connect code ${code}`);
}

// Smooth helpers for the rocket
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smoothstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// One continuous motion: travel to the middle (1.1 s) + hover (2 s).
// The hover is like a rocket balancing on its thrust: it leans to one side and drifts
// that way, then slowly leans back the other way, while bobbing gently up and down.
function flyInAndHover(dx, dy, startScale) {
  const TRAVEL = 1100;
  const HOLD = 2000;
  const END = TRAVEL + HOLD;
  const SWAY_START = 600;   // hover motion begins while the rocket is still slowing down
  const PERIOD = 2300;      // one slow lean left-and-right
  const LEAN = 10;          // degrees each way
  const DRIFT = 16;         // px sideways, following the lean
  const BOB = 7;            // px up and down

  return new Promise((resolve) => {
    let start = null;
    const frame = (now) => {
      if (start === null) start = now;
      const t = now - start;

      // Travel from the button to the middle
      const p = easeInOut(Math.min(t / TRAVEL, 1));
      const x0 = dx * (1 - p);
      const y0 = dy * (1 - p);
      const scale = startScale + (1 - startScale) * p;
      const baseAngle = -45 * p;

      // Hover fades in during arrival and fades out before takeoff
      const env = smoothstep(SWAY_START, SWAY_START + 1000, t) * (1 - smoothstep(END - 800, END, t));
      const ph = ((t - SWAY_START) / PERIOD) * Math.PI * 2;

      // A little uneven, so it doesn't look like a metronome
      const lean = LEAN * (Math.sin(ph) * 0.85 + Math.sin(ph * 2.3 + 1.1) * 0.15);
      const drift = DRIFT * Math.sin(ph - 0.6);                 // drift lags just behind the lean
      const bob = -BOB * (0.5 - 0.5 * Math.cos(ph * 1.5));      // gentle float up and settle

      const x = x0 + env * drift;
      const y = y0 + env * bob;
      const angle = baseAngle + env * lean;

      launchRocket.style.transform =
        `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${scale.toFixed(4)}) rotate(${angle.toFixed(2)}deg)`;

      if (t < END) requestAnimationFrame(frame);
      else {
        launchRocket.style.transform = 'translate(0px, 0px) scale(1) rotate(-45deg)';
        resolve();
      }
    };
    requestAnimationFrame(frame);
  });
}

async function launch() {
  if (launching || !window.startPoint) return;
  launching = true;

  // Where the small rocket is right now (inside the Launch button)
  const from = document.querySelector('.launch-btn svg').getBoundingClientRect();

  // Hide the map screen
  hud.classList.remove('is-visible');
  hudButtons.forEach((btn) => btn.setAttribute('tabindex', '-1'));
  if (window.closeMap) window.closeMap();

  const roomRequest = createRoom();   // ask the server for a room while the rocket flies
  setCode('');
  lobbyStatus.textContent = '';
  launchActions.classList.remove('is-visible');
  launchScreen.classList.remove('is-leaving');
  launchScreen.classList.add('is-active');
  launchRocket.style.opacity = '1';

  // 1 + 2. Rocket grows from the button to the middle, turning upright, then hovers there
  // for 2 seconds. The sway starts gently while it's still arriving, so the two blend
  // together, and fades out again just before takeoff.
  const to = launchRocket.getBoundingClientRect();
  const dx = (from.left + from.width / 2) - (to.left + to.width / 2);
  const dy = (from.top + from.height / 2) - (to.top + to.height / 2);
  const startScale = from.width / to.width;
  const upright = 'translate(0px, 0px) scale(1) rotate(-45deg)';
  await flyInAndHover(dx, dy, startScale);

  // 3. Rocket flies off the top...
  const flyUp = -(to.bottom + 60);
  launchRocket.animate(
    [{ transform: upright }, { transform: `translate(0px, ${flyUp}px) scale(1) rotate(-45deg)` }],
    { duration: 900, easing: SPEED_UP, fill: 'forwards' },
  );

  // ...and the code follows, rising from below and settling in the middle
  await wait(250);
  const code = await roomRequest;
  setCode(code || '------');
  const codeBox = launchCode.getBoundingClientRect();
  const fromBelow = window.innerHeight - codeBox.top + 40;
  await launchCode.animate(
    [
      { transform: `translate(-50%, calc(-50% + ${fromBelow}px))`, opacity: 1 },
      { transform: 'translate(-50%, -50%)', opacity: 1 },
    ],
    { duration: 1400, easing: SETTLE, fill: 'forwards' },
  ).finished;

  // 4. Copy, close and the lobby buttons fade in
  if (code) joinRoom(code);
  else lobbyStatus.textContent = SERVER_URL ? "Couldn't reach the game server" : 'Game server not set up yet';
  updateLobby();
  launchActions.classList.add('is-visible');
  launchScreen.classList.add('is-lobby');
  launchActionButtons.forEach((btn) => btn.removeAttribute('tabindex'));
  [lobbyStart, lobbyReturn].forEach((btn) => btn.removeAttribute('tabindex'));
}

// Close (x): fade the code screen out and bring the map back
function closeLaunch() {
  if (!launching || !launchActions.classList.contains('is-visible')) return;
  // Leaving your own room with nobody else in it closes it, so the code can't be reused
  if (room && room.hostId === playerId() && !room.players.some((p) => p.id !== playerId() && p.connected)) {
    sendToServer({ type: 'closeRoom' });
  }
  leaveRoom();
  launchActions.classList.remove('is-visible');
  launchScreen.classList.remove('is-lobby');
  [lobbyStart, lobbyReturn].forEach((btn) => btn.setAttribute('tabindex', '-1'));
  launchActionButtons.forEach((btn) => btn.setAttribute('tabindex', '-1'));
  launchScreen.classList.add('is-leaving');
  setTimeout(() => {
    launchScreen.classList.remove('is-active', 'is-leaving', 'is-joined', 'has-panel', 'panel-closed', 'panel-settled');
    openRowId = null;
    [launchRocket, launchCode].forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
    launchRocket.style.opacity = '';
    launchRocket.style.transform = '';
    if (lobbyMode === 'joined') {
      showTitleMenu();
    } else {
      if (window.openMap) window.openMap();
      showHud();
    }
    lobbyMode = 'host';
    launching = false;
  }, 400);
}

// Copy: put the code on the clipboard, show a tick for a moment
async function copyCode(btn) {
  let copied = false;
  try {
    await navigator.clipboard.writeText(currentCode);
    copied = true;
  } catch {
    // Older browsers / embedded pages: copy via a hidden text box
    const box = document.createElement('textarea');
    box.value = currentCode;
    box.setAttribute('readonly', '');
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.appendChild(box);
    box.select();
    try { copied = document.execCommand('copy'); } catch { copied = false; }
    box.remove();
  }
  if (copied) {
    btn.classList.add('is-copied');
    setTimeout(() => btn.classList.remove('is-copied'), 1500);
  }
}

launchActionButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.launch === 'copy') copyCode(btn);
    else closeLaunch();
  });
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeLaunch();
});

// ---------- Tip during the loading part of the Starting Game video ----------
const videoTip = document.getElementById('video-tip');
const tipLabel = document.getElementById('tip-label');
const tipText = document.getElementById('tip-text');

const TIP_SHOW_AT = 4.6;   // seconds into start.mp4: the box has landed, spinner is about to turn
const TIP_HIDE_AT = 12.4;  // fade out just before GEOBOUNCE flies in (13 s)

// label: shown next to the bulb ('' = no label). weight: how often it shows up.
const TIPS = [
  { label: 'Fun Fact!', text: 'The tutorial dudes were voiced by Bella and Vee, and all components and transitions were made by Nipun', weight: 1 },
  { label: 'Fun Fact!', text: 'The transitions were made in After Effects', weight: 1 },
  { label: 'Fun Fact!', text: 'The icons are from fonts.google.com (the Icons tab)', weight: 1 },
  { label: 'Fun Fact!', text: "Nipun actually doesn't know where he got his graphic design skills from", weight: 1 },
  { label: 'Fun Fact!', text: 'Bella is very kind and nice', weight: 1 },
  { label: 'Fun Fact!', text: 'All the songs were made by Vee.', weight: 1 },
  { label: '', text: 'I hope we win', weight: 1.8 },   // most common, but not too common
];

let lastTip = null;
function pickTip() {
  const choices = TIPS.filter((tip) => tip !== lastTip);   // never the same one twice in a row
  let roll = Math.random() * choices.reduce((sum, tip) => sum + tip.weight, 0);
  let tip = choices[choices.length - 1];
  for (const option of choices) {
    roll -= option.weight;
    if (roll <= 0) { tip = option; break; }
  }
  lastTip = tip;
  tipLabel.textContent = tip.label;
  tipLabel.parentElement.classList.toggle('is-empty', !tip.label);
  tipText.textContent = tip.text;
}

// Follow the video's own clock, so the tip lines up even if the video stutters
function watchTip() {
  const t = startVideo.currentTime;
  videoTip.classList.toggle('is-visible', !startVideo.paused && t >= TIP_SHOW_AT && t < TIP_HIDE_AT);
  if (!startVideo.paused && !startVideo.ended) requestAnimationFrame(watchTip);
  else videoTip.classList.remove('is-visible');
}
startVideo.addEventListener('play', () => {
  pickTip();
  requestAnimationFrame(watchTip);
});

// ---------- Game server + lobby ----------
// After deploying the server (see server/README.md), put its address here, e.g.
// 'https://geobouncer-server.yourname.workers.dev'. For testing you can also open the game
// with ?server=http://127.0.0.1:8787 at the end of the address.
const SERVER_URL = (new URLSearchParams(location.search).get('server') || '').replace(/\/$/, '')
  || 'https://geobouncer-server.81150.workers.dev';

const lobbyStatus = document.getElementById('lobby-status');
const lobbyStart = document.getElementById('lobby-start');
const lobbyReturn = document.getElementById('lobby-return');

let socket = null;
let room = null;        // latest room state from the server
let myId = null;

// A random id per browser tab. It survives a reload of that tab (so a refreshed tab rejoins
// as the same player), but two tabs are always two different players.
function playerId() {
  if (myId) return myId;
  try { myId = sessionStorage.getItem('geobouncer-id'); } catch { /* storage blocked */ }
  if (!myId) {
    myId = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)) + '';
    try { sessionStorage.setItem('geobouncer-id', myId); } catch { /* storage blocked */ }
  }
  return myId;
}

// "Duplicate tab" copies the id too, which made the copy act as the same player (even the host).
// A new tab asks the others whether its id is taken; if it is, it picks a fresh one.
try {
  const tabs = new BroadcastChannel('geobouncer-tabs');
  const askedId = playerId();
  tabs.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.type === 'hello' && m.id === myId) tabs.postMessage({ type: 'taken', id: m.id });
    if (m.type === 'taken' && m.id === askedId && myId === askedId && !socket) {
      myId = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)) + '';
      try { sessionStorage.setItem('geobouncer-id', myId); } catch { /* storage blocked */ }
    }
  });
  tabs.postMessage({ type: 'hello', id: askedId });
} catch { /* very old browser: ids stay per tab */ }

async function createRoom() {
  if (!SERVER_URL) return null;
  try {
    const res = await fetch(`${SERVER_URL}/rooms`, { method: 'POST' });
    if (!res.ok) return null;
    return (await res.json()).code || null;
  } catch {
    return null;
  }
}

function joinRoom(code) {
  leaveRoom();
  const wsUrl = `${SERVER_URL.replace(/^http/, 'ws')}/rooms/${code}/ws?id=${encodeURIComponent(playerId())}&name=${encodeURIComponent(myName() || 'Player')}`;
  const ws = new WebSocket(wsUrl);
  socket = ws;
  ws.addEventListener('open', () => {
    if (window.startPoint) sendToServer({ type: 'setStart', ...window.startPoint });
    if (lobbyMode === 'host') sendToServer({ type: 'settings', settings: hostSettings });   // what the host picked
    startPinging();
  });
  ws.addEventListener('message', (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    if (msg.type === 'kicked' || msg.type === 'closed') {
      // Removed by the host, or the host closed the room: go back to the title
      socket = null;
      ws.close();
      stopPinging();
      if (window.Game) window.Game.hide();
      if (lobbyMode === 'joined') {
        showRoomNotice(msg.reason || 'You left the room');
        setTimeout(() => { if (lobbyMode === 'joined') closeRoom(); }, 2200);
      }
      return;
    }
    if (msg.type === 'pong' && Number.isFinite(msg.t)) {
      sendToServer({ type: 'latency', ms: Math.round(performance.now() - msg.t) });
    } else if (msg.type === 'state') {
      room = msg.room;
      updateLobby();
      onGameStarted(room);
    } else if (msg.type === 'error') {
      // An out-of-date server doesn't know newer messages (Ready, names, ping)
      const text = msg.message === 'Unknown message'
        ? 'The game server needs updating (run server/setup-server.bat)'
        : msg.message;
      lobbyStatus.textContent = text;
      if (lobbyMode === 'joined') showRoomNotice(text);
    }
  });
  ws.addEventListener('close', (event) => {
    if (socket !== ws) return;   // we closed it on purpose
    socket = null;
    stopPinging();
    if (window.Game) window.Game.lost();
    if (lobbyMode === 'joined') roomTitle.textContent = 'Lost connection to the game server';
    lobbyStatus.textContent = event.code === 4001
      ? 'This game was opened in another tab'
      : 'Lost connection to the game server';
    lobbyStart.disabled = true;
  });
}

function leaveRoom() {
  stopPinging();
  if (socket) {
    const ws = socket;
    socket = null;
    ws.close();
  }
  room = null;
}

function sendToServer(msg) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}

function updateLobby() {
  const isHost = room && room.hostId === playerId();
  lobbyStart.classList.toggle('is-hidden', Boolean(room) && !isHost);
  if (!room) { lobbyStart.disabled = true; return; }
  const othersList = room.players.filter((p) => p.id !== playerId() && p.connected);
  const others = othersList.length;
  const readyCount = othersList.filter((p) => p.ready).length;
  const s = room.settings || {};
  const runners = s.runners || 1;
  const need = Math.max(2, runners * 2);
  const teams = `${runners} ${runners === 1 ? 'Runner' : 'Runners'} · ${s.taggers || 1} ${s.taggers === 1 ? 'Tagger' : 'Taggers'}`;
  if (!isHost) lobbyStatus.textContent = 'Waiting for the host to start';
  else if (others === 0) lobbyStatus.textContent = `Waiting for people to join · ${teams}`;
  else if (others + 1 < need) lobbyStatus.textContent = `${others + 1}/${room.capacity || need} Players · need ${need} to start · ${teams}`;
  else lobbyStatus.textContent = `${others + 1}/${room.capacity || others + 1} Players · ${readyCount} Ready · ${teams}`;
  lobbyStart.disabled = !isHost || others + 1 < need || readyCount < others;   // everyone has to be ready
  if (lobbyMode === 'joined') renderRoom();
  else renderHostPanel();
}

lobbyStart.addEventListener('click', () => sendToServer({ type: 'start' }));
lobbyReturn.addEventListener('click', closeLaunch);

// The gameplay screen lives in game.js
function onGameStarted(state) {
  if (window.Game) window.Game.onState(state);
}

// ---------- Join a game (third title button) ----------
const joinScreen = document.getElementById('join-screen');
const joinInput = document.getElementById('join-input');
const joinSlots = [...document.querySelectorAll('.join-slot')];
const joinSlotsBox = document.getElementById('join-slots');
const joinMessage = document.getElementById('join-message');
const joinReturn = document.getElementById('join-return');

let joinOpen = false;
let joinChecking = false;
let lobbyMode = 'host';   // 'host' (made the room with Launch) or 'joined' (typed a code)

function showTitleMenu() {
  menu.classList.remove('is-leaving', 'is-visible');
  void menu.offsetWidth;   // restart the fade-in
  menu.classList.add('is-visible');
  buttons.forEach((btn) => btn.removeAttribute('tabindex'));
}

function setJoinMessage(text, info = false) {
  joinMessage.textContent = text;
  joinMessage.classList.toggle('is-info', info);
}

function renderSlots() {
  const value = joinInput.value;
  const focused = document.activeElement === joinInput;
  joinSlots.forEach((slot, i) => {
    slot.textContent = value[i] || '';
    slot.classList.toggle('is-current', focused && i === Math.min(value.length, 5));
  });
}

function openJoin() {
  if (gameStarting || joinOpen || !menuShown) return;
  joinOpen = true;
  // Title icons fade out (center first), then the join screen fades in
  menu.classList.remove('is-visible');
  menu.classList.add('is-leaving');
  buttons.forEach((btn) => btn.setAttribute('tabindex', '-1'));
  joinInput.value = '';
  setJoinMessage('');
  renderSlots();
  setTimeout(() => {
    if (!joinOpen) return;
    joinScreen.classList.add('is-visible');
    joinInput.removeAttribute('tabindex');
    joinReturn.removeAttribute('tabindex');
    joinInput.focus();
    renderSlots();
  }, 450);
}

function closeJoin(backToTitle = true) {
  if (!joinOpen) return;
  joinOpen = false;
  joinScreen.classList.remove('is-visible');
  joinInput.blur();
  joinInput.setAttribute('tabindex', '-1');
  joinReturn.setAttribute('tabindex', '-1');
  if (backToTitle) setTimeout(showTitleMenu, 400);
}

function shakeSlots() {
  joinSlotsBox.animate(
    [
      { transform: 'translate(-50%, -50%)' },
      { transform: 'translate(calc(-50% - 10px), -50%)' },
      { transform: 'translate(calc(-50% + 8px), -50%)' },
      { transform: 'translate(calc(-50% - 5px), -50%)' },
      { transform: 'translate(calc(-50% + 3px), -50%)' },
      { transform: 'translate(-50%, -50%)' },
    ],
    { duration: 380, easing: 'ease-out' },
  );
}

async function tryJoin(code) {
  if (joinChecking) return;
  if (!SERVER_URL) { setJoinMessage('Game server not set up yet'); return; }
  joinChecking = true;
  setJoinMessage('Checking…', true);
  let info = null;
  try {
    const res = await fetch(`${SERVER_URL}/rooms/${code}`);
    info = await res.json();
  } catch {
    info = null;
  }
  joinChecking = false;
  if (!joinOpen || joinInput.value !== code) return;   // they left or kept typing

  if (!info) { setJoinMessage("Couldn't reach the game server"); return; }
  if (!info.exists) { setJoinMessage('No game with that code'); shakeSlots(); return; }
  if (info.phase !== 'lobby') { setJoinMessage('That game has already started'); shakeSlots(); return; }
  if (info.full) { setJoinMessage('That game is full'); shakeSlots(); return; }
  setJoinMessage('');
  joinInput.blur();
  const name = await askName();
  if (!name) { joinInput.focus(); return; }   // pressed Return: back to the code boxes
  enterJoinedLobby(code);
}

// Players who join with a code go to the room screen
function enterJoinedLobby(code) {
  closeJoin(false);
  lobbyMode = 'joined';
  roomTitle.textContent = 'Room';
  roomList.innerHTML = '';
  roomScreen.classList.add('is-visible');
  [roomLeave, roomReady].forEach((btn) => btn.removeAttribute('tabindex'));
  requestAnimationFrame(sizeAllRings);
  joinRoom(code);
  renderRoom();
}

joinInput.addEventListener('input', () => {
  const clean = joinInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (joinInput.value !== clean) joinInput.value = clean;
  if (!joinChecking) setJoinMessage('');
  renderSlots();
  if (clean.length === 6) tryJoin(clean);
});
joinInput.addEventListener('focus', renderSlots);
joinInput.addEventListener('blur', renderSlots);
joinInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeJoin();
  if (e.key === 'Enter' && joinInput.value.length === 6) tryJoin(joinInput.value);
});
joinReturn.addEventListener('click', () => closeJoin());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && joinOpen) closeJoin();
});

// ---------- Ping (shown on the room screen) ----------
let pingTimer = null;
function startPinging() {
  stopPinging();
  const ping = () => sendToServer({ type: 'ping', t: performance.now() });
  ping();
  pingTimer = setInterval(ping, 3000);
}
function stopPinging() {
  clearInterval(pingTimer);
  pingTimer = null;
}

// Ping color blends smoothly: pastel green (fast) -> orange (~125 ms) -> red (slow)
const PING_COLORS = [
  { ms: 20, rgb: [168, 212, 158] },
  { ms: 125, rgb: [242, 164, 118] },
  { ms: 450, rgb: [232, 78, 108] },
];
function pingColor(ms) {
  const x = Math.log(Math.max(ms, 1));
  const stops = PING_COLORS.map((s) => ({ x: Math.log(s.ms), rgb: s.rgb }));
  if (x <= stops[0].x) return `rgb(${stops[0].rgb})`;
  for (let i = 1; i < stops.length; i++) {
    if (x <= stops[i].x) {
      const t = (x - stops[i - 1].x) / (stops[i].x - stops[i - 1].x);
      const mix = stops[i - 1].rgb.map((c, k) => Math.round(c + (stops[i].rgb[k] - c) * t));
      return `rgb(${mix})`;
    }
  }
  return `rgb(${stops[stops.length - 1].rgb})`;
}

// ---------- Room screen ----------
const roomScreen = document.getElementById('room-screen');
const roomTitle = document.getElementById('room-title');
const roomList = document.getElementById('room-list');
const roomLeave = document.getElementById('room-leave');
const roomLeaveLabel = document.getElementById('room-leave-label');
const roomReady = document.getElementById('room-ready');
const roomReadyLabel = document.getElementById('room-ready-label');

const SIGNAL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">'
  + '<circle cx="5.5" cy="18.5" r="1.6" fill="currentColor" stroke="none"/><path d="M4.5 11.5a8 8 0 0 1 8 8"/><path d="M4.5 5a14.5 14.5 0 0 1 14.5 14.5"/></svg>';

const displayName = (p, index) => (p.name && p.name !== 'Player' ? p.name : `Player ${index + 1}`);

function renderRoom() {
  if (!room || editingName) return;   // don't wipe the box while you're typing
  const me = playerId();
  const players = room.players;
  const hostIndex = players.findIndex((p) => p.id === room.hostId);
  const host = players[hostIndex];
  roomTitle.textContent = host ? `${displayName(host, hostIndex)}'s Room` : 'Room';

  roomList.innerHTML = '';
  players.forEach((p, i) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'room-name';
    name.textContent = displayName(p, i);
    if (p.id === me) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'room-edit';
      edit.setAttribute('aria-label', 'Change your name');
      edit.innerHTML = PENCIL_SVG;
      edit.addEventListener('click', () => startEditingName(name, p.name));
      name.appendChild(edit);
    }
    if (p.id !== room.hostId && p.ready) name.insertAdjacentHTML('beforeend', '<span class="room-ready-tag">Ready</span>');
    const ping = document.createElement('span');
    ping.className = 'room-ping';
    if (!p.connected) {
      ping.style.color = 'rgb(232, 78, 108)';
      ping.innerHTML = `${SIGNAL_SVG}<span>offline</span>`;
    } else if (p.ping === null || p.ping === undefined) {
      ping.style.color = '#b0b0b0';
      ping.innerHTML = `${SIGNAL_SVG}<span>… ms</span>`;
    } else {
      ping.style.color = pingColor(p.ping);
      ping.innerHTML = `${SIGNAL_SVG}<span>${p.ping.toLocaleString('en-US')} ms</span>`;
    }
    li.append(name, ping);
    roomList.appendChild(li);
  });

  // If the host left and you became host, the Ready button turns into Start Game
  const amHost = room.hostId === me;
  const mine = players.find((p) => p.id === me);
  if (amHost) {
    const others = players.filter((p) => p.id !== me && p.connected);
    const allReady = others.length > 0 && others.every((p) => p.ready);
    roomReady.classList.add('is-start');
    roomReadyLabel.textContent = 'Start Game';
    roomReady.setAttribute('aria-pressed', 'false');
    roomReady.disabled = !allReady;
  } else {
    const isReady = Boolean(mine && mine.ready);
    roomReady.classList.remove('is-start');
    roomReadyLabel.textContent = 'Ready?';
    roomReady.setAttribute('aria-pressed', String(isReady));
    roomReady.setAttribute('aria-label', isReady ? 'Ready (press to cancel)' : 'Ready?');
    roomReady.disabled = false;
  }
}

roomReady.addEventListener('click', () => {
  if (!room) return;
  if (room.hostId === playerId()) { sendToServer({ type: 'start' }); return; }
  const mine = room.players.find((p) => p.id === playerId());
  sendToServer({ type: 'ready', ready: !(mine && mine.ready) });
});

function closeRoom() {
  leaveRoom();
  lobbyMode = 'host';
  roomScreen.classList.remove('is-visible');
  [roomLeave, roomReady].forEach((btn) => btn.setAttribute('tabindex', '-1'));
  setTimeout(showTitleMenu, 400);
}

// ---------- Rings around pill buttons ----------
// Draws a pill-shaped path starting at the top center and going clockwise,
// so the line always grows from the middle top.
function pillPath(w, h) {
  const r = h / 2;
  const cx = w / 2;
  return [
    `M ${cx} 0`,
    `H ${w - r}`,
    `A ${r} ${r} 0 0 1 ${w - r} ${h}`,
    `H ${r}`,
    `A ${r} ${r} 0 0 1 ${r} 0`,
    'Z',
  ].join(' ');
}
function sizeRing(svg) {
  const box = svg.getBoundingClientRect();
  const stroke = 2.5;
  const w = box.width - stroke;
  const h = box.height - stroke;
  if (w <= 0 || h <= 0) return;
  const path = svg.querySelector('path');
  path.setAttribute('d', pillPath(w, h));
  path.setAttribute('transform', `translate(${stroke / 2} ${stroke / 2})`);
}
const rings = [...document.querySelectorAll('.pill-ring')];
const sizeAllRings = () => rings.forEach(sizeRing);
new ResizeObserver(sizeAllRings).observe(document.getElementById('room-screen'));
window.addEventListener('resize', sizeAllRings);

// Hold-to-leave: the red ring runs around the button; let go early and it rewinds
const LEAVE_HOLD_MS = 1200;
const leaveRect = roomLeave.querySelector('.leave-ring path');
let leaveAnim = null;
let leaveStart = 0;
let hintTimer = null;
let holding = false;

// Current progress of the ring (1 = empty, 0 = full). Browsers report it like "0.42px".
function dashOffsetNow() {
  const v = parseFloat(getComputedStyle(leaveRect).strokeDashoffset);
  return Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : 1;
}

function startLeaveHold() {
  if (holding) return;
  holding = true;
  sizeRing(leaveRect.ownerSVGElement);
  leaveRect.style.opacity = '1';
  leaveStart = performance.now();
  const from = leaveAnim ? dashOffsetNow() : 1;
  if (leaveAnim) leaveAnim.cancel();
  leaveAnim = leaveRect.animate(
    [{ strokeDashoffset: from }, { strokeDashoffset: 0 }],
    { duration: LEAVE_HOLD_MS * from, easing: 'cubic-bezier(0.3, 0, 0.6, 1)', fill: 'forwards' },
  );
  leaveAnim.onfinish = () => {
    if (!holding) return;
    holding = false;
    leaveAnim = null;
    setTimeout(() => {   // let the finished ring show for a moment
      leaveRect.getAnimations().forEach((a) => a.cancel());
      leaveRect.style.opacity = '0';
      closeRoom();
    }, 120);
  };
}

function cancelLeaveHold() {
  if (!holding) return;
  holding = false;
  if (!leaveAnim) return;
  const held = performance.now() - leaveStart;
  const from = dashOffsetNow();
  leaveAnim.cancel();
  leaveAnim = leaveRect.animate(
    [{ strokeDashoffset: from }, { strokeDashoffset: 1 }],
    { duration: 200 + 250 * (1 - from), easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'forwards' },
  );
  leaveAnim.onfinish = () => { if (!holding) leaveRect.style.opacity = '0'; };
  if (held < 300) {   // quick tap: explain
    roomLeaveLabel.textContent = 'Hold to leave';
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { roomLeaveLabel.textContent = 'Leave'; }, 1500);
  }
}

roomLeave.addEventListener('pointerdown', (e) => { e.preventDefault(); roomLeave.setPointerCapture(e.pointerId); startLeaveHold(); });
roomLeave.addEventListener('pointerup', cancelLeaveHold);
roomLeave.addEventListener('pointercancel', cancelLeaveHold);
roomLeave.addEventListener('lostpointercapture', cancelLeaveHold);
roomLeave.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); startLeaveHold(); }
});
roomLeave.addEventListener('keyup', (e) => {
  if (e.key === 'Enter' || e.key === ' ') cancelLeaveHold();
});

// ---------- Keep the videos inside the game ----------
// Browsers (Edge/Chrome) can pop a video out into a floating picture-in-picture window.
// The HTML turns that off; this also pulls it back in if a browser ignores that.
document.querySelectorAll('video').forEach((v) => {
  v.disablePictureInPicture = true;
  v.addEventListener('enterpictureinpicture', () => {
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
  });
  v.addEventListener('contextmenu', (e) => e.preventDefault());   // no right-click video menu
});

// ---------- Your name ----------
const NAME_KEY = 'geobouncer-name';
const nameScreen = document.getElementById('name-screen');
const nameInput = document.getElementById('name-input');
const nameMessage = document.getElementById('name-message');
const nameReturn = document.getElementById('name-return');
const nameContinue = document.getElementById('name-continue');

const cleanName = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 20);

function myName() {
  try { return cleanName(localStorage.getItem(NAME_KEY)); } catch { return ''; }
}
function saveName(name) {
  try { localStorage.setItem(NAME_KEY, name); } catch { /* storage blocked */ }
}

// Shows "What's your name?" (filled in with the last one). Resolves to the name, or null on Return.
let nameResolve = null;
function askName() {
  return new Promise((resolve) => {
    nameResolve = resolve;
    nameInput.value = myName();
    nameMessage.textContent = '';
    nameScreen.classList.add('is-visible');
    [nameInput, nameContinue, nameReturn].forEach((el) => el.removeAttribute('tabindex'));
    setTimeout(() => { nameInput.focus(); nameInput.select(); }, 60);
  });
}
function finishName(result) {
  if (!nameResolve) return;
  const resolve = nameResolve;
  nameResolve = null;
  nameScreen.classList.remove('is-visible');
  nameInput.blur();
  [nameInput, nameContinue, nameReturn].forEach((el) => el.setAttribute('tabindex', '-1'));
  resolve(result);
}
nameScreen.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = cleanName(nameInput.value);
  if (!name) { nameMessage.textContent = 'Type a name first'; nameInput.focus(); return; }
  saveName(name);
  finishName(name);
});
nameReturn.addEventListener('click', () => finishName(null));
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); finishName(null); } });
nameInput.addEventListener('input', () => { nameMessage.textContent = ''; });

// Pencil on the room screen: rename yourself
const PENCIL_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
  + '<path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>';
let editingName = false;

function startEditingName(nameEl, current) {
  if (editingName) return;
  editingName = true;
  const input = document.createElement('input');
  input.className = 'room-name-input';
  input.maxLength = 20;
  input.value = current && current !== 'Player' ? current : myName();
  input.setAttribute('aria-label', 'Your name');
  nameEl.replaceChildren(input);
  input.focus();
  input.select();

  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    const name = cleanName(input.value);
    editingName = false;
    if (save && name) {
      saveName(name);
      sendToServer({ type: 'rename', name });
      const mine = room && room.players.find((p) => p.id === playerId());
      if (mine) mine.name = name;   // show it right away
    }
    renderRoom();
    renderHostPanel();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

// Short message in place of the room title (e.g. errors from the server)
let roomNoticeTimer = null;
function showRoomNotice(text) {
  roomTitle.textContent = text;
  roomTitle.style.color = '#d33';
  clearTimeout(roomNoticeTimer);
  roomNoticeTimer = setTimeout(() => { roomTitle.style.color = ''; renderRoom(); }, 4000);
}

// ---------- Host's Player List ----------
const hostPanel = document.getElementById('host-panel');
const hostList = document.getElementById('host-list');
const hostPanelToggle = document.getElementById('host-panel-toggle');
let openRowId = null;   // the player whose Kick / Make Host buttons are showing

const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

function pingSpan(p) {
  const ping = document.createElement('span');
  ping.className = 'room-ping';
  if (!p.connected) { ping.style.color = 'rgb(232, 78, 108)'; ping.innerHTML = `${SIGNAL_SVG}<span>offline</span>`; }
  else if (p.ping === null || p.ping === undefined) { ping.style.color = '#b0b0b0'; ping.innerHTML = `${SIGNAL_SVG}<span>… ms</span>`; }
  else { ping.style.color = pingColor(p.ping); ping.innerHTML = `${SIGNAL_SVG}<span>${p.ping.toLocaleString('en-US')} ms</span>`; }
  return ping;
}

function hostPill(label, onClick, checked = false) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'host-pill';
  btn.innerHTML = (checked ? CHECK_SVG : '') + `<span>${label}</span>`;
  btn.setAttribute('aria-pressed', String(checked));
  btn.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return btn;
}

function renderHostPanel() {
  const me = playerId();
  const show = Boolean(room) && lobbyMode === 'host' && room.hostId === me && room.phase === 'lobby';
  launchScreen.classList.toggle('has-panel', show);
  if (show) hostPanelToggle.removeAttribute('tabindex'); else hostPanelToggle.setAttribute('tabindex', '-1');
  if (!show || editingName) return;
  if (openRowId && !room.players.some((p) => p.id === openRowId)) openRowId = null;

  hostList.innerHTML = '';
  room.players.forEach((p, i) => {
    const isMe = p.id === me;
    const li = document.createElement('li');
    li.className = 'host-row' + (isMe ? ' is-me' : '') + (p.id === openRowId ? ' is-open' : '');

    const top = document.createElement('div');
    top.className = 'host-row-top';
    const name = document.createElement('span');
    name.className = 'host-row-name';
    const label = document.createElement('span');
    label.textContent = displayName(p, i);
    name.appendChild(label);
    if (isMe) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'room-edit';
      edit.setAttribute('aria-label', 'Change your name');
      edit.innerHTML = PENCIL_SVG;
      edit.addEventListener('click', (e) => { e.stopPropagation(); startEditingName(name, p.name); });
      name.appendChild(edit);
    }
    top.append(name, pingSpan(p));
    li.appendChild(top);

    if (!isMe) {
      const actions = document.createElement('div');
      actions.className = 'host-row-actions';
      actions.append(
        hostPill('Kick', () => { openRowId = null; sendToServer({ type: 'kick', id: p.id }); }),
        hostPill('Make Host When Leave', () => {
          sendToServer({ type: 'setSuccessor', to: room.successorId === p.id ? null : p.id });
        }, room.successorId === p.id),
        hostPill('Make Host', () => { openRowId = null; sendToServer({ type: 'transferHost', to: p.id }); }),
      );
      li.appendChild(actions);
      li.addEventListener('click', () => {
        openRowId = openRowId === p.id ? null : p.id;
        renderHostPanel();
      });
    }
    hostList.appendChild(li);
  });
}

let panelSettleTimer = null;
hostPanelToggle.addEventListener('click', () => {
  const closed = launchScreen.classList.toggle('panel-closed');
  // The "Show Leaderboard" hint only appears once the list has fully slid away
  clearTimeout(panelSettleTimer);
  launchScreen.classList.remove('panel-settled');
  if (closed) panelSettleTimer = setTimeout(() => launchScreen.classList.add('panel-settled'), 720);
  hostPanelToggle.setAttribute('aria-expanded', String(!closed));
  hostPanelToggle.setAttribute('aria-label', closed ? 'Show player list' : 'Hide player list');
});

// ---------- Game mode (host picks it after typing a name) ----------
const SETTINGS_KEY = 'geobouncer-settings';
const modeScreen = document.getElementById('mode-screen');
const modeOptions = [...modeScreen.querySelectorAll('.mode-option')];
const modeSteppers = [...modeScreen.querySelectorAll('.mode-stepper')];
const modeContinue = document.getElementById('mode-continue');
const modeReturn = document.getElementById('mode-return');
const modeFocusables = [...modeOptions, ...modeScreen.querySelectorAll('.mode-step'), modeContinue, modeReturn];
const MAX_ROOM = 30;
// Fair teams: never more runners than taggers, and everyone has to fit in the room (30 max)
function settingLimits(key) {
  if (key === 'runners') return [1, MAX_ROOM / 2];
  if (key === 'taggers') return [hostSettings.runners, MAX_ROOM - hostSettings.runners];
  return [1, 20];
}

let hostSettings = { mode: 'bounces', rounds: 5, maxBounces: 5, runners: 1, taggers: 5 };   // "Most bounces by a runner" is the default
try { Object.assign(hostSettings, JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}); } catch { /* nothing saved */ }
if (!(hostSettings.taggers >= hostSettings.runners)) hostSettings.taggers = Math.max(hostSettings.runners || 1, 1);
let modeResolve = null;

function renderModeScreen() {
  modeOptions.forEach((btn) => btn.setAttribute('aria-checked', String(btn.dataset.mode === hostSettings.mode)));
  modeSteppers.forEach((row) => {
    const key = row.dataset.key;
    const [min, max] = settingLimits(key);
    row.querySelector('output').textContent = hostSettings[key];
    row.querySelector('[data-step="-1"]').disabled = hostSettings[key] <= min;
    row.querySelector('[data-step="1"]').disabled = hostSettings[key] >= max;
  });
  const total = hostSettings.runners + hostSettings.taggers;
  document.getElementById('mode-room').textContent = `Room for ${total} players · needs at least ${Math.max(2, hostSettings.runners * 2)} to start`;
}
function askMode() {
  return new Promise((resolve) => {
    modeResolve = resolve;
    renderModeScreen();
    modeScreen.classList.add('is-visible');
    modeFocusables.forEach((el) => el.removeAttribute('tabindex'));
    setTimeout(() => modeContinue.focus(), 60);
  });
}
function finishMode(result) {
  if (!modeResolve) return;
  const resolve = modeResolve;
  modeResolve = null;
  modeScreen.classList.remove('is-visible');
  modeFocusables.forEach((el) => el.setAttribute('tabindex', '-1'));
  resolve(result);
}
modeOptions.forEach((btn) => btn.addEventListener('click', () => {
  hostSettings.mode = btn.dataset.mode;
  renderModeScreen();
}));
modeSteppers.forEach((row) => row.querySelectorAll('.mode-step').forEach((btn) => btn.addEventListener('click', () => {
  const key = row.dataset.key;
  const [min, max] = settingLimits(key);
  hostSettings[key] = Math.max(min, Math.min(max, hostSettings[key] + Number(btn.dataset.step)));
  // More runners pulls the tagger count up with it, so the teams stay fair
  if (hostSettings.taggers < hostSettings.runners) hostSettings.taggers = hostSettings.runners;
  if (hostSettings.runners + hostSettings.taggers > MAX_ROOM) hostSettings.taggers = MAX_ROOM - hostSettings.runners;
  renderModeScreen();
})));
modeScreen.addEventListener('submit', (e) => {
  e.preventDefault();
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(hostSettings)); } catch { /* storage blocked */ }
  finishMode(true);
});
modeReturn.addEventListener('click', () => finishMode(false));
modeScreen.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); finishMode(false); } });

// Launch: name first, then the mode. Return on the mode screen goes back to the name.
async function chooseNameAndMode() {
  for (;;) {
    const name = await askName();
    if (!name) return false;
    if (await askMode()) return true;
  }
}

// No right-click menu anywhere (it has "Reload Frame", which drops you out of the game).
// Text boxes keep theirs so copy/paste still works.
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest('input, textarea')) e.preventDefault();
});
