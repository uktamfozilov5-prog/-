"use strict";

/* ============================================================
   FullHouse X — client
   Realtime via Socket.IO (local / persistent server), with REST
   polling fallback for serverless hosting. DOM is updated in place
   (keyed elements) so cards and seats never flicker or re-animate.
   ============================================================ */

const $ = selector => document.querySelector(selector);
const tg = window.Telegram?.WebApp?.initData ? window.Telegram.WebApp : null;
const SUITS = { S: "♠", H: "♥", D: "♦", C: "♣" };
const PHASES = { waiting: "ОЖИДАНИЕ", preflop: "ПРЕФЛОП", flop: "ФЛОП", turn: "ТЁРН", river: "РИВЕР", showdown: "ВСКРЫТИЕ" };
const HANDS = { "Straight Flush": "Стрит-флеш", "Four of a Kind": "Каре", "Full House": "Фулл-хаус", Flush: "Флеш", Straight: "Стрит", "Three of a Kind": "Сет", "Two Pair": "Две пары", "One Pair": "Пара", "High Card": "Старшая карта" };
const fmt = n => Number(n || 0).toLocaleString("ru-RU");

const store = {
  get: key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set: (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
  del: key => { try { localStorage.removeItem(key); } catch { /* private mode */ } },
};

let token = store.get("fhx_token");
let user = store.get("fhx_user");
let wallet = null;
let roomCode = null;
let state = null;
let clockSkew = 0;
let socket = null;
let realtime = false;
let pollTimer = null;

/* ---------------- ui helpers ---------------- */

function setConnection(kind, text) {
  $("#connection").className = `status ${kind}`;
  $("#connection span").textContent = text;
}

function toast(message, kind = "") {
  const el = $("#toast");
  el.textContent = message;
  el.className = `toast show ${kind}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.className = "toast"; }, 2800);
}

function show(screen) {
  for (const id of ["authScreen", "lobby", "room"]) $(`#${id}`).classList.toggle("hidden", id !== screen);
  $("#actionBar").classList.add("hidden");
  $("#waitBar").classList.add("hidden");
  window.scrollTo({ top: 0 });
}

function confetti(amount = 90) {
  const box = $("#confetti");
  const colors = ["#f87171", "#ef4444", "#f5c451", "#ffffff", "#fecaca"];
  for (let i = 0; i < amount; i++) {
    const piece = document.createElement("i");
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = colors[i % colors.length];
    piece.style.setProperty("--dx", `${(Math.random() - .5) * 240}px`);
    piece.style.setProperty("--r", `${Math.random() * 900 - 450}deg`);
    piece.style.animationDuration = `${1.8 + Math.random() * 1.6}s`;
    piece.style.animationDelay = `${Math.random() * .3}s`;
    box.append(piece);
    setTimeout(() => piece.remove(), 4000);
  }
}

function haptic(type = "light") {
  try { tg?.HapticFeedback?.impactOccurred(type); } catch { /* not in Telegram */ }
}

/* ---------------- network ---------------- */

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== "/api/auth/login") signOut();
  if (!response.ok) throw new Error(data.error || "Ошибка сервера");
  return data;
}

// Socket action with REST fallback. Both paths end in a room:state update.
async function send(event, restPath, body = {}) {
  if (realtime && socket?.connected) {
    const result = await new Promise(resolve => socket.timeout(8000).emit(event, { code: roomCode, ...body }, (err, res) => resolve(err ? { ok: false, error: "Нет ответа от сервера" } : res)));
    if (!result.ok) throw new Error(result.error);
    if (result.wallet) setWallet(result.wallet);
    return result;
  }
  const result = await api(restPath, { method: "POST", body: JSON.stringify(body) });
  if (result.room) applyState(result.room);
  if (result.wallet) setWallet(result.wallet);
  return result;
}

function connectRealtime() {
  if (!window.io || socket) return;
  socket = window.io({ auth: { token }, transports: ["websocket", "polling"], reconnectionDelayMax: 4000 });
  socket.on("connect", () => {
    realtime = true;
    setConnection("ok", "Онлайн");
    stopPolling();
    if (roomCode) socket.emit("room:join", { code: roomCode }, res => { if (!res?.ok) toast(res?.error || "Не удалось вернуться за стол", "error"); });
  });
  socket.on("disconnect", () => {
    realtime = false;
    setConnection("", "Переподключение…");
    startPolling();
  });
  socket.on("connect_error", () => {
    realtime = false;
    setConnection("ok", "Онлайн");
    startPolling();
  });
  socket.on("room:state", room => { if (room.code === roomCode) applyState(room); });
}

function startPolling() {
  if (pollTimer || !roomCode) return;
  const tick = async () => {
    if (!roomCode || realtime) return stopPolling();
    if (!document.hidden) {
      try { applyState(await api(`/api/rooms/${roomCode}`)); } catch (error) { if (/не найдена/i.test(error.message)) backToLobby(); }
    }
    pollTimer = setTimeout(tick, state?.turnPlayerId === user?.id ? 2500 : 1200);
  };
  pollTimer = setTimeout(tick, 300);
}

function stopPolling() {
  clearTimeout(pollTimer);
  pollTimer = null;
}

/* ---------------- auth ---------------- */

async function authenticate() {
  if (tg) {
    tg.ready();
    tg.expand();
    try { tg.setHeaderColor("#070505"); tg.setBackgroundColor("#070505"); } catch { /* old clients */ }
    try {
      const result = await api("/api/auth/telegram", { method: "POST", body: JSON.stringify({ initData: tg.initData }) });
      return signIn(result);
    } catch (error) {
      toast(error.message, "error");
    }
  }
  if (token) {
    try {
      const result = await api("/api/auth/me");
      return signIn({ token, user: result.user });
    } catch { /* fall through to the form */ }
  }
  setConnection("bad", "Нужен вход");
  show("authScreen");
}

async function signIn(result) {
  token = result.token;
  user = result.user;
  store.set("fhx_token", token);
  store.set("fhx_user", user);
  renderProfile();
  setConnection("ok", "Онлайн");
  connectRealtime();
  await loadWallet();
  const linked = new URL(location.href).searchParams.get("room");
  if (linked && /^[A-Z]{6}$/i.test(linked)) joinRoom(linked.toUpperCase());
  else show("lobby");
}

function signOut() {
  token = null;
  user = null;
  store.del("fhx_token");
  store.del("fhx_user");
}

function renderProfile() {
  const label = user?.username || user?.displayName || user?.name || "?";
  const button = $("#profileButton");
  button.replaceChildren();
  button.title = label;
  if (user?.avatarUrl) {
    const img = new Image();
    img.src = user.avatarUrl;
    img.alt = label;
    img.referrerPolicy = "no-referrer";
    img.onerror = () => { button.textContent = initials(label); };
    button.append(img);
  } else {
    button.textContent = initials(label);
  }
}

const initials = name => String(name || "?").replace(/^@/, "").slice(0, 1).toUpperCase();

async function submitAccount(kind) {
  const username = $("#accountUsername").value.trim();
  const password = $("#accountPassword").value;
  if (username.length < 3 || password.length < 6) return toast("Никнейм от 3 символов, пароль от 6", "error");
  try {
    await signIn(await api(`/api/auth/${kind}`, { method: "POST", body: JSON.stringify({ username, password }) }));
    toast(kind === "register" ? "Аккаунт создан — 5 000 фишек ваши!" : `С возвращением, ${user.name}`);
  } catch (error) {
    toast(error.message, "error");
  }
}

$("#accountForm").addEventListener("submit", event => { event.preventDefault(); submitAccount("login"); });
$("#accountRegister").addEventListener("click", () => submitAccount("register"));
$("#accountUsername").addEventListener("input", event => { event.target.value = event.target.value.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 24); });

/* ---------------- wallet & fortune wheel ---------------- */

let wheelRotation = 0;
let spinning = false;

async function loadWallet() {
  try { setWallet(await api("/api/wallet")); } catch { /* shown on next action */ }
}

function setWallet(next) {
  const previous = wallet?.balance;
  wallet = { ...wallet, ...next };
  $("#balanceChip").classList.remove("hidden");
  $("#balanceValue").textContent = fmt(wallet.balance);
  $("#fortuneBalance").textContent = fmt(wallet.balance);
  if (previous !== undefined && previous !== wallet.balance) {
    $("#balanceChip").classList.remove("bump");
    void $("#balanceChip").offsetWidth;
    $("#balanceChip").classList.add("bump");
  }
  if (wallet.wheel && !$("#wheel").childElementCount) drawWheel(wallet.wheel);
  updateFortuneStatus();
}

function drawWheel(prizes) {
  const svg = $("#wheel");
  const ns = "http://www.w3.org/2000/svg";
  const n = prizes.length;
  const step = 360 / n;
  const point = (deg, r) => [r * Math.sin(deg * Math.PI / 180), -r * Math.cos(deg * Math.PI / 180)];
  const rim = document.createElementNS(ns, "circle");
  Object.entries({ r: 106, fill: "#0f0b0b", stroke: "#f5c451", "stroke-width": 4 }).forEach(([k, v]) => rim.setAttribute(k, v));
  svg.append(rim);
  prizes.forEach((prize, i) => {
    const group = document.createElementNS(ns, "g");
    group.setAttribute("class", i % 2 ? "seg-dark" : "seg-green");
    const [x1, y1] = point(i * step, 100);
    const [x2, y2] = point((i + 1) * step, 100);
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", `M0 0 L${x1} ${y1} A100 100 0 0 1 ${x2} ${y2} Z`);
    path.setAttribute("fill", i % 2 ? "#0d0707" : "#c81e25");
    path.setAttribute("stroke", "#1a0505");
    path.setAttribute("stroke-width", "1.5");
    const text = document.createElementNS(ns, "text");
    const mid = i * step + step / 2;
    text.setAttribute("transform", `rotate(${mid}) translate(0 -66) rotate(90)`);
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("dominant-baseline", "middle");
    text.textContent = prize >= 1000 ? `${prize / 1000}K` : prize;
    group.append(path, text);
    svg.append(group);
  });
  for (let i = 0; i < n; i++) {
    const [x, y] = point(i * step, 103);
    const bulb = document.createElementNS(ns, "circle");
    Object.entries({ cx: x, cy: y, r: 3, fill: "#fde68a" }).forEach(([k, v]) => bulb.setAttribute(k, v));
    svg.append(bulb);
  }
}

function updateFortuneStatus() {
  if (!wallet || spinning) return;
  const status = $("#fortuneStatus");
  const left = (wallet.nextSpinAt || 0) - Date.now();
  const ready = left <= 0;
  $("#spinButton").disabled = !ready;
  if (ready) {
    status.innerHTML = "Бесплатный спин <b>готов!</b> До 10 000 фишек";
  } else {
    const h = Math.floor(left / 3.6e6);
    const m = Math.floor(left / 6e4) % 60;
    const s = Math.floor(left / 1000) % 60;
    status.textContent = `Следующий спин через ${h ? `${h} ч ` : ""}${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
}
setInterval(updateFortuneStatus, 1000);

$("#spinButton").addEventListener("click", async () => {
  if (spinning) return;
  spinning = true;
  $("#spinButton").disabled = true;
  try {
    const result = await api("/api/wallet/spin", { method: "POST", body: "{}" });
    const n = result.wheel.length;
    const center = result.index * (360 / n) + 180 / n;
    const jitter = (Math.random() - .5) * (360 / n) * .6;
    const current = ((wheelRotation % 360) + 360) % 360;
    wheelRotation += 360 * 7 + ((360 - center - current + 360) % 360) + jitter;
    $(".wheel-wrap").classList.add("spinning");
    $("#fortuneStatus").textContent = "Фортуна выбирает…";
    $("#wheel").style.transform = `rotate(${wheelRotation}deg)`;
    haptic("medium");
    setTimeout(() => {
      $(".wheel-wrap").classList.remove("spinning");
      spinning = false;
      setWallet(result);
      toast(`🎉 Фортуна дарит ${fmt(result.prize)} фишек!`);
      confetti(result.prize >= 2500 ? 160 : 80);
      haptic("heavy");
    }, 6100);
  } catch (error) {
    spinning = false;
    toast(error.message, "error");
    loadWallet();
  }
});

/* ---------------- lobby ---------------- */

let preset = { sb: 5, bb: 10, stack: 1000 };
$("#presets").addEventListener("click", event => {
  const button = event.target.closest(".preset");
  if (!button) return;
  document.querySelectorAll(".preset").forEach(item => item.classList.toggle("active", item === button));
  preset = { sb: Number(button.dataset.sb), bb: Number(button.dataset.bb), stack: Number(button.dataset.stack) };
});

$("#createRoom").addEventListener("click", async () => {
  const button = $("#createRoom");
  button.disabled = true;
  try {
    const result = await api("/api/rooms", {
      method: "POST",
      body: JSON.stringify({ smallBlind: preset.sb, bigBlind: preset.bb, startingStack: preset.stack, maxPlayers: Number($("#maxPlayers").value) }),
    });
    setWallet(result.wallet);
    enterRoom(result.code, result.room);
    toast(`Стол ${result.code} создан — зовите друзей!`);
  } catch (error) {
    toast(error.message, "error");
  } finally {
    button.disabled = false;
  }
});

$("#roomCode").addEventListener("input", event => {
  event.target.value = event.target.value.toUpperCase().replace(/[^A-Z]/g, "").replace(/[IO]/g, "").slice(0, 6);
});

$("#joinForm").addEventListener("submit", event => {
  event.preventDefault();
  const code = $("#roomCode").value.trim();
  if (!/^[A-Z]{6}$/.test(code)) return toast("Введите 6 букв кода", "error");
  joinRoom(code);
});

async function joinRoom(code) {
  try {
    const result = await api(`/api/rooms/${code}/join`, { method: "POST", body: "{}" });
    setWallet(result.wallet);
    enterRoom(result.code, result.room);
  } catch (error) {
    toast(error.message, "error");
    const url = new URL(location.href);
    url.searchParams.delete("room");
    history.replaceState(null, "", url);
    show("lobby");
  }
}

function enterRoom(code, room) {
  roomCode = code;
  resetTable();
  const url = new URL(location.href);
  url.searchParams.set("room", code);
  history.replaceState(null, "", url);
  show("room");
  $("#roomCodeLabel").textContent = code;
  applyState(room);
  if (realtime && socket?.connected) socket.emit("room:join", { code }, () => {});
  else startPolling();
}

function backToLobby() {
  stopPolling();
  roomCode = null;
  state = null;
  const url = new URL(location.href);
  url.searchParams.delete("room");
  history.replaceState(null, "", url);
  show("lobby");
  loadWallet();
}

$("#leaveRoom").addEventListener("click", async () => {
  try { await send("room:leave", `/api/rooms/${roomCode}/leave`); } catch { /* leaving anyway */ }
  backToLobby();
});

$("#startGame").addEventListener("click", async () => {
  try { await send("room:start", `/api/rooms/${roomCode}/start`); } catch (error) { toast(error.message, "error"); }
});

$("#rebuyButton").addEventListener("click", async () => {
  try { await send("room:rebuy", `/api/rooms/${roomCode}/rebuy`); toast("Стек пополнен"); } catch (error) { toast(error.message, "error"); }
});

const inviteUrl = () => `${location.origin}/?room=${roomCode}`;
$("#roomCodeLabel").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(roomCode); toast("Код стола скопирован"); } catch { toast(`Код: ${roomCode}`); }
});
$("#inviteTelegram").addEventListener("click", async () => {
  const share = `https://t.me/share/url?url=${encodeURIComponent(inviteUrl())}&text=${encodeURIComponent(`Сыграем в покер? Стол ${roomCode} 🃏`)}`;
  if (tg) return tg.openTelegramLink(share);
  if (navigator.share) return navigator.share({ title: "FullHouse X", text: `Стол ${roomCode}`, url: inviteUrl() }).catch(() => {});
  try { await navigator.clipboard.writeText(inviteUrl()); toast("Ссылка-приглашение скопирована"); } catch { window.open(share, "_blank", "noopener"); }
});

/* ---------------- table rendering ---------------- */

const seatEls = new Map();
let communityKey = "";
let chatKeys = new Set();
let lastHand = -1;
let celebratedHand = -1;

function resetTable() {
  seatEls.clear();
  $("#seats").replaceChildren();
  $("#community").replaceChildren();
  $("#chatLog").replaceChildren();
  communityKey = "";
  chatKeys = new Set();
  lastHand = -1;
  celebratedHand = -1;
}

function cardEl(card, { deal = false, delay = 0 } = {}) {
  const el = document.createElement("div");
  el.className = "card";
  el.innerHTML = '<div class="back"></div><div class="face"><span class="rank"></span><span class="suit-sm"></span><span class="suit"></span></div>';
  if (deal) { el.classList.add("deal"); el.style.animationDelay = `${delay}ms`; }
  if (card) setTimeout(() => revealCard(el, card), deal ? delay + 260 : 0);
  return el;
}

function revealCard(el, card) {
  if (!card) return el.classList.remove("up");
  const red = card.suit === "H" || card.suit === "D";
  el.classList.toggle("red", red);
  el.querySelector(".rank").textContent = card.rank === "T" ? "10" : card.rank;
  el.querySelector(".suit-sm").textContent = SUITS[card.suit];
  el.querySelector(".suit").textContent = SUITS[card.suit];
  el.dataset.card = card.rank + card.suit;
  el.classList.add("up");
}

// Seats are spread around the ellipse, rotated so you always sit at the bottom.
function seatPosition(index, total, myIndex) {
  const offset = myIndex >= 0 ? myIndex : 0;
  const angle = Math.PI / 2 + ((index - offset) / total) * Math.PI * 2;
  // Narrow screens: pull seats inward so they are not clipped by the screen edge.
  const squeeze = window.innerWidth < 720 ? 0.78 : 1;
  return { x: Math.cos(angle) * squeeze, y: Math.sin(angle) };
}

function applyState(room) {
  if (!room) return;
  clockSkew = room.serverTime ? Date.now() - room.serverTime : 0;
  const prev = state;
  state = room;
  render(prev);
}

function render(prev) {
  const s = state;
  const me = s.players.find(player => player.id === user?.id);
  const myIndex = s.players.findIndex(player => player.id === user?.id);
  const newHand = s.handNumber !== lastHand;
  lastHand = s.handNumber;

  $("#blindsLabel").textContent = `${fmt(s.smallBlind)}/${fmt(s.bigBlind)}`;
  $("#phase").textContent = PHASES[s.phase] || s.phase;
  const potValue = s.pot + s.players.reduce((sum, player) => sum + player.bet, 0);
  if (prev && prev.pot !== s.pot) { $("#potBox").classList.remove("bump"); void $("#potBox").offsetWidth; $("#potBox").classList.add("bump"); }
  $("#pot").textContent = fmt(potValue);

  renderCommunity(s, newHand);
  renderSeats(s, myIndex, newHand);
  renderChat(s);
  renderControls(s, me);
  renderShowdown(s, me);
}

function renderCommunity(s, newHand) {
  const box = $("#community");
  const key = `${s.handNumber}`;
  if (key !== communityKey || newHand) {
    box.replaceChildren();
    communityKey = key;
  }
  const have = box.children.length;
  s.community.slice(have).forEach((card, i) => box.append(cardEl(card, { deal: true, delay: i * 140 })));
  if (s.community.length < have) box.replaceChildren(...s.community.map(card => cardEl(card)));
}

function renderSeats(s, myIndex, newHand) {
  const layer = $("#seats");
  const ids = new Set(s.players.map(player => player.id));
  for (const [id, el] of seatEls) {
    if (!ids.has(id)) { el.seat.remove(); el.bet.remove(); seatEls.delete(id); }
  }
  layer.querySelectorAll(".empty-seat, .dealer-btn").forEach(el => el.remove());
  const total = Math.max(s.players.length, Math.min(s.maxPlayers, 6));
  const winnerIds = new Set((s.winners || []).map(winner => winner.id));

  s.players.forEach((player, index) => {
    let el = seatEls.get(player.id);
    if (!el) {
      const seat = document.createElement("div");
      seat.className = "seat";
      seat.innerHTML = '<div class="hole"></div><div class="plate"><div class="seat-avatar"></div><div class="seat-info"><span class="seat-name"></span><span class="seat-stack"></span></div></div>';
      const bet = document.createElement("div");
      bet.className = "bet hidden";
      bet.innerHTML = '<span class="chip-stack"></span><span class="amount"></span>';
      layer.append(seat, bet);
      el = { seat, bet, cardsKey: "" };
      seatEls.set(player.id, el);
      const avatar = seat.querySelector(".seat-avatar");
      if (player.avatarUrl) {
        const img = new Image();
        img.src = player.avatarUrl;
        img.alt = "";
        img.onerror = () => { avatar.textContent = initials(player.name); };
        avatar.append(img);
      } else {
        avatar.textContent = initials(player.name);
      }
    }
    const { x, y } = seatPosition(index, total, myIndex);
    const isMe = player.id === user?.id;
    Object.assign(el.seat.style, { left: `${50 + x * 50}%`, top: `${50 + y * 52}%` });
    el.seat.className = ["seat", isMe && "me", player.folded && "folded", !player.connected && "away",
      s.turnPlayerId === player.id && "turn", winnerIds.has(player.id) && s.phase === "showdown" && "winner"].filter(Boolean).join(" ");
    el.seat.querySelector(".seat-name").textContent = isMe ? "Вы" : player.name;
    el.seat.querySelector(".seat-stack").textContent = player.sittingOut && player.stack === 0 ? "нет фишек" : fmt(player.stack);
    let tag = el.seat.querySelector(".tag");
    const tagText = player.allIn ? "ОЛЛ-ИН" : !player.connected ? "ВЫШЕЛ" : "";
    if (tagText && !tag) { tag = document.createElement("span"); el.seat.querySelector(".plate").append(tag); }
    if (tag) { tag.textContent = tagText; tag.className = `tag ${player.allIn ? "allin" : ""}`; tag.hidden = !tagText; }

    // Hole cards: rebuild only when the hand changes; flip when cards become known.
    const hole = el.seat.querySelector(".hole");
    const cardsKey = `${s.handNumber}:${player.hasCards || player.cards.length ? 1 : 0}`;
    if (cardsKey !== el.cardsKey) {
      el.cardsKey = cardsKey;
      hole.replaceChildren();
      if (player.hasCards || player.cards.length) {
        for (let i = 0; i < 2; i++) hole.append(cardEl(player.cards[i], { deal: newHand, delay: (index * 2 + i) * 90 }));
      }
    } else {
      [...hole.children].forEach((cardNode, i) => {
        const card = player.cards[i];
        if (card && cardNode.dataset.card !== card.rank + card.suit) revealCard(cardNode, card);
      });
    }
    [...hole.children].forEach(cardNode => cardNode.classList.toggle("win", s.phase === "showdown" && winnerIds.has(player.id)));

    // Bet chips sit between the seat and the pot.
    el.bet.classList.toggle("hidden", !player.bet);
    el.bet.querySelector(".amount").textContent = fmt(player.bet);
    Object.assign(el.bet.style, { left: `${50 + x * 31}%`, top: `${50 + y * 30}%` });

    if (s.dealerPlayerId === player.id) {
      const button = document.createElement("div");
      button.className = "dealer-btn";
      button.textContent = "D";
      Object.assign(button.style, { left: `${50 + x * 38 + (y > 0 ? 7 : -7)}%`, top: `${50 + y * 38}%` });
      layer.append(button);
    }
  });

  for (let i = s.players.length; i < total; i++) {
    const { x, y } = seatPosition(i, total, myIndex);
    const empty = document.createElement("div");
    empty.className = "empty-seat";
    empty.textContent = "+";
    empty.title = "Свободное место — пригласите друга";
    Object.assign(empty.style, { left: `${50 + x * 50}%`, top: `${50 + y * 52}%` });
    layer.append(empty);
  }
}

function renderChat(s) {
  const log = $("#chatLog");
  for (const message of s.chat || []) {
    const key = `${message.at}:${message.text}`;
    if (chatKeys.has(key)) continue;
    chatKeys.add(key);
    const li = document.createElement("li");
    li.textContent = message.text;
    log.append(li);
  }
  while (log.children.length > 40) log.firstElementChild.remove();
  log.scrollTop = log.scrollHeight;
}

function renderControls(s, me) {
  const owner = s.ownerId === user?.id;
  const inHand = ["preflop", "flop", "turn", "river"].includes(s.phase);
  const ready = s.players.filter(player => player.stack > 0).length >= 2;
  $("#startGame").classList.toggle("hidden", !owner || inHand);
  $("#startGame").disabled = !ready;
  $("#startGame").textContent = !ready ? "Ждём второго игрока" : s.phase === "showdown" ? "Раздать сейчас" : "Начать раздачу";
  $("#rebuyButton").classList.toggle("hidden", !me || inHand || me.stack >= s.startingStack);
  if (me) $("#rebuyButton").textContent = `Докупиться до ${fmt(s.startingStack)}`;

  const bar = $("#actionBar");
  const wait = $("#waitBar");
  const options = s.options;
  if (options) {
    if (bar.classList.contains("hidden")) haptic("medium");
    bar.classList.remove("hidden");
    wait.classList.add("hidden");
    const callAll = options.toCall > 0 && options.toCall >= me.stack;
    $("#checkCall").dataset.action = options.canCheck ? "check" : "call";
    $("#checkCall").innerHTML = options.canCheck ? "Чек" : `${callAll ? "Олл-ин" : "Колл"} <b>${fmt(options.toCall)}</b>`;
    const canRaise = options.maxRaiseTo > s.currentBet && !callAll;
    $("#raiseButton").classList.toggle("hidden", !canRaise);
    document.querySelector(".raise-row").classList.toggle("hidden", !canRaise);
    const slider = $("#betAmount");
    const changed = slider.min !== String(options.minRaiseTo) || slider.max !== String(options.maxRaiseTo);
    slider.min = options.minRaiseTo;
    slider.max = options.maxRaiseTo;
    slider.step = Math.max(1, Math.floor(s.bigBlind / 2));
    if (changed) slider.value = options.minRaiseTo;
    updateRaiseLabel();
  } else {
    bar.classList.add("hidden");
    const turnPlayer = s.players.find(player => player.id === s.turnPlayerId);
    let text = "";
    if (turnPlayer) text = `Ходит <b>${escapeHtml(turnPlayer.name)}</b>`;
    else if (s.phase === "showdown" && s.nextHandAt) text = `Следующая раздача через <b id="nextHandIn">…</b>`;
    else if (s.phase === "waiting") text = owner ? (ready ? "Нажмите «Начать раздачу»" : "Пригласите друзей — нужно минимум 2 игрока") : "Ждём, пока создатель стола начнёт игру";
    if (me?.sittingOut && inHand) text = "Вы присоединитесь со следующей раздачи";
    wait.innerHTML = text;
    wait.classList.toggle("hidden", !text);
  }
}

function updateRaiseLabel() {
  const slider = $("#betAmount");
  const value = Number(slider.value);
  const allIn = value >= Number(slider.max);
  $("#raiseButton").innerHTML = `${allIn ? "Олл-ин" : state?.currentBet ? "Рейз до" : "Ставка"} <b>${fmt(value)}</b>`;
  $("#raiseButton").classList.toggle("danger", allIn);
  $("#raiseButton").classList.toggle("primary", !allIn);
}

$("#betAmount").addEventListener("input", updateRaiseLabel);
document.querySelector(".raise-row").addEventListener("click", event => {
  const button = event.target.closest(".quick");
  if (!button || !state?.options) return;
  const { minRaiseTo, maxRaiseTo, toCall } = state.options;
  const pot = state.pot + state.players.reduce((sum, player) => sum + player.bet, 0);
  const targets = { min: minRaiseTo, half: state.currentBet + Math.round((pot + toCall) / 2), pot: state.currentBet + pot + toCall, max: maxRaiseTo };
  $("#betAmount").value = Math.max(minRaiseTo, Math.min(maxRaiseTo, targets[button.dataset.size]));
  updateRaiseLabel();
});

let acting = false;
async function act(action) {
  if (acting || !state?.options) return;
  acting = true;
  const value = Number($("#betAmount").value);
  const allIn = action === "raise" && value >= state.options.maxRaiseTo;
  $("#actionBar").classList.add("hidden");
  haptic("light");
  try {
    await send("game:action", `/api/rooms/${roomCode}/action`, { action: allIn ? "allin" : action, amount: value });
  } catch (error) {
    toast(error.message, "error");
    render();
  } finally {
    acting = false;
  }
}

$("#actionBar").addEventListener("click", event => {
  const button = event.target.closest("[data-action]");
  if (button) act(button.dataset.action);
});

document.addEventListener("keydown", event => {
  if ($("#actionBar").classList.contains("hidden") || event.target.matches("input, select, textarea")) return;
  const key = event.key.toLowerCase();
  if (key === "f") act("fold");
  if (key === "c") act($("#checkCall").dataset.action);
  if (key === "r" && !$("#raiseButton").classList.contains("hidden")) act("raise");
});

function renderShowdown(s, me) {
  const banner = $("#handBanner");
  if (s.phase === "showdown" && s.winners?.length) {
    const best = s.winners[0];
    const hand = best.hand ? ` · ${HANDS[best.hand] || best.hand}` : "";
    banner.textContent = s.winners.length > 1
      ? `Делёж банка: ${s.winners.map(winner => winner.id === user?.id ? "Вы" : winner.name).join(", ")}${hand}`
      : `${best.id === user?.id ? "Вы выиграли" : `${best.name} выигрывает`} ${fmt(best.amount)}${hand}`;
    banner.classList.add("show");
    if (celebratedHand !== s.handNumber && s.winners.some(winner => winner.id === me?.id)) {
      celebratedHand = s.handNumber;
      confetti();
      haptic("heavy");
    }
  } else {
    banner.classList.remove("show");
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

// Smooth turn timer ring and next-hand countdown, independent of network updates.
function frame() {
  if (state && roomCode) {
    const now = Date.now() - clockSkew;
    if (state.turnEndsAt && state.turnPlayerId) {
      const el = seatEls.get(state.turnPlayerId);
      const left = Math.max(0, state.turnEndsAt - now);
      const percent = (left / 45000) * 100;
      const avatar = el?.seat.querySelector(".seat-avatar");
      if (avatar) {
        avatar.style.setProperty("--p", percent.toFixed(1));
        avatar.style.setProperty("--ring", percent < 25 ? "#ff2d2d" : percent < 50 ? "#f5c451" : "#ffffff");
      }
    }
    const next = $("#nextHandIn");
    if (next && state.nextHandAt) next.textContent = `${Math.max(0, Math.ceil((state.nextHandAt - now) / 1000))} с`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && roomCode && !realtime) startPolling();
});

$("#brandLink").addEventListener("click", event => {
  if (roomCode) { event.preventDefault(); toast("Чтобы выйти из-за стола, нажмите «Выйти»"); }
});
$("#balanceChip").addEventListener("click", () => {
  if (!roomCode) document.querySelector(".fortune").scrollIntoView({ behavior: "smooth", block: "center" });
});

authenticate();
