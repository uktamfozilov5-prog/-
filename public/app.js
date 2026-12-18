const $ = selector => document.querySelector(selector);
let token = localStorage.getItem("poker_token");
let user = JSON.parse(localStorage.getItem("poker_user") || "null");
let roomCode = null;
let state = null;
let pollTimer = null;
const productionUrl = "https://full-housex.vercel.app";

const connection = $("#connection");
const toast = $("#toast");

function setConnection(kind, text) {
  connection.className = `status ${kind}`;
  connection.innerHTML = `<i></i>${text}`;
}

function notify(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

async function authenticate() {
  $("#roomCode").value = "";
  let webApp = window.Telegram?.WebApp;
  for (let attempt = 0; !webApp && attempt < 40; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    webApp = window.Telegram?.WebApp;
  }
  if (!webApp) {
    if (token && user) {
      try {
        const result = await api("/api/auth/me");
        user = result.user;
        await finishAuthentication();
        await openLinkedRoom();
        return;
      } catch {}
    }
    try {
      const result = await api("/api/auth/me");
      token = localStorage.getItem("poker_token");
      user = result.user;
      await finishAuthentication();
    } catch {
      showAccountLogin();
    }
    return;
  }
  webApp.ready();
  webApp.expand();
  $("#accountForm").classList.add("hidden");
  const initData = webApp.initData;
  const telegramUser = webApp.initDataUnsafe?.user;
  if (telegramUser) {
    renderProfile({
      username: telegramUser.username ? `@${telegramUser.username}` : null,
      first_name: telegramUser.first_name || "",
      displayName: telegramUser.username ? `@${telegramUser.username}` : [telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(" "),
      avatarUrl: telegramUser.photo_url || null
    });
  }
  if (!initData) {
    if (token && user) {
      await finishAuthentication();
      await openLinkedRoom();
    } else if (telegramUser) {
      showAuthenticationError("Ожидание данных Telegram...");
    } else {
      showAccountLogin("Войдите или зарегистрируйтесь");
    }
    return;
  }
  try {
    const result = await api("/api/auth/telegram", { method: "POST", body: JSON.stringify({ initData }) });
    token = result.token;
    user = result.user;
    await finishAuthentication();
    await openLinkedRoom();
  } catch (error) {
    showAuthenticationError(error.message);
  }
}

async function finishAuthentication() {
  localStorage.setItem("poker_token", token);
  localStorage.setItem("poker_user", JSON.stringify(user));
  renderProfile(user);
  $("#authScreen").classList.add("hidden");
  $("#lobby").classList.remove("hidden");
  setConnection("connected", "Онлайн");
  notify(`Вход выполнен как ${user.username || user.displayName}`);
}

function renderProfile(profile) {
  const label = profile.username || profile.displayName || profile.first_name || "Telegram";
  $("#profileName").textContent = label;
  $("#profileButton").replaceChildren();
  if (profile.avatarUrl) {
    const avatar = document.createElement("img");
    avatar.src = profile.avatarUrl;
    avatar.alt = label;
    avatar.referrerPolicy = "no-referrer";
    $("#profileButton").appendChild(avatar);
  } else {
    $("#profileButton").textContent = label.replace(/^@/, "").charAt(0).toUpperCase();
  }
  $("#profileButton").title = label;
}

function showAuthenticationError(errorMessage) {
  token = null;
  user = null;
  localStorage.removeItem("poker_token");
  localStorage.removeItem("poker_user");
  $("#authScreen").classList.remove("hidden");
  $("#lobby").classList.add("hidden");
  $("#room").classList.add("hidden");
  setConnection("error", "Требуется вход");
  if (errorMessage) $("#authDescription").textContent = errorMessage;
}

function showAccountLogin(errorMessage) {
  $("#accountForm").classList.remove("hidden");
  $("#authDescription").textContent = errorMessage || "Войдите или зарегистрируйтесь";
  showAuthenticationError(errorMessage);
  $("#accountForm").classList.remove("hidden");
}

function cardHtml(card, back = false) {
  if (back) return '<div class="card back">♠</div>';
  if (!card) return '<div class="card back">?</div>';
  const red = card.suit === "H" || card.suit === "D";
  const symbols = { S: "♠", H: "♥", D: "♦", C: "♣" };
  return `<div class="card ${red ? "red" : ""}">${card.rank}${symbols[card.suit]}</div>`;
}

function render() {
  if (!state) return;
  $("#roomCodeLabel").textContent = "АКТИВНА";
  $("#community").innerHTML = state.community.map(card => cardHtml(card)).join("");
  $("#pot").textContent = state.pot;
  const phaseNames = { waiting: "ОЖИДАНИЕ", preflop: "PRE-FLOP", flop: "FLOP", turn: "TURN", river: "RIVER", showdown: "SHOWDOWN" };
  $("#phase").textContent = phaseNames[state.phase] || state.phase;
  $("#dealerComment").textContent = state.winners?.length
    ? `${state.winners.map(w => w.name).join(", ")}: ${state.winners[0].hand}`
    : state.phase === "waiting" ? "Waiting for players..." : "Take your turn.";

  $("#seats").innerHTML = state.players.map(player => `
    <div class="seat ${player.folded ? "folded" : ""} ${state.turnPlayerId === player.id ? "current" : ""}">
      <div class="seat-name"><span>${escapeHtml(player.name)}</span><span>${player.stack}</span></div>
      <div class="seat-cards">${player.cards?.length ? player.cards.map(card => cardHtml(card)).join("") : '<div class="card back">?</div><div class="card back">?</div>'}</div>
    </div>`).join("");

  const myTurn = state.turnPlayerId === user?.id;
  $("#actionBar").classList.toggle("hidden", !myTurn);
  if (myTurn) {
    const me = state.players.find(player => player.id === user.id);
    const canCheck = me && me.bet === state.currentBet;
    $("#checkCall").textContent = canCheck ? "Чек" : "Колл";
    $("#checkCall").dataset.action = canCheck ? "check" : "call";
  }
  const waiting = state.phase === "waiting" && state.players.length < 2;
  $("#startGame").disabled = waiting;
  $("#startGame").textContent = waiting ? "Waiting for 2nd player" : "Start Game";
  $("#inviteTelegram").classList.toggle("hidden", !waiting);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

async function openRoom(code) {
  roomCode = code.toUpperCase();
  sessionStorage.setItem("poker_room", roomCode);
  localStorage.setItem("poker_room", roomCode);
  const url = new URL(location.href);
  url.searchParams.set("room", roomCode);
  history.replaceState(null, "", url);
  $("#lobby").classList.add("hidden");
  $("#room").classList.remove("hidden");
  $("#dealerRoomCode").textContent = roomCode;
  $("#dealerRoomCode").hidden = false;
  await refreshRoom();
  clearInterval(pollTimer);
  pollTimer = setInterval(refreshRoom, 1800);
}

function leaveRoom() {
  clearInterval(pollTimer);
  pollTimer = null;
  roomCode = null;
  state = null;
  sessionStorage.removeItem("poker_room");
  localStorage.removeItem("poker_room");
  const url = new URL(location.href);
  url.searchParams.delete("room");
  history.replaceState(null, "", url);
  $("#roomCode").value = "";
  $("#dealerRoomCode").hidden = true;
  $("#room").classList.add("hidden");
  $("#lobby").classList.remove("hidden");
}

$("#leaveRoom").addEventListener("click", leaveRoom);

async function refreshRoom() {
  if (!roomCode) return;
  try {
    state = await api(`/api/rooms/${encodeURIComponent(roomCode)}`);
    render();
  } catch (error) {
    notify(error.message);
  }
}

$("#createRoom").addEventListener("click", async () => {
  try {
    const result = await api("/api/rooms", { method: "POST", body: JSON.stringify({}) });
    roomCode = result.code;
    await openRoom(roomCode);
  } catch (error) { notify(error.message); }
});

$("#joinForm").addEventListener("submit", async event => {
  event.preventDefault();
  const code = $("#roomCode").value.trim();
  if (!/^[A-Z]{6}$/.test(code) || /[IO]/.test(code)) return notify("Введите 6 букв, кроме I и O");
  try {
    const result = await api(`/api/rooms/${encodeURIComponent(code.toUpperCase())}/join`, { method: "POST", body: "{}" });
    await openRoom(result.code);
  } catch (error) {
    $("#roomCode").value = "";
    const url = new URL(location.href);
    if (url.searchParams.get("room")) {
      url.searchParams.delete("room");
      history.replaceState(null, "", url);
    }
    notify(error.message);
  }
});

$("#startGame").addEventListener("click", async () => {
  try {
    state = await api(`/api/rooms/${roomCode}/start`, { method: "POST", body: "{}" });
    render();
  } catch (error) { notify(error.message); }
});

$("#actionBar").addEventListener("click", async event => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  try {
    state = await api(`/api/rooms/${roomCode}/action`, {
      method: "POST",
      body: JSON.stringify({ action, amount: action === "raise" ? Number($("#betAmount").value) : 0 })
    });
    render();
  } catch (error) { notify(error.message); }
});

$("#betAmount").addEventListener("input", event => $("#betValue").textContent = event.target.value);
$("#roomCode").addEventListener("input", event => {
  event.target.value = event.target.value.toUpperCase().replace(/[^A-Z]/g, "").replace(/[IO]/g, "").slice(0, 6);
});
$("#dealerRoomCode").addEventListener("click", async () => {
  await navigator.clipboard?.writeText(roomCode);
  notify("Код комнаты скопирован");
});
$("#copyInvite").addEventListener("click", async () => {
  const url = `${productionUrl}/?room=${roomCode}`;
  await navigator.clipboard?.writeText(url);
  notify("Ссылка скопирована");
});
$("#inviteTelegram").addEventListener("click", () => {
  const url = `${productionUrl}/?room=${roomCode}`;
  const text = `Присоединяйся к FullHouse X: ${roomCode}`;
  window.open(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
});

async function openLinkedRoom() {
  const code = new URL(location.href).searchParams.get("room");
  if (code) {
    const normalizedCode = code.toUpperCase();
    $("#roomCode").value = "";
    $("#joinForm").dispatchEvent(new Event("submit", { cancelable: true }));
  }
}

async function submitAccount(path) {
  const username = $("#accountUsername").value.trim();
  const password = $("#accountPassword").value;
  if (!username || !password) return notify("Введите никнейм и пароль");
  try {
    const result = await api(`/api/auth/${path}`, {
      method: "POST",
      body: JSON.stringify({ username, password })
    });
    token = result.token;
    user = result.user;
    await finishAuthentication();
    await openLinkedRoom();
  } catch (error) {
    notify(error.message);
  }
}

$("#accountForm").addEventListener("submit", event => {
  event.preventDefault();
  submitAccount("login");
});

$("#accountRegister").addEventListener("click", () => submitAccount("register"));

$("#accountUsername").addEventListener("input", event => {
  event.target.value = event.target.value.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 24);
});

authenticate().then(() => {
  if (token && user) openLinkedRoom();
});
