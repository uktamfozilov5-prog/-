const $ = selector => document.querySelector(selector);
let token = localStorage.getItem("poker_token");
let user = JSON.parse(localStorage.getItem("poker_user") || "null");
let roomCode = null;
let state = null;
let pollTimer = null;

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
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

async function authenticate() {
  try {
    if (window.Telegram?.WebApp) {
      window.Telegram.WebApp.ready();
      const initData = window.Telegram.WebApp.initData;
      if (initData) {
        const result = await api("/api/auth/telegram", { method: "POST", body: JSON.stringify({ initData }) });
        token = result.token;
        user = result.user;
        await finishAuthentication();
        return;
      }
    }
    if (token) {
      try {
        const result = await api("/api/auth/me");
        user = result.user;
        localStorage.setItem("poker_user", JSON.stringify(user));
        await finishAuthentication();
        return;
      } catch {
        token = null;
        user = null;
        localStorage.removeItem("poker_token");
        localStorage.removeItem("poker_user");
      }
    }
    showNetlifyLogin();
  } catch (error) {
    showNetlifyLogin(error.message);
  }
}

async function finishAuthentication() {
  localStorage.setItem("poker_token", token);
  localStorage.setItem("poker_user", JSON.stringify(user));
  $("#profileButton").textContent = (user.username || user.displayName || "P").replace(/^@/, "").charAt(0).toUpper;
  $("#profileButton").title = user.username || user.displayName || "";
  $("#authScreen").classList.add("hidden");
  $("#lobby").classList.remove("hidden");
  setConnection("connected", "Онлайн");
  notify(`Вход выполнен как ${user.username || user.displayName}`);
}

function showNetlifyLogin(errorMessage) {
  token = null;
  user = null;
  $("#authScreen").classList.remove("hidden");
  $("#lobby").classList.add("hidden");
  $("#room").classList.add("hidden");
  setConnection("error", "Требуется вход");
  if (errorMessage) $("#authDescription").textContent = errorMessage;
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
  $("#roomCodeLabel").textContent = roomCode;
  $("#community").innerHTML = state.community.map(card => cardHtml(card)).join("");
  $("#pot").textContent = state.pot;
  const phaseNames = { waiting: "ОЖИДАНИЕ", preflop: "PRE-FLOP", flop: "FLOP", turn: "TURN", river: "RIVER", showdown: "SHOWDOWN" };
  $("#phase").textContent = phaseNames[state.phase] || state.phase;
  $("#dealerComment").textContent = state.winners?.length
    ? `${state.winners.map(w => w.name).join(", ")}: ${state.winners[0].hand}`
    : state.phase === "waiting" ? "Ждём игроков..." : "Ходите спокойно.";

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
  $("#startGame").textContent = waiting ? "Ждём второго игрока" : "Начать игру";
  $("#copyRoomId").classList.toggle("hidden", !waiting);
  $("#inviteTelegram").classList.toggle("hidden", !waiting);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

async function openRoom(code) {
  roomCode = code.toUpperCase();
  $("#lobby").classList.add("hidden");
  $("#room").classList.remove("hidden");
  await refreshRoom();
  clearInterval(pollTimer);
  pollTimer = setInterval(refreshRoom, 1800);
}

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
  } catch (error) { notify(error.message); }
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
$("#copyInvite").addEventListener("click", async () => {
  const url = `${location.origin}${location.pathname}?room=${roomCode}`;
  await navigator.clipboard?.writeText(url);
  notify("Ссылка скопирована");
});
$("#copyRoomId").addEventListener("click", async () => {
  await navigator.clipboard?.writeText(roomCode);
  notify("ID комнаты скопирован");
});
$("#inviteTelegram").addEventListener("click", () => {
  const url = `${location.origin}${location.pathname}?room=${roomCode}`;
  const text = `Присоединяйся к FullHouse X: ${roomCode}`;
  window.open(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
});

async function openLinkedRoom() {
  const code = new URL(location.href).searchParams.get("room");
  if (code) {
    $("#roomCode").value = code;
    $("#joinForm").dispatchEvent(new Event("submit", { cancelable: true }));
  }
}

async function exchangeNetlifyToken(netlifyToken) {
  try {
    const result = await api("/api/auth/netlify", {
      method: "POST",
      body: JSON.stringify({ token: netlifyToken })
    });
    token = result.token;
    user = result.user;
    await finishAuthentication();
    await openLinkedRoom();
  } catch (error) {
    showNetlifyLogin(error.message);
  }
}

$("#netlifyLogin").addEventListener("click", () => {
  if (!window.netlifyIdentity) {
    showNetlifyLogin("Netlify Identity не загрузился. Проверьте конфигурацию Netlify.");
    return;
  }
  fetch("/.netlify/identity/settings")
    .then(async response => {
      const contentType = response.headers.get("content-type") || "";
      if (!response.ok || !contentType.includes("application/json")) {
        throw new Error("Netlify Identity не включён для этого сайта");
      }
      await response.json();
      window.netlifyIdentity.init();
      window.netlifyIdentity.open();
    })
    .catch(error => showNetlifyLogin(error.message));
});

async function netlifyRequest(path, body, asJson = false) {
  const response = await fetch(`/.netlify/identity/${path}`, {
    method: "POST",
    headers: asJson
      ? { "Content-Type": "application/json" }
      : { "Content-Type": "application/x-www-form-urlencoded" },
    body: asJson ? JSON.stringify(body) : new URLSearchParams(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.error_description || data.error || "Ошибка Netlify Identity");
  return data;
}

$("#netlifyForm").addEventListener("submit", async event => {
  event.preventDefault();
  try {
    const data = await netlifyRequest("token", {
      grant_type: "password",
      username: $("#netlifyEmail").value.trim(),
      password: $("#netlifyPassword").value
    });
    await exchangeNetlifyToken(data.access_token);
  } catch (error) {
    showNetlifyLogin(error.message);
  }
});

$("#netlifySignup").addEventListener("click", async () => {
  try {
    const email = $("#netlifyEmail").value.trim();
    const password = $("#netlifyPassword").value;
    if (!email || password.length < 6) throw new Error("Введите email и пароль длиной не менее 6 символов");
    const data = await netlifyRequest("signup", {
      email,
      password,
      data: { full_name: $("#netlifyName").value.trim() || email.split("@")[0] }
    }, true);
    if (data.access_token) {
      await exchangeNetlifyToken(data.access_token);
      return;
    }
    showNetlifyLogin("Регистрация создана. Подтвердите email, затем войдите.");
  } catch (error) {
    showNetlifyLogin(error.message);
  }
});

if (window.netlifyIdentity) {
  window.netlifyIdentity.on("login", netlifyUser => {
    Promise.resolve(netlifyUser.jwt()).then(exchangeNetlifyToken).finally(() => window.netlifyIdentity.close());
  });
  window.netlifyIdentity.on("logout", () => {
    localStorage.removeItem("poker_token");
    localStorage.removeItem("poker_user");
    showNetlifyLogin();
  });
}

authenticate().then(() => {
  if (token && user) openLinkedRoom();
});
