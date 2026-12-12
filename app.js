const SESSION_KEY = "arti-supabase-session-v1";
const LEGACY_USERS_KEY = "arti-users-v1";
const THEME_KEY = "arti-theme-v1";
const DAY_NAMES = ["ВС", "ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ"];
const SUPABASE_URL = window.ARTI_SUPABASE_CONFIG?.url;
const SUPABASE_KEY = window.ARTI_SUPABASE_CONFIG?.publishableKey;

let users = [];
let currentUserId = null;
let session = loadJson(SESSION_KEY, null);
let calendarDate = new Date();
let authMode = "login";
let selectedKey = todayKey();
let isAdmin = false;
let profileSaveQueue = Promise.resolve();

function todayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function loadJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function escapeHtml(value) {
  const span = document.createElement("span");
  span.textContent = value;
  return span.innerHTML;
}

function currentUser() {
  return users.find((user) => user.id === currentUserId);
}

function saveSession(authSession) {
  session = {
    ...authSession,
    expires_at: authSession.expires_at || Math.floor(Date.now() / 1000) + (authSession.expires_in || 3600),
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function clearSession() {
  session = null;
  currentUserId = null;
  users = [];
  isAdmin = false;
  localStorage.removeItem(SESSION_KEY);
}

function defaultUser(name) {
  return {
    name,
    username: name,
    xp: 0,
    level: 1,
    streak: 0,
    maxStreak: 0,
    xpHistory: {},
    achievements: [{ id: "start", title: "Первая цель", description: "Начало нового пути.", date: todayKey(), automatic: false }],
    habits: [
      { id: 1, name: "Прочитать 10 страниц книги по саморазвитию", category: "Учёба", type: "count", goal: 10, xp: 25, days: [1,2,3,4,5,6,0], progress: {} },
      { id: 2, name: "Медитация 10 минут", category: "Для себя", type: "check", goal: 1, xp: 20, days: [1,2,3,4,5,6,0], progress: {} },
      { id: 3, name: "Составить план на день", category: "Привычки", type: "check", goal: 1, xp: 15, days: [1,2,3,4,5,6,0], progress: {} },
      { id: 4, name: "Тренировка или прогулка", category: "Спорт", type: "check", goal: 1, xp: 25, days: [1,2,3,4,5,6,0], progress: {} },
      { id: 5, name: "Записать одну мысль дня", category: "Для себя", type: "check", goal: 1, xp: 10, days: [1,2,3,4,5,6,0], progress: {} },
    ],
  };
}

function legacyUserByName(name) {
  const legacyUsers = loadJson(LEGACY_USERS_KEY, []);
  return legacyUsers.find((user) => user.name?.trim().toLocaleLowerCase("ru-RU") === name.trim().toLocaleLowerCase("ru-RU"));
}

async function usernameEmail(username) {
  const normalized = username.trim().normalize("NFKC").toLocaleLowerCase("ru-RU");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `user-${hash}@arti.invalid`;
}

async function responseJson(response) {
  if (response.status === 204) return null;
  const raw = await response.text();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Сервер вернул ответ в неизвестном формате.");
  }
}

function apiError(payload, fallback) {
  return payload?.msg || payload?.message || payload?.error_description || payload?.error || fallback;
}

async function authRequest(path, body, accessToken = SUPABASE_KEY) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await responseJson(response);
  if (!response.ok) throw new Error(apiError(payload, `Ошибка входа (${response.status}).`));
  return payload;
}

async function refreshSession() {
  if (!session?.refresh_token) throw new Error("Сеанс завершён. Войдите снова.");
  const refreshed = await authRequest("token?grant_type=refresh_token", { refresh_token: session.refresh_token });
  saveSession(refreshed);
  return session;
}

async function supabaseRequest(path, options = {}, retry = true) {
  if (!session?.access_token) throw new Error("Сначала войдите в аккаунт.");
  if (session.expires_at * 1000 < Date.now() + 30_000) await refreshSession();

  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${session.access_token}`,
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.prefer ? { Prefer: options.prefer } : {}),
  };
  let response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: options.method || "GET",
    headers,
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });

  if (response.status === 401 && retry && session.refresh_token) {
    await refreshSession();
    return supabaseRequest(path, options, false);
  }
  const payload = await responseJson(response);
  if (!response.ok) throw new Error(apiError(payload, `Ошибка базы данных (${response.status}).`));
  return payload;
}

function profileFromRow(row) {
  return { ...(row.data || {}), id: row.id, username: row.username, name: row.display_name };
}

function profileData(user) {
  const { id, username, name, pin, ...data } = user;
  return data;
}

async function persistUser(user) {
  await supabaseRequest(`profiles?id=eq.${encodeURIComponent(user.id)}`, {
    method: "PATCH",
    body: { display_name: user.name, data: profileData(user) },
    prefer: "return=minimal",
  });
}

async function saveUsers() {
  const user = currentUser();
  if (!user) return false;
  migrateUser(user);
  calculateStreak(user);
  const snapshot = structuredClone(user);
  profileSaveQueue = profileSaveQueue.catch(() => {}).then(() => persistUser(snapshot));
  try {
    await profileSaveQueue;
    renderAll();
    return true;
  } catch (error) {
    showToast(`Не удалось сохранить: ${error.message}`);
    return false;
  }
}

async function loadAccount() {
  if (!session?.user?.id) throw new Error("Не удалось определить аккаунт. Войдите снова.");
  currentUserId = session.user.id;
  const encodedId = encodeURIComponent(currentUserId);
  const rows = await supabaseRequest(`profiles?id=eq.${encodedId}&select=id,username,display_name,data`);
  let row = rows?.[0];

  if (!row) {
    const name = session.user.user_metadata?.display_name || session.user.user_metadata?.username || "Пользователь";
    const username = session.user.user_metadata?.username || name;
    const inserted = await supabaseRequest("profiles", {
      method: "POST",
      body: { id: currentUserId, username, display_name: name, data: {} },
      prefer: "return=representation",
    });
    row = inserted?.[0];
  }
  if (!row) throw new Error("Профиль не найден. Проверьте таблицы и триггер из supabase/schema.sql.");

  let user = profileFromRow(row);
  if (!Array.isArray(user.habits) || !Array.isArray(user.achievements)) {
    const legacy = legacyUserByName(user.name);
    if (legacy) {
      user = { ...legacy, id: currentUserId, username: row.username, name: row.display_name };
      delete user.pin;
    } else {
      user = { ...defaultUser(row.display_name), id: currentUserId, username: row.username };
    }
  }
  migrateUser(user);
  calculateStreak(user);
  users = [user];
  isAdmin = await supabaseRequest("rpc/is_admin", { method: "POST", body: {} });

  if (isAdmin) {
    const profiles = await supabaseRequest("profiles?select=id,username,display_name,data&order=created_at.asc");
    users = profiles.map((profile) => {
      let loaded = profileFromRow(profile);
      if (!Array.isArray(loaded.habits) || !Array.isArray(loaded.achievements)) {
        loaded = { ...defaultUser(loaded.name), ...loaded };
      }
      migrateUser(loaded);
      calculateStreak(loaded);
      return loaded;
    });
  }
  await persistUser(user);
  document.querySelector("#authScreen").classList.add("hidden");
  renderAll();
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  document.querySelector("#themeToggleSidebar").textContent = theme === "dark" ? "☀" : "◐";
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#090b0d" : "#fffafa";
}

setTheme(localStorage.getItem(THEME_KEY) || "dark");

document.querySelector("#themeToggleSidebar").addEventListener("click", () => {
  setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
});

document.querySelectorAll("[data-auth-tab]").forEach((button) => {
  button.addEventListener("click", () => {
    authMode = button.dataset.authTab;
    document.querySelectorAll("[data-auth-tab]").forEach((item) => item.classList.toggle("active", item === button));
    document.querySelector("#authSubmit").textContent = authMode === "login" ? "Войти" : "Создать профиль";
  });
});

document.querySelector("#authForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = document.querySelector("#authName").value.trim();
  const pin = document.querySelector("#authPin").value.trim();
  const error = document.querySelector("#authError");
  const submitButton = document.querySelector("#authSubmit");
  if (name.length < 2 || pin.length < 8) {
    error.textContent = "Введите имя и PIN-код не короче 8 символов.";
    return;
  }
  error.textContent = "";
  submitButton.disabled = true;
  submitButton.textContent = authMode === "login" ? "Входим..." : "Создаём аккаунт...";

  try {
    const email = await usernameEmail(name);
    if (authMode === "register") {
      const payload = await authRequest("signup", {
        email,
        password: pin,
        data: { username: name, display_name: name },
      });
      const authSession = payload.session || payload;
      if (!authSession.access_token) {
        throw new Error("Аккаунт создан, но Supabase ждёт подтверждение email. Выключи Confirm email в настройках Auth и войди снова.");
      }
      saveSession(authSession);
    } else {
      const payload = await authRequest("token?grant_type=password", { email, password: pin });
      saveSession(payload);
    }
    await loadAccount();
  } catch (requestError) {
    const message = requestError instanceof TypeError
      ? "Не удалось связаться с Supabase. Проверь URL, ключ и настройки проекта."
      : requestError.message;
    if (/invalid login credentials/i.test(message)) error.textContent = "Неверное имя или PIN-код.";
    else if (/profiles_username_ci_unique|duplicate key/i.test(message)) error.textContent = "Это имя уже занято. Выбери другое.";
    else error.textContent = message;
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = authMode === "login" ? "Войти" : "Создать профиль";
  }
});

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 1800);
}

function habitsForDate(user, key) {
  const date = new Date(`${key}T12:00:00`);
  return user.habits.filter((habit) => habit.days.includes(date.getDay()));
}

function habitProgress(habit, key) {
  return habit.progress?.[key] ?? 0;
}

function isDone(habit, key) {
  const progress = habitProgress(habit, key);
  return habit.type === "check" ? progress >= 1 : progress >= habit.goal;
}

function calculateStreak(user) {
  let streak = 0;
  const cursor = new Date();
  const today = todayKey(cursor);
  const todayHabits = habitsForDate(user, today);
  if (todayHabits.length === 0 || todayHabits.every((habit) => isDone(habit, today))) {
    cursor.setDate(cursor.getDate());
  } else {
    cursor.setDate(cursor.getDate() - 1);
  }

  for (let index = 0; index < 365; index++) {
    const key = todayKey(cursor);
    const habits = habitsForDate(user, key);
    if (habits.length) {
      if (!habits.every((habit) => isDone(habit, key))) break;
      streak++;
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  user.streak = streak;
  user.maxStreak = Math.max(user.maxStreak || 0, streak);
  unlockAchievements(user);
  return streak;
}

function unlockAchievements(user) {
  const milestones = [3, 7, 10, 25, 50, 100, 365];
  if ((user.totalXp || 0) > 0 && !user.achievements.some((item) => item.id === "first-task")) {
    user.achievements.push({
      id: "first-task",
      title: "Первое задание",
      description: "Выполнено первое задание — начало положено.",
      date: todayKey(),
      automatic: true,
    });
  }
  milestones.forEach((days) => {
    if (user.streak >= days && !user.achievements.some((item) => item.id === `streak-${days}`)) {
      user.achievements.push({
        id: `streak-${days}`,
        title: `Серия ${days} дней`,
        description: `Молния горела ${days} дней подряд.`,
        date: todayKey(),
        automatic: true,
      });
    }
  });
}

function addXp(user, amount, key = todayKey()) {
  user.xp += amount;
  user.totalXp = (user.totalXp || 0) + amount;
  user.xpHistory[key] = (user.xpHistory[key] || 0) + amount;
  while (user.xp >= user.level * 100) {
    user.xp -= user.level * 100;
    user.level++;
  }
}

function removeXpForUndo(user, amount, key) {
  user.xp = Math.max(0, user.xp - amount);
  user.xpHistory[key] = Math.max(0, (user.xpHistory[key] || 0) - amount);
  user.totalXp = Math.max(0, (user.totalXp || 0) - amount);
}

function migrateUser(user) {
  user.maxStreak = user.maxStreak || 0;
  user.totalXp = user.totalXp ?? Object.values(user.xpHistory || {}).reduce((sum, xp) => sum + xp, 0) + user.xp;
  user.achievements ||= [];
  user.habits ||= [];
  user.habits.forEach((task) => {
    task.category ||= /книг|читать|учеб|обуч|язык/i.test(task.name) ? "Учёба"
      : /спорт|бег|трен|заряд/i.test(task.name) ? "Спорт"
        : /медитац|отдых|мысл|себя/i.test(task.name) ? "Для себя" : "Привычки";
    task.progress ||= {};
    task.days ||= [0, 1, 2, 3, 4, 5, 6];
  });
  const starterTasks = [
    { id: "starter-read", name: "Прочитать 10 страниц книги по саморазвитию", category: "Учёба", type: "count", goal: 10, xp: 25 },
    { id: "starter-meditate", name: "Медитация 10 минут", category: "Для себя", type: "check", goal: 1, xp: 20 },
    { id: "starter-plan", name: "Составить план на день", category: "Привычки", type: "check", goal: 1, xp: 15 },
    { id: "starter-sport", name: "Тренировка или прогулка", category: "Спорт", type: "check", goal: 1, xp: 25 },
    { id: "starter-reflect", name: "Записать одну мысль дня", category: "Для себя", type: "check", goal: 1, xp: 10 },
  ];
  starterTasks.forEach((task) => {
    if (!user.habits.some((item) => item.id === task.id || item.name === task.name)) {
      user.habits.push({ ...task, days: [0, 1, 2, 3, 4, 5, 6], progress: {} });
    }
  });
}

function renderAll() {
  const user = currentUser();
  if (!user) {
    document.querySelector("#authScreen").classList.remove("hidden");
    return;
  }
  migrateUser(user);
  calculateStreak(user);
  renderProfile(user);
  renderHabits(user);
  renderWeek(user);
  renderAchievements(user);
  renderCalendar(user);
  document.querySelector("#profileAdmin").hidden = !isAdmin;
  if (isAdmin) renderAdmin();
}

function renderProfile(user) {
  document.querySelector("#profileName").textContent = user.name;
  document.querySelector("#avatarInitial").textContent = user.name.charAt(0).toUpperCase();
  document.querySelector("#profileLargeAvatar").textContent = user.name.charAt(0).toUpperCase();
  document.querySelector("#profileDisplayName").textContent = user.name;
  document.querySelector("#sidebarLevel").textContent = `Уровень ${user.level}`;
  document.querySelector("#levelNumber").textContent = user.level;
  document.querySelector("#streakCount").textContent = user.streak;
  document.querySelector("#streakRecord").textContent = user.maxStreak || 0;
  document.querySelector("#profileSummary").textContent = `Уровень ${user.level} · серия ${user.streak} ${pluralDays(user.streak)}`;
  document.querySelector("#profileLevel").textContent = user.level;
  document.querySelector("#profileTotalXp").textContent = user.totalXp || 0;
  document.querySelector("#profileAchievementCount").textContent = user.achievements.length;
  const todaysTasks = habitsForDate(user, todayKey());
  const isLightningLit = todaysTasks.length > 0 && todaysTasks.every((task) => isDone(task, todayKey()));
  document.querySelector("#streakCard").classList.toggle("active", isLightningLit);
  document.querySelector("#streakCard").setAttribute("aria-label", isLightningLit ? "Серия молний горит" : "Серия молний пока не горит");
  const needed = user.level * 100;
  const percent = Math.min(100, Math.round((user.xp / needed) * 100));
  document.querySelector("#xpText").textContent = `${user.xp} / ${needed} XP`;
  document.querySelector("#xpPercent").textContent = `${percent}%`;
  document.querySelector("#xpFill").style.width = `${percent}%`;
  document.querySelector("#levelMedal").textContent = ["I","II","III","IV","V"][Math.min(user.level - 1, 4)] || "★";
  const nameInput = document.querySelector("#nameInput");
  if (nameInput) nameInput.value = user.name;
  const adminHabits = document.querySelector("#adminHabits");
  if (adminHabits) adminHabits.textContent = user.habits.length;
  const adminXp = document.querySelector("#adminXp");
  if (adminXp) adminXp.textContent = user.totalXp || 0;
  const adminAchievements = document.querySelector("#adminAchievements");
  if (adminAchievements) adminAchievements.textContent = user.achievements.length;

  const now = new Date();
  document.querySelector("#dateLabel").textContent = now.toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
  const hour = now.getHours();
  document.querySelector("#greeting").textContent = hour < 12 ? "Доброе утро" : hour < 18 ? "Добрый день" : "Добрый вечер";
}

function pluralDays(value) {
  const lastTwo = value % 100;
  if (lastTwo >= 11 && lastTwo <= 14) return "дней";
  return value % 10 === 1 ? "день" : value % 10 >= 2 && value % 10 <= 4 ? "дня" : "дней";
}

function renderWeek(user) {
  const selected = loadSelectedDate();
  const offset = (selected.getDay() + 6) % 7;
  const monday = new Date(selected);
  monday.setDate(selected.getDate() - offset);
  const strip = document.querySelector("#weekStrip");
  strip.innerHTML = "";
  for (let index = 0; index < 7; index++) {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    const key = todayKey(date);
    const habits = habitsForDate(user, key);
    const done = habits.length > 0 && habits.every((habit) => isDone(habit, key));
    const button = document.createElement("button");
    button.className = `week-day${done ? " done" : ""}${key === selectedKey ? " active" : ""}`;
    button.dataset.date = key;
    button.innerHTML = `<span>${DAY_NAMES[date.getDay()]}</span><b>${date.getDate()}</b>`;
    strip.appendChild(button);
  }
}

function loadSelectedDate() {
  return new Date(`${selectedKey}T12:00:00`);
}

function renderHabits(user) {
  const habits = habitsForDate(user, selectedKey);
  const list = document.querySelector("#todayHabitList");
  list.innerHTML = habits.map((habit) => habitCard(habit)).join("") || `<div class="habit-item"><span></span><div class="habit-main"><span class="habit-name">Свободный день</span><span class="habit-meta">Нет заданий по расписанию</span></div></div>`;
  document.querySelector("#todayCount").textContent = `${habits.filter((habit) => isDone(habit, selectedKey)).length} / ${habits.length} выполнено`;
  document.querySelector("#allHabitList").innerHTML = user.habits.map((habit) => habitCard(habit)).join("") || `<div class="habit-item"><div class="habit-main"><span class="habit-name">Заданий пока нет</span></div></div>`;
}

function habitCard(habit) {
  const progress = habitProgress(habit, selectedKey);
  const done = isDone(habit, selectedKey);
  const schedule = habit.days.length === 7 ? "Каждый день" : habit.days.map((day) => ["ВС","ПН","ВТ","СР","ЧТ","ПТ","СБ"][day]).join(", ");
  const left = habit.type === "check"
    ? `<button class="habit-check" data-check="${habit.id}" aria-label="Выполнить">✓</button>`
    : `<div></div>`;
  const middle = habit.type === "count"
    ? `<div class="count-control"><button data-count="-1" data-id="${habit.id}">−</button><strong>${progress}/${habit.goal}</strong><button data-count="1" data-id="${habit.id}">+</button></div>`
    : `<span class="habit-xp">+${habit.xp} XP</span>`;
  return `<article class="habit-item ${done ? "done" : ""}" data-id="${habit.id}">
    ${left}
    <div class="habit-main"><span class="habit-name">${escapeHtml(habit.name)}</span><span class="task-category">${escapeHtml(habit.category || "Привычки")}</span><span class="habit-meta">${schedule}</span></div>
    ${middle}
    <div class="habit-actions"><button class="edit-habit" data-edit="${habit.id}" aria-label="Редактировать">✎</button><button class="delete-habit" data-delete="${habit.id}" aria-label="Удалить">×</button></div>
  </article>`;
}

function renderAchievements(user) {
  const grid = document.querySelector("#achievementGrid");
  const firstTaskUnlocked = user.achievements.some((item) => item.id === "first-task");
  const firstTaskCard = `<article class="achievement-card ${firstTaskUnlocked ? "" : "locked"}">
    <div class="achievement-icon">✓</div>
    <h3>Первое задание</h3>
    <p>${firstTaskUnlocked ? "Первый шаг уже сделан." : "Отметьте задание как выполненное."}</p>
    <time>${firstTaskUnlocked ? "Получено" : "Ожидает"}</time>
  </article>`;
  const streakGoals = [
    { days: 3, tier: "bronze" },
    { days: 7, tier: "silver" },
    { days: 10, tier: "gold" },
    { days: 25, tier: "ruby" },
    { days: 50, tier: "epic" },
    { days: 100, tier: "legendary" },
    { days: 365, tier: "mythic" },
  ];
  const streakCards = streakGoals.map(({ days, tier }) => {
    const earned = user.achievements.some((item) => item.id === `streak-${days}`);
    return `<article class="achievement-card ${earned ? "" : "locked"}">
      <div class="achievement-icon lightning-achievement tier-${tier}" aria-hidden="true">
        <svg viewBox="0 0 32 40" focusable="false"><path d="M19.7 1 4 22h9.1L11.8 39 28 16.8h-9.2L19.7 1Z"/></svg>
      </div>
      <h3>${days} дней подряд</h3>
      <p>${earned ? "Молния зажглась — отличный результат!" : "Выполняйте сегодняшние задания каждый день."}</p>
      <time>${earned ? "Получено" : `Прогресс серии: ${user.streak}/${days}`}</time>
    </article>`;
  }).join("");
  const cards = user.achievements
    .filter((item) => !item.automatic)
    .map((item) => `<article class="achievement-card">
      <div class="achievement-actions"><button class="edit-habit" data-edit-achievement="${item.id}" aria-label="Редактировать">✎</button><button class="delete-habit" data-delete-achievement="${item.id}" aria-label="Удалить">×</button></div>
      <div class="achievement-icon">♢</div>
      <h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description || "")}</p>
      <time>${formatDate(item.date)}</time>
    </article>`).join("");
  grid.innerHTML = firstTaskCard + cards + streakCards;
}

function formatDate(key) {
  if (!key) return "";
  return new Date(`${key}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

function renderCalendar(user) {
  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  document.querySelector("#calendarTitle").textContent = calendarDate.toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
  document.querySelector("#chartTitle").textContent = `XP за ${calendarDate.toLocaleDateString("ru-RU", { month: "long", year: "numeric" })}`;
  const first = new Date(year, month, 1);
  const mondayOffset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const grid = document.querySelector("#calendarGrid");
  grid.innerHTML = "";
  let monthDone = 0;
  let monthTasks = 0;
  let longestStreak = 0;
  let runningStreak = 0;

  for (let index = 0; index < mondayOffset; index++) grid.insertAdjacentHTML("beforeend", `<span class="calendar-day empty"></span>`);
  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(year, month, day);
    const key = todayKey(date);
    const habits = habitsForDate(user, key);
    const done = habits.filter((habit) => isDone(habit, key)).length;
    monthTasks += habits.length;
    monthDone += done;
    const completion = habits.length ? done / habits.length : 0;
    if (completion === 1 && habits.length) runningStreak++; else if (habits.length) runningStreak = 0;
    longestStreak = Math.max(longestStreak, runningStreak);
    const hot = completion >= 1 && habits.length ? "hot-3" : completion >= .5 ? "hot-2" : completion > 0 ? "hot-1" : "";
    const streakClass = completion >= 1 && habits.length ? "streak-day" : "";
    const todayClass = key === todayKey() ? "today" : "";
    grid.insertAdjacentHTML("beforeend", `<button class="calendar-day ${hot} ${streakClass} ${todayClass}" data-calendar-day="${key}">${day}</button>`);
  }

  document.querySelector("#monthPercent").textContent = monthTasks ? `${Math.round(monthDone / monthTasks * 100)}%` : "0%";
  document.querySelector("#monthTasks").textContent = monthDone;
  document.querySelector("#monthStreak").textContent = longestStreak;

  const chart = document.querySelector("#barChart");
  chart.innerHTML = "";
  let maxXp = 1;
  for (let day = 1; day <= daysInMonth; day++) {
    const key = todayKey(new Date(year, month, day));
    maxXp = Math.max(maxXp, user.xpHistory[key] || 0);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const key = todayKey(new Date(year, month, day));
    const xp = user.xpHistory[key] || 0;
    const height = xp ? Math.max(8, Math.round(xp / maxXp * 160)) : 3;
    chart.insertAdjacentHTML("beforeend", `<span class="bar" style="height:${height}px" title="${day}: ${xp} XP"></span>`);
  }
}

function openPage(page) {
  if (page === "admin" && !isAdmin) {
    showToast("У этого аккаунта нет прав администратора.");
    return;
  }
  document.querySelectorAll(".page").forEach((item) => item.classList.remove("active"));
  document.querySelector(`#${page}Page`)?.classList.add("active");
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.page === page));
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (page === "calendar") renderCalendar(currentUser());
  if (page === "admin" && isAdmin) renderAdmin();
}

document.querySelectorAll("[data-page]").forEach((button) => button.addEventListener("click", () => openPage(button.dataset.page)));

document.querySelector("#weekStrip").addEventListener("click", (event) => {
  const button = event.target.closest(".week-day");
  if (!button) return;
  selectedKey = button.dataset.date;
  renderAll();
});

document.querySelector(".main").addEventListener("click", async (event) => {
  const user = currentUser();
  if (!user) return;
  const check = event.target.closest("[data-check]");
  const count = event.target.closest("[data-count]");
  const edit = event.target.closest("[data-edit]");
  const remove = event.target.closest("[data-delete]");

  if (check) {
    const habit = user.habits.find((item) => item.id === Number(check.dataset.check));
    const done = isDone(habit, selectedKey);
    habit.progress[selectedKey] = done ? 0 : 1;
    if (done) removeXpForUndo(user, habit.xp, selectedKey); else addXp(user, habit.xp, selectedKey);
  } else if (count) {
    const habit = user.habits.find((item) => item.id === Number(count.dataset.id));
    const before = habitProgress(habit, selectedKey);
    const next = Math.min(habit.goal, Math.max(0, before + Number(count.dataset.count)));
    habit.progress[selectedKey] = next;
    if (before < habit.goal && next >= habit.goal) addXp(user, habit.xp, selectedKey);
    if (before >= habit.goal && next < habit.goal) removeXpForUndo(user, habit.xp, selectedKey);
  } else if (edit) openHabitDialog(user.habits.find((item) => item.id === Number(edit.dataset.edit)));
  else if (remove) {
    user.habits = user.habits.filter((item) => item.id !== Number(remove.dataset.delete));
  } else return;
  if (await saveUsers() && remove) showToast("Задание удалено");
});

const habitDialog = document.querySelector("#habitDialog");

function openHabitDialog(habit = null) {
  document.querySelector("#habitDialogTitle").textContent = habit ? "Редактировать задание" : "Новое задание";
  document.querySelector("#habitId").value = habit?.id || "";
  document.querySelector("#habitName").value = habit?.name || "";
  document.querySelector("#habitCategory").value = habit?.category || "Привычки";
  document.querySelector("#habitType").value = habit?.type || "check";
  document.querySelector("#habitGoal").value = habit?.goal || 1;
  document.querySelector("#habitXp").value = habit?.xp || 20;
  document.querySelector("#goalWrap").style.display = (habit?.type || "check") === "count" ? "grid" : "none";
  document.querySelectorAll("#habitDays input").forEach((input) => {
    input.checked = habit ? habit.days.includes(Number(input.value)) : true;
  });
  habitDialog.showModal();
}

document.querySelector("#habitType").addEventListener("change", (event) => {
  document.querySelector("#goalWrap").style.display = event.target.value === "count" ? "grid" : "none";
});
["#quickAdd","#addHabitPage"].forEach((selector) => document.querySelector(selector).addEventListener("click", () => openHabitDialog()));

document.querySelector("#habitForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const user = currentUser();
  const id = document.querySelector("#habitId").value;
  const name = document.querySelector("#habitName").value.trim();
  const days = [...document.querySelectorAll("#habitDays input:checked")].map((input) => Number(input.value));
  if (!name || !days.length) {
    showToast("Введите название и выберите дни");
    return;
  }
  const habit = {
    id: id ? Number(id) : Date.now(),
    name,
    category: document.querySelector("#habitCategory").value,
    type: document.querySelector("#habitType").value,
    goal: Number(document.querySelector("#habitGoal").value) || 1,
    xp: Math.min(100, Math.max(5, Number(document.querySelector("#habitXp").value) || 20)),
    days,
    progress: id ? user.habits.find((item) => item.id === Number(id))?.progress || {} : {},
  };
  if (id) user.habits = user.habits.map((item) => item.id === Number(id) ? habit : item);
  else user.habits.push(habit);
  habitDialog.close();
  if (await saveUsers()) showToast(id ? "Задание обновлено" : "Задание добавлено");
});

document.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));

const achievementDialog = document.querySelector("#achievementDialog");
function openAchievementDialog(item = null) {
  document.querySelector("#achievementDialogTitle").textContent = item ? "Редактировать достижение" : "Новое достижение";
  document.querySelector("#achievementId").value = item?.id || "";
  document.querySelector("#achievementTitle").value = item?.title || "";
  document.querySelector("#achievementDescription").value = item?.description || "";
  document.querySelector("#achievementDate").value = item?.date || todayKey();
  achievementDialog.showModal();
}
document.querySelector("#addAchievement").addEventListener("click", () => openAchievementDialog());
document.querySelector("#achievementGrid").addEventListener("click", async (event) => {
  const user = currentUser();
  const edit = event.target.closest("[data-edit-achievement]");
  const remove = event.target.closest("[data-delete-achievement]");
  if (edit) openAchievementDialog(user.achievements.find((item) => item.id === edit.dataset.editAchievement));
  if (remove) {
    user.achievements = user.achievements.filter((item) => item.id !== remove.dataset.deleteAchievement);
    await saveUsers();
  }
});
document.querySelector("#achievementForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const user = currentUser();
  const id = document.querySelector("#achievementId").value;
  const item = {
    id: id || `custom-${Date.now()}`,
    title: document.querySelector("#achievementTitle").value.trim(),
    description: document.querySelector("#achievementDescription").value.trim(),
    date: document.querySelector("#achievementDate").value,
    automatic: false,
  };
  if (!item.title || !item.date) return;
  if (id) user.achievements = user.achievements.map((achievement) => achievement.id === id ? item : achievement);
  else user.achievements.push(item);
  achievementDialog.close();
  if (await saveUsers()) showToast(id ? "Достижение обновлено" : "Достижение добавлено");
});

document.querySelector("#calendarPrev").addEventListener("click", () => {
  calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() - 1, 1);
  renderCalendar(currentUser());
});
document.querySelector("#calendarNext").addEventListener("click", () => {
  calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 1);
  renderCalendar(currentUser());
});
document.querySelector("#calendarGrid").addEventListener("click", (event) => {
  const day = event.target.closest("[data-calendar-day]");
  if (!day) return;
  selectedKey = day.dataset.calendarDay;
  renderAll();
  openPage("today");
});

document.querySelector("#saveProfile").addEventListener("click", async () => {
  const user = currentUser();
  user.name = document.querySelector("#nameInput").value.trim() || user.name;
  user.username = user.username || user.name;
  if (await saveUsers()) showToast("Профиль сохранён");
});

document.querySelector("#exportData").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(currentUser(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `arti-${todayKey()}.json`;
  link.click();
  URL.revokeObjectURL(url);
});
document.querySelector("#calendarExport").addEventListener("click", () => document.querySelector("#exportData").click());

document.querySelector("#importData").addEventListener("click", () => document.querySelector("#importFile").click());
document.querySelector("#importFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    if (!Array.isArray(imported.habits) || !Array.isArray(imported.achievements)) throw new Error();
    const index = users.findIndex((item) => item.id === currentUserId);
    users[index] = { ...currentUser(), ...imported, id: currentUserId };
    delete users[index].pin;
    if (await saveUsers()) showToast("Данные импортированы");
  } catch (error) {
    showToast(`Не удалось импортировать: ${error.message}`);
  } finally {
    event.target.value = "";
  }
});
document.querySelector("#resetData").addEventListener("click", async () => {
  if (!confirm("Удалить данные текущего профиля?")) return;
  const user = currentUser();
  const reset = defaultUser(user.name);
  reset.username = user.username;
  reset.id = user.id;
  Object.assign(user, reset);
  user.id = currentUserId;
  if (await saveUsers()) showToast("Данные сброшены");
});

document.querySelector("#profileAdmin").addEventListener("click", () => {
  if (isAdmin) openPage("admin");
});

document.querySelector("#logoutButton").addEventListener("click", async () => {
  try {
    if (session?.access_token) {
      const response = await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${session.access_token}`,
        },
      });
      if (!response.ok) console.warn("Supabase завершит сеанс по истечении срока токена.");
    }
  } catch (error) {
    console.warn("Не удалось завершить сеанс на сервере", error);
  } finally {
    clearSession();
  }
  document.querySelector("#authName").value = "";
  document.querySelector("#authPin").value = "";
  document.querySelector("#authError").textContent = "";
  document.querySelectorAll(".page").forEach((page) => page.classList.remove("active"));
  document.querySelector("#todayPage").classList.add("active");
  document.querySelector("#authScreen").classList.remove("hidden");
});

function renderAdmin() {
  if (!isAdmin) return;
  const list = document.querySelector("#adminUsers");
  list.innerHTML = users.map((user) => {
    const habitsDone = user.habits.reduce((sum, task) => sum + Object.values(task.progress || {}).filter((value) => task.type === "check" ? value >= 1 : value >= task.goal).length, 0);
    return `<div class="admin-user"><span><b>${escapeHtml(user.name)}</b><br><small>Уровень ${user.level} · XP ${user.totalXp || 0}</small></span><small>${habitsDone} выполнений · серия ${user.streak || 0}</small><div class="profile-button-row"><button class="secondary-button" data-inspect-user="${user.id}">Открыть</button><button class="danger-button" data-remove-user="${user.id}">Удалить</button></div></div>`;
  }).join("") || `<p class="muted">Пользователей пока нет.</p>`;
}

document.querySelector("#adminUsers").addEventListener("click", async (event) => {
  if (!isAdmin) return;
  const inspect = event.target.closest("[data-inspect-user]");
  if (inspect) {
    const user = users.find((item) => item.id === inspect.dataset.inspectUser);
    if (!user) return;
    document.querySelector("#adminUserTitle").textContent = user.name;
    const doneCount = user.habits.reduce((sum, task) => sum + Object.values(task.progress || {}).filter((progress) => task.type === "check" ? progress >= 1 : progress >= task.goal).length, 0);
    const tasks = user.habits.map((task) => {
      const completed = Object.values(task.progress || {}).filter((progress) => task.type === "check" ? progress >= 1 : progress >= task.goal).length;
      return `<div class="user-task-row"><span>${escapeHtml(task.name)}</span><span>${completed} раз · ${escapeHtml(task.category || "Привычки")}</span></div>`;
    }).join("");
    document.querySelector("#adminUserDetails").innerHTML = `<div class="stats-grid">
      <div><strong>${user.level}</strong><span>уровень</span></div>
      <div><strong>${user.totalXp || 0}</strong><span>всего XP</span></div>
      <div><strong>${user.streak || 0}</strong><span>серия молний</span></div>
    </div><p class="muted">${doneCount} выполнений · ${user.achievements.length} достижений</p><h3>Задания</h3>${tasks || `<p class="muted">Нет заданий.</p>`}`;
    document.querySelector("#adminUserDialog").showModal();
    return;
  }
  const button = event.target.closest("[data-remove-user]");
  if (!button) return;
  if (!confirm("Удалить пользователя и его данные?")) return;
  try {
    await supabaseRequest("rpc/admin_delete_user", {
      method: "POST",
      body: { target_user: button.dataset.removeUser },
    });
    users = users.filter((user) => user.id !== button.dataset.removeUser);
    renderAdmin();
    showToast("Аккаунт удалён");
  } catch (error) {
    showToast(`Не удалось удалить аккаунт: ${error.message}`);
  }
});

async function initialize() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    document.querySelector("#authError").textContent = "Не настроено подключение Supabase.";
    return;
  }
  if (!session?.access_token) {
    document.querySelector("#authScreen").classList.remove("hidden");
    return;
  }

  try {
    await loadAccount();
  } catch (error) {
    console.error("Не удалось восстановить сеанс Supabase", error);
    clearSession();
    document.querySelector("#authScreen").classList.remove("hidden");
    document.querySelector("#authError").textContent = `Не удалось загрузить аккаунт: ${error.message}`;
  }
}

initialize();

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("./sw.js").catch((error) => console.warn("Не удалось зарегистрировать приложение", error));
}
