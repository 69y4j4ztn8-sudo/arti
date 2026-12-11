const STORAGE_KEY = "arti-state-v1";
const DAY_NAMES = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const QUOTES = [
  "«Маленькие шаги каждый день создают большие перемены.»",
  "«Дисциплина превращает намерение в результат.»",
  "«Не ждите мотивации — создавайте систему.»",
];

const defaults = {
  profileName: "Мой профиль",
  xp: 0,
  level: 1,
  streak: 0,
  selectedDate: todayKey(),
  habits: [
    { id: 1, name: "Утренняя зарядка", type: "check", goal: 1, xp: 20, days: [1,2,3,4,5,6,0], progress: {}, created: todayKey() },
    { id: 2, name: "Прочитать книгу", type: "count", goal: 10, xp: 25, days: [1,2,3,4,5], progress: {}, created: todayKey() },
    { id: 3, name: "Убрать рабочее место", type: "check", goal: 1, xp: 15, days: [1,3,5], progress: {}, created: todayKey() },
  ],
  achievements: [
    { id: 1, title: "Первая цель", description: "Начало нового пути к лучшей версии себя.", date: todayKey() },
  ],
};

let state = loadState();

function todayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.habits)) return { ...defaults, ...saved };
  } catch (error) {
    console.warn("Не удалось загрузить данные", error);
  }
  return structuredClone(defaults);
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  render();
}

function escapeHtml(value) {
  const span = document.createElement("span");
  span.textContent = value;
  return span.innerHTML;
}

function selectedDateObject() {
  const [year, month, day] = state.selectedDate.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function habitsForDate(dateKey) {
  const date = new Date(`${dateKey}T12:00:00`);
  return state.habits.filter((habit) => habit.days.includes(date.getDay()));
}

function isDone(habit, dateKey = state.selectedDate) {
  const progress = habit.progress?.[dateKey] ?? 0;
  return habit.type === "check" ? progress === 1 : progress >= habit.goal;
}

function calculateStreak() {
  let streak = 0;
  const cursor = new Date();

  while (streak < 365) {
    const key = todayKey(cursor);
    const habits = habitsForDate(key);
    if (habits.length === 0) {
      cursor.setDate(cursor.getDate() - 1);
      continue;
    }
    if (!habits.every((habit) => isDone(habit, key))) break;
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  state.streak = streak;
  return streak;
}

function renderWeek() {
  const selected = selectedDateObject();
  const mondayOffset = (selected.getDay() + 6) % 7;
  const monday = new Date(selected);
  monday.setDate(selected.getDate() - mondayOffset);
  const week = document.querySelector("#weekStrip");
  week.innerHTML = "";

  for (let index = 0; index < 7; index++) {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    const key = todayKey(date);
    const habits = habitsForDate(key);
    const completed = habits.filter((habit) => isDone(habit, key)).length;
    const button = document.createElement("button");
    button.className = `week-day${key === state.selectedDate ? " active" : ""}${habits.length && completed === habits.length ? " done" : ""}`;
    button.dataset.date = key;
    button.innerHTML = `<span>${DAY_NAMES[date.getDay()]}</span><b>${date.getDate()}</b>`;
    week.appendChild(button);
  }
}

function renderHabits() {
  const habits = habitsForDate(state.selectedDate);
  const todayList = document.querySelector("#todayHabitList");
  todayList.innerHTML = habits.map(habitCard).join("") || `<div class="habit-item"><span></span><div class="habit-main"><span class="habit-name">Свободный день</span><span class="habit-meta">Нет привычек в расписании</span></div></div>`;

  document.querySelector("#todayCount").textContent =
    `${habits.filter((habit) => isDone(habit)).length} / ${habits.length} выполнено`;

  document.querySelector("#allHabitList").innerHTML =
    state.habits.map(habitCard).join("") || `<div class="habit-item"><div class="habit-main"><span class="habit-name">Привычек пока нет</span></div></div>`;
}

function habitCard(habit) {
  const progress = habit.progress?.[state.selectedDate] ?? 0;
  const done = isDone(habit);
  let control = "";
  if (habit.type === "count") {
    control = `<div class="count-control"><button data-count="-1" data-id="${habit.id}" aria-label="Уменьшить">−</button><strong>${progress}/${habit.goal}</strong><button data-count="1" data-id="${habit.id}" aria-label="Увеличить">+</button></div>`;
  }
  const schedule = habit.days.length === 7 ? "Каждый день" : habit.days.map((day) => DAY_NAMES[day]).join(", ");
  return `
    <article class="habit-item ${done ? "done" : ""}" data-id="${habit.id}">
      ${habit.type === "check" ? `<button class="habit-check" data-check="${habit.id}" aria-label="${done ? "Отменить" : "Выполнить"}">✓</button>` : "<span></span>"}
      <div class="habit-main">
        <span class="habit-name">${escapeHtml(habit.name)}</span>
        <span class="habit-meta">${schedule}</span>
      </div>
      ${habit.type === "count" ? control : `<span class="habit-xp">+${habit.xp} XP</span>`}
      <div class="habit-actions">
        <button class="edit-habit" data-edit="${habit.id}" aria-label="Редактировать">✎</button>
        <button class="delete-habit" data-delete="${habit.id}" aria-label="Удалить">×</button>
      </div>
    </article>`;
}

function renderAchievements() {
  const grid = document.querySelector("#achievementGrid");
  grid.innerHTML = state.achievements.map((achievement) => `
    <article class="achievement-card">
      <div class="achievement-actions">
        <button class="edit-habit" data-edit-achievement="${achievement.id}" aria-label="Редактировать">✎</button>
        <button class="delete-habit" data-delete-achievement="${achievement.id}" aria-label="Удалить">×</button>
      </div>
      <div class="achievement-icon">♢</div>
      <h3>${escapeHtml(achievement.title)}</h3>
      <p>${escapeHtml(achievement.description || "Достижение на вашем пути.")}</p>
      <time>${formatDate(achievement.date)}</time>
    </article>
  `).join("") || `<div class="achievement-card"><div class="achievement-icon">＋</div><h3>Добавьте первое достижение</h3><p>Зафиксируйте важный шаг в своём росте.</p></div>`;
}

function formatDate(key) {
  if (!key) return "";
  const date = new Date(`${key}T12:00:00`);
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

function renderProfile() {
  const xpNeeded = state.level * 100;
  const percent = Math.min(100, Math.floor((state.xp / xpNeeded) * 100));
  document.querySelector("#levelNumber").textContent = state.level;
  document.querySelector("#sidebarLevel").textContent = `Уровень ${state.level}`;
  document.querySelector("#profileName").textContent = state.profileName;
  document.querySelector("#avatarInitial").textContent = state.profileName.trim().charAt(0).toUpperCase() || "Я";
  document.querySelector("#xpText").textContent = `${state.xp} / ${xpNeeded} XP`;
  document.querySelector("#xpPercent").textContent = `${percent}%`;
  document.querySelector("#xpFill").style.width = `${percent}%`;
  document.querySelector("#levelMedal").textContent = ["I","II","III","IV","V"][Math.min(state.level - 1, 4)] || "★";
  document.querySelector("#streakCount").textContent = state.streak;
  document.querySelector("#nameInput").value = state.profileName;
  document.querySelector("#adminHabits").textContent = state.habits.length;
  document.querySelector("#adminXp").textContent = state.xp;
  document.querySelector("#adminAchievements").textContent = state.achievements.length;
}

function render() {
  calculateStreak();
  renderWeek();
  renderHabits();
  renderAchievements();
  renderProfile();
  const date = selectedDateObject();
  document.querySelector("#dateLabel").textContent = date.toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
  document.querySelector("#dailyQuote").textContent = QUOTES[date.getDate() % QUOTES.length];
  const hour = new Date().getHours();
  document.querySelector("#greeting").textContent = hour < 12 ? "Доброе утро" : hour < 18 ? "Добрый день" : "Добрый вечер";
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 1800);
}

function addXp(amount) {
  state.xp += amount;
  while (state.xp >= state.level * 100) {
    state.xp -= state.level * 100;
    state.level++;
  }
}

document.querySelector("#weekStrip").addEventListener("click", (event) => {
  const button = event.target.closest(".week-day");
  if (!button) return;
  state.selectedDate = button.dataset.date;
  saveState();
});

document.querySelector(".main").addEventListener("click", (event) => {
  const check = event.target.closest("[data-check]");
  const count = event.target.closest("[data-count]");
  const edit = event.target.closest("[data-edit]");
  const remove = event.target.closest("[data-delete]");

  if (check) {
    const habit = state.habits.find((item) => item.id === Number(check.dataset.check));
    if (!habit) return;
    const wasDone = isDone(habit);
    habit.progress[state.selectedDate] = wasDone ? 0 : 1;
    if (!wasDone) addXp(habit.xp);
    else state.xp = Math.max(0, state.xp - habit.xp);
    saveState();
  } else if (count) {
    const habit = state.habits.find((item) => item.id === Number(count.dataset.id));
    if (!habit) return;
    const before = habit.progress[state.selectedDate] ?? 0;
    const next = Math.min(habit.goal, Math.max(0, before + Number(count.dataset.count)));
    habit.progress[state.selectedDate] = next;
    if (before < habit.goal && next >= habit.goal) addXp(habit.xp);
    if (before >= habit.goal && next < habit.goal) state.xp = Math.max(0, state.xp - habit.xp);
    saveState();
  } else if (edit) {
    openHabitDialog(state.habits.find((item) => item.id === Number(edit.dataset.edit)));
  } else if (remove) {
    const id = Number(remove.dataset.delete);
    state.habits = state.habits.filter((item) => item.id !== id);
    saveState();
    showToast("Привычка удалена");
  }
});

document.querySelectorAll("[data-page]").forEach((button) => {
  button.addEventListener("click", () => openPage(button.dataset.page));
});

function openPage(page) {
  document.querySelectorAll(".page").forEach((item) => item.classList.remove("active"));
  document.querySelector(`#${page}Page`)?.classList.add("active");
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.page === page));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

const habitDialog = document.querySelector("#habitDialog");
const achievementDialog = document.querySelector("#achievementDialog");

function openHabitDialog(habit = null) {
  document.querySelector("#habitDialogTitle").textContent = habit ? "Редактировать привычку" : "Новая привычка";
  document.querySelector("#habitId").value = habit?.id ?? "";
  document.querySelector("#habitName").value = habit?.name ?? "";
  document.querySelector("#habitType").value = habit?.type ?? "check";
  document.querySelector("#habitGoal").value = habit?.goal ?? 1;
  document.querySelector("#habitXp").value = habit?.xp ?? 20;
  document.querySelectorAll("#habitDays input").forEach((input) => {
    input.checked = habit ? habit.days.includes(Number(input.value)) : true;
  });
  document.querySelector("#goalWrap").style.display = (habit?.type ?? "check") === "count" ? "grid" : "none";
  habitDialog.showModal();
  document.querySelector("#habitName").focus();
}

document.querySelector("#habitType").addEventListener("change", (event) => {
  document.querySelector("#goalWrap").style.display = event.target.value === "count" ? "grid" : "none";
});

["#quickAdd", "#addHabitPage"].forEach((selector) => {
  document.querySelector(selector).addEventListener("click", () => openHabitDialog());
});

document.querySelector("#habitForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const id = document.querySelector("#habitId").value;
  const habit = {
    id: id ? Number(id) : Date.now(),
    name: document.querySelector("#habitName").value.trim(),
    type: document.querySelector("#habitType").value,
    goal: Number(document.querySelector("#habitGoal").value) || 1,
    xp: Math.min(100, Math.max(5, Number(document.querySelector("#habitXp").value) || 20)),
    days: [...document.querySelectorAll("#habitDays input:checked")].map((input) => Number(input.value)),
    progress: id ? state.habits.find((item) => item.id === Number(id))?.progress ?? {} : {},
  };
  if (!habit.name) return;
  if (!habit.days.length) {
    showToast("Выберите хотя бы один день");
    return;
  }
  if (id) {
    state.habits = state.habits.map((item) => item.id === Number(id) ? habit : item);
  } else {
    state.habits.push(habit);
  }
  habitDialog.close();
  saveState();
  showToast(id ? "Привычка обновлена" : "Привычка добавлена");
});

document.querySelectorAll("[data-close]").forEach((button) => {
  button.addEventListener("click", () => button.closest("dialog").close());
});

document.querySelector("#addAchievement").addEventListener("click", () => openAchievementDialog());

function openAchievementDialog(achievement = null) {
  document.querySelector("#achievementDialogTitle").textContent = achievement ? "Редактировать достижение" : "Новое достижение";
  document.querySelector("#achievementId").value = achievement?.id ?? "";
  document.querySelector("#achievementTitle").value = achievement?.title ?? "";
  document.querySelector("#achievementDescription").value = achievement?.description ?? "";
  document.querySelector("#achievementDate").value = achievement?.date ?? todayKey();
  achievementDialog.showModal();
  document.querySelector("#achievementTitle").focus();
}

document.querySelector("#achievementGrid").addEventListener("click", (event) => {
  const edit = event.target.closest("[data-edit-achievement]");
  const remove = event.target.closest("[data-delete-achievement]");
  if (edit) openAchievementDialog(state.achievements.find((item) => item.id === Number(edit.dataset.editAchievement)));
  if (remove) {
    state.achievements = state.achievements.filter((item) => item.id !== Number(remove.dataset.deleteAchievement));
    saveState();
    showToast("Достижение удалено");
  }
});

document.querySelector("#achievementForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const id = document.querySelector("#achievementId").value;
  const achievement = {
    id: id ? Number(id) : Date.now(),
    title: document.querySelector("#achievementTitle").value.trim(),
    description: document.querySelector("#achievementDescription").value.trim(),
    date: document.querySelector("#achievementDate").value,
  };
  if (!achievement.title || !achievement.date) return;
  if (id) state.achievements = state.achievements.map((item) => item.id === Number(id) ? achievement : item);
  else state.achievements.push(achievement);
  achievementDialog.close();
  saveState();
  showToast(id ? "Достижение обновлено" : "Достижение добавлено");
});

document.querySelector("#saveProfile").addEventListener("click", () => {
  state.profileName = document.querySelector("#nameInput").value.trim() || "Мой профиль";
  saveState();
  showToast("Профиль сохранён");
});

document.querySelector("#exportData").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `arti-backup-${todayKey()}.json`;
  link.click();
  URL.revokeObjectURL(url);
});

document.querySelector("#importData").addEventListener("click", () => document.querySelector("#importFile").click());
document.querySelector("#importFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    if (!Array.isArray(imported.habits) || !Array.isArray(imported.achievements)) throw new Error("Неверный формат");
    state = { ...defaults, ...imported };
    saveState();
    showToast("Данные импортированы");
  } catch {
    showToast("Не удалось прочитать файл");
  }
  event.target.value = "";
});

document.querySelector("#resetData").addEventListener("click", () => {
  if (!confirm("Удалить все привычки, достижения и прогресс?")) return;
  state = structuredClone(defaults);
  state.profileName = "Мой профиль";
  saveState();
  showToast("Данные сброшены");
});

render();
