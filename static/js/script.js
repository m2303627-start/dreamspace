const form = document.querySelector("#card-form");
const imageInput = document.querySelector("#image-input");
const preview = document.querySelector("#image-preview");
const placeholder = document.querySelector("#upload-placeholder");
const uploadBox = document.querySelector("#upload-box");
const grid = document.querySelector("#cards-grid");
const message = document.querySelector("#form-message");
const count = document.querySelector("#card-count");

let cards = [];
let currentFilter = "Все";
let maxZ = 1;
let dragState = null;

/* ── Image preview ── */
document.querySelector("#change-image").addEventListener("click", () => imageInput.click());

imageInput.addEventListener("change", () => {
  const file = imageInput.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    imageInput.value = "";
    showMessage("Изображение должно быть не больше 5 МБ.", true);
    return;
  }
  preview.src = URL.createObjectURL(file);
  preview.style.display = "block";
  placeholder.style.display = "none";
  showMessage("");
});

function showMessage(text, error = false) {
  message.textContent = text;
  message.style.color = error ? "#a34d63" : "#668b75";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]
  );
}

function plural(n) {
  const x = n % 10, y = n % 100;
  if (x === 1 && y !== 11) return "карточка";
  if (x >= 2 && x <= 4 && (y < 12 || y > 14)) return "карточки";
  return "карточек";
}

/* ── API ── */
async function loadCards() {
  try {
    const response = await fetch("/api/cards");
    if (!response.ok) throw new Error();
    cards = await response.json();
    maxZ = cards.reduce((m, c) => Math.max(m, c.z_index || 1), 1);
    renderCards();
  } catch {
    showMessage("Не удалось загрузить карточки. Обнови страницу.", true);
  }
}

async function savePosition(id, posX, posY, zIndex) {
  try {
    await fetch(`/api/cards/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pos_x: posX, pos_y: posY, z_index: zIndex })
    });
  } catch {
    /* silently ignore — position will reset on reload */
  }
}

/* ── Render ── */
function renderCards() {
  const done = cards.filter(c => c.completed).length;
  count.textContent = `${cards.length} ${plural(cards.length)} · ${done} воплощено`;

  const visible = cards.filter(card =>
    currentFilter === "Все" ||
    (currentFilter === "Воплощено" ? card.completed : !card.completed)
  );

  if (!visible.length) {
    grid.innerHTML = `
      <div class="empty-state">
        <span>✧</span>
        <h3>${cards.length ? "В этой подборке пока пусто" : "Твоя доска пока чистая"}</h3>
        <p>${cards.length
          ? "Попробуй выбрать другую категорию."
          : "Добавь первое изображение, которое напоминает о твоей мечте."}</p>
      </div>`;
    return;
  }

  grid.innerHTML = visible.map((card, index) => {
    const x = card.pos_x != null ? card.pos_x : 30 + (index % 5) * 40;
    const y = card.pos_y != null ? card.pos_y : 30 + Math.floor(index / 5) * 50;
    const z = card.z_index || index + 1;
    const tilt = index % 2 === 0 ? "-0.8deg" : "0.9deg";

    return `
    <article class="vision-card ${card.completed ? "completed" : ""}"
             data-id="${card.id}"
             style="left:${x}px; top:${y}px; z-index:${z}; --tilt:${tilt}">
      <div class="card-inner">
        <div class="card-face card-front">
          <img src="${escapeHtml(card.image_url)}" alt="${escapeHtml(card.title)}" draggable="false">
          <div class="card-category">${escapeHtml(card.category)}</div>
          <h3>${escapeHtml(card.title)}</h3>
          ${card.caption ? `<p class="caption-preview">${escapeHtml(card.caption)}</p>` : ""}
          <div class="card-actions">
            <button data-action="toggle" data-id="${card.id}">
              ${card.completed ? "↶ Вернуть" : "✓ Сбылось"}
            </button>
            <button class="flip-btn" data-action="flip" data-id="${card.id}">↻ Оборот</button>
            <button class="delete" data-action="delete" data-id="${card.id}">×</button>
          </div>
        </div>
        <div class="card-face card-back">
          <div>
            <div class="back-header">заметка на обороте</div>
            <div class="back-title">${escapeHtml(card.title)}</div>
            <div class="back-caption">${card.caption ? escapeHtml(card.caption) : "Без дополнительной заметки — просто мечта ✿"}</div>
          </div>
          <div>
            <div class="back-category">${escapeHtml(card.category)}</div>
            <div class="flip-hint">кликни, чтобы перевернуть обратно</div>
            <div class="card-actions">
              <button data-action="toggle" data-id="${card.id}">
                ${card.completed ? "↶ Вернуть" : "✓ Сбылось"}
              </button>
              <button class="flip-btn" data-action="flip" data-id="${card.id}">↻ Лицо</button>
              <button class="delete" data-action="delete" data-id="${card.id}">×</button>
            </div>
          </div>
        </div>
      </div>
    </article>`;
  }).join("");
}

/* ── Form submit ── */
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!imageInput.files[0]) return showMessage("Сначала выбери изображение.", true);

  const data = new FormData(form);
  try {
    const response = await fetch("/api/cards", { method: "POST", body: data });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Не удалось сохранить карточку.");

    form.reset();
    preview.removeAttribute("src");
    preview.style.display = "none";
    placeholder.style.display = "flex";
    showMessage("Карточка добавлена на твою доску ✿");
    currentFilter = "Все";
    document.querySelectorAll(".filter").forEach(b =>
      b.classList.toggle("active", b.dataset.filter === "Все")
    );
    await loadCards();
  } catch (error) {
    showMessage(error.message, true);
  }
});

/* ── Card actions (click) ── */
grid.addEventListener("click", async event => {
  const button = event.target.closest("button[data-action]");
  if (button) {
    event.stopPropagation();
    const id = button.dataset.id;
    const action = button.dataset.action;

    if (action === "flip") {
      const card = button.closest(".vision-card");
      if (card) card.classList.toggle("flipped");
      return;
    }

    if (action === "toggle") {
      try {
        const response = await fetch(`/api/cards/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ completed: true })
        });
        if (!response.ok) throw new Error();
        await loadCards();
      } catch {
        showMessage("Не удалось изменить карточку.", true);
      }
      return;
    }

    if (action === "delete") {
      try {
        const response = await fetch(`/api/cards/${id}`, { method: "DELETE" });
        if (!response.ok) throw new Error();
        await loadCards();
      } catch {
        showMessage("Не удалось удалить карточку.", true);
      }
      return;
    }
  }

  /* Клик по карточке (не по кнопке) — переворот */
  const cardEl = event.target.closest(".vision-card");
  if (cardEl && !dragState) {
    /* Не переворачиваем, если только что закончили drag */
    if (cardEl.dataset.justDragged === "1") {
      cardEl.dataset.justDragged = "0";
      return;
    }
    cardEl.classList.toggle("flipped");
  }
});

/* ── Drag & drop ── */
grid.addEventListener("pointerdown", event => {
  if (event.target.closest("button")) return;

  const card = event.target.closest(".vision-card");
  if (!card) return;

  const rect = card.getBoundingClientRect();
  const canvasRect = grid.getBoundingClientRect();

  maxZ += 1;
  card.style.zIndex = maxZ;
  card.classList.add("dragging");

  dragState = {
    card,
    id: card.dataset.id,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top,
    startX: event.clientX,
    startY: event.clientY,
    moved: false
  };

  card.setPointerCapture(event.pointerId);
  event.preventDefault();
});

grid.addEventListener("pointermove", event => {
  if (!dragState) return;

  const { card, offsetX, offsetY, startX, startY } = dragState;
  const dx = event.clientX - startX;
  const dy = event.clientY - startY;

  if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
    dragState.moved = true;
  }

  const canvasRect = grid.getBoundingClientRect();
  let x = event.clientX - canvasRect.left - offsetX + grid.scrollLeft;
  let y = event.clientY - canvasRect.top - offsetY + grid.scrollTop;

  /* Ограничиваем в пределах canvas */
  x = Math.max(0, Math.min(x, grid.scrollWidth - card.offsetWidth));
  y = Math.max(0, Math.min(y, grid.scrollHeight - card.offsetHeight));

  card.style.left = `${x}px`;
  card.style.top = `${y}px`;
});

function endDrag(event) {
  if (!dragState) return;

  const { card, id, moved } = dragState;
  card.classList.remove("dragging");
  card.releasePointerCapture?.(event.pointerId);

  if (moved) {
    card.dataset.justDragged = "1";
    const x = parseFloat(card.style.left) || 0;
    const y = parseFloat(card.style.top) || 0;
    const z = parseInt(card.style.zIndex, 10) || maxZ;

    /* Обновляем локальные данные */
    const cardData = cards.find(c => String(c.id) === String(id));
    if (cardData) {
      cardData.pos_x = x;
      cardData.pos_y = y;
      cardData.z_index = z;
    }
    savePosition(id, x, y, z);
  }

  dragState = null;
}

grid.addEventListener("pointerup", endDrag);
grid.addEventListener("pointercancel", endDrag);

/* ── Filters ── */
document.querySelectorAll(".filter").forEach(button =>
  button.addEventListener("click", () => {
    currentFilter = button.dataset.filter;
    document.querySelectorAll(".filter").forEach(b =>
      b.classList.toggle("active", b === button)
    );
    renderCards();
  })
);

/* ── Init ── */
loadCards();
