/* =========================================================
   TaskFlow: Kanban Board (Vanilla JavaScript)
   Concepts used: DOM, events, drag & drop, localStorage,
   closures (debounce), array methods, undo/redo stack,
   JSON import/export, form validation, accessibility.
   ========================================================= */
(() => {
  "use strict";

  /* ---------- Constants ---------- */
  const STORAGE_KEY = "taskflow-state-v1";
  const THEME_KEY = "taskflow-theme";
  const HISTORY_LIMIT = 50;

  /* ---------- Helpers ---------- */
  const $ = (selector) => document.querySelector(selector);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // Debounce: runs fn only after the user stops typing for `delay` ms (closure example)
  function debounce(fn, delay = 250) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  }

  // Creates an element safely (textContent prevents XSS)
  function el(tag, { className, text, attrs = {}, dataset = {} } = {}) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    Object.entries(dataset).forEach(([k, v]) => (node.dataset[k] = v));
    return node;
  }

  /* ---------- State ---------- */
  const defaultState = () => ({
    columns: [
      {
        id: uid(), title: "To Do",
        cards: [
          { id: uid(), title: "Welcome to TaskFlow 👋", desc: "Drag me to another column!", priority: "medium", due: "" },
          { id: uid(), title: "Try keyboard shortcuts", desc: "N = new card, / = search, Ctrl+Z = undo", priority: "low", due: "" },
        ],
      },
      { id: uid(), title: "In Progress", cards: [] },
      { id: uid(), title: "Done", cards: [] },
    ],
  });

  function isValidState(data) {
    return (
      data && Array.isArray(data.columns) &&
      data.columns.every((c) => c && typeof c.title === "string" && Array.isArray(c.cards))
    );
  }

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (isValidState(saved)) return saved;
    } catch (_) { /* ignore corrupt data */ }
    return defaultState();
  }

  let state = loadState();
  const undoStack = [];
  const redoStack = [];
  const filters = { text: "", priority: "all" };
  let draggedId = null;
  let editTarget = null; // { colId, cardId? }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch (_) { toast("Could not save (storage full?)"); }
  }

  // Every change goes through commit(): snapshot -> mutate -> save -> render
  function commit(mutator) {
    undoStack.push(JSON.stringify(state));
    if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
    redoStack.length = 0;
    mutator();
    saveState();
    render();
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(JSON.stringify(state));
    state = JSON.parse(undoStack.pop());
    saveState(); render(); toast("Undone");
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(JSON.stringify(state));
    state = JSON.parse(redoStack.pop());
    saveState(); render(); toast("Redone");
  }

  const findColumn = (id) => state.columns.find((c) => c.id === id);

  function findCard(cardId) {
    for (const col of state.columns) {
      const card = col.cards.find((c) => c.id === cardId);
      if (card) return { col, card };
    }
    return null;
  }

  /* ---------- Rendering ---------- */
  const board = $("#board");

  function matchesFilters(card) {
    const q = filters.text.toLowerCase();
    const textOk = !q || card.title.toLowerCase().includes(q) || (card.desc || "").toLowerCase().includes(q);
    const prioOk = filters.priority === "all" || card.priority === filters.priority;
    return textOk && prioOk;
  }

  function formatDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }

  function isOverdue(card, isDoneColumn) {
    if (!card.due || isDoneColumn) return false;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const [y, m, d] = card.due.split("-").map(Number);
    return new Date(y, m - 1, d) < today;
  }

  function buildCard(card, isDoneColumn, colId) {
    const node = el("article", {
      className: `card priority-${card.priority}`,
      attrs: { draggable: "true", tabindex: "0", "aria-label": `Card: ${card.title}` },
      dataset: { id: card.id },
    });

    node.append(el("h3", { text: card.title }));
    if (card.desc) node.append(el("p", { text: card.desc }));

    const footer = el("div", { className: "card-footer" });
    const meta = el("div", { className: "meta" });
    meta.append(el("span", { className: `badge ${card.priority}`, text: card.priority }));
    if (card.due) {
      const overdue = isOverdue(card, isDoneColumn);
      meta.append(el("span", {
        className: `badge ${overdue ? "overdue" : ""}`,
        text: `${overdue ? "Overdue " : "📅 "}${formatDate(card.due)}`,
      }));
    }

    const tools = el("div");
    tools.append(
      el("button", { className: "icon-btn", text: "✏️", attrs: { "aria-label": "Edit card", "data-action": "edit-card" }, dataset: { col: colId, id: card.id } }),
      el("button", { className: "icon-btn", text: "🗑️", attrs: { "aria-label": "Delete card", "data-action": "delete-card" }, dataset: { col: colId, id: card.id } })
    );

    footer.append(meta, tools);
    node.append(footer);
    return node;
  }

  function buildColumn(col, index) {
    const isDone = index === state.columns.length - 1;
    const section = el("section", { className: "column", dataset: { col: col.id }, attrs: { "aria-label": col.title } });

    const header = el("div", { className: "column-header" });
    const title = el("h2", { className: "column-title", text: col.title, attrs: { title: "Double-click to rename" }, dataset: { action: "rename-column", col: col.id } });
    header.append(
      title,
      el("span", { className: "count", text: String(col.cards.length) }),
      el("button", { className: "icon-btn", text: "✕", attrs: { "aria-label": `Delete column ${col.title}`, "data-action": "delete-column" }, dataset: { col: col.id } })
    );

    const list = el("div", { className: "cards", dataset: { col: col.id } });
    const visible = col.cards.filter(matchesFilters);
    if (visible.length === 0) {
      list.append(el("div", { className: "empty", text: col.cards.length ? "No matching cards" : "No cards yet" }));
    }
    visible.forEach((card) => list.append(buildCard(card, isDone, col.id)));

    const addBtn = el("button", { className: "add-card", text: "+ Add card", attrs: { "data-action": "add-card" }, dataset: { col: col.id } });

    section.append(header, list, addBtn);
    return section;
  }

  function renderProgress() {
    const total = state.columns.reduce((sum, c) => sum + c.cards.length, 0);
    const doneCol = state.columns[state.columns.length - 1];
    const done = doneCol && state.columns.length > 1 ? doneCol.cards.length : 0;
    const percent = total ? Math.round((done / total) * 100) : 0;
    $("#progressLabel").textContent = `${done} of ${total} tasks done`;
    $("#progressPercent").textContent = `${percent}%`;
    $("#progressFill").style.width = `${percent}%`;
  }

  function render() {
    board.replaceChildren();
    state.columns.forEach((col, i) => board.append(buildColumn(col, i)));
    board.append(el("button", { className: "add-column", text: "+ Add column", attrs: { "data-action": "add-column" } }));
    renderProgress();
    $("#undoBtn").disabled = undoStack.length === 0;
    $("#redoBtn").disabled = redoStack.length === 0;
  }

  /* ---------- Toast ---------- */
  let toastTimer;
  function toast(message) {
    const t = $("#toast");
    t.textContent = message;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 1800);
  }

  /* ---------- Card dialog (add / edit) ---------- */
  const dialog = $("#cardDialog");
  const form = $("#cardForm");

  function openCardDialog(colId, cardId = null) {
    editTarget = { colId, cardId };
    const existing = cardId ? findCard(cardId)?.card : null;
    $("#dialogTitle").textContent = existing ? "Edit card" : "New card";
    $("#cardTitle").value = existing?.title ?? "";
    $("#cardDesc").value = existing?.desc ?? "";
    $("#cardPriority").value = existing?.priority ?? "medium";
    $("#cardDue").value = existing?.due ?? "";
    $("#titleError").textContent = "";
    dialog.showModal();
    $("#cardTitle").focus();
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = $("#cardTitle").value.trim();
    if (!title) {
      $("#titleError").textContent = "Title is required";
      $("#cardTitle").focus();
      return;
    }
    const data = {
      title,
      desc: $("#cardDesc").value.trim(),
      priority: $("#cardPriority").value,
      due: $("#cardDue").value,
    };

    commit(() => {
      if (editTarget.cardId) {
        Object.assign(findCard(editTarget.cardId).card, data);
      } else {
        findColumn(editTarget.colId).cards.push({ id: uid(), ...data });
      }
    });
    dialog.close();
    toast(editTarget.cardId ? "Card updated" : "Card added");
  });

  $("#cancelBtn").addEventListener("click", () => dialog.close());
  // Close when clicking the dark backdrop
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });

  /* ---------- Event delegation: one listener for the whole board ---------- */
  board.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const { action, col: colId, id: cardId } = btn.dataset;

    switch (action) {
      case "add-card":
        openCardDialog(colId);
        break;
      case "edit-card":
        openCardDialog(colId, cardId);
        break;
      case "delete-card":
        commit(() => {
          const col = findColumn(colId);
          col.cards = col.cards.filter((c) => c.id !== cardId);
        });
        toast("Card deleted (Ctrl+Z to undo)");
        break;
      case "add-column": {
        const name = prompt("Column name?");
        if (name && name.trim()) commit(() => state.columns.push({ id: uid(), title: name.trim(), cards: [] }));
        break;
      }
      case "delete-column": {
        const col = findColumn(colId);
        if (state.columns.length <= 1) return toast("Keep at least one column");
        if (confirm(`Delete "${col.title}" and its ${col.cards.length} card(s)?`)) {
          commit(() => { state.columns = state.columns.filter((c) => c.id !== colId); });
        }
        break;
      }
    }
  });

  board.addEventListener("dblclick", (e) => {
    const title = e.target.closest('[data-action="rename-column"]');
    if (!title) return;
    const col = findColumn(title.dataset.col);
    const name = prompt("Rename column", col.title);
    if (name && name.trim() && name.trim() !== col.title) commit(() => { col.title = name.trim(); });
  });

  // Press Enter on a focused card to edit it (keyboard accessibility)
  board.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.classList.contains("card")) {
      const found = findCard(e.target.dataset.id);
      if (found) openCardDialog(found.col.id, found.card.id);
    }
  });

  /* ---------- Drag and Drop ---------- */
  board.addEventListener("dragstart", (e) => {
    const card = e.target.closest(".card");
    if (!card) return;
    draggedId = card.dataset.id;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", draggedId);
    requestAnimationFrame(() => card.classList.add("dragging"));
  });

  board.addEventListener("dragend", () => {
    draggedId = null;
    document.querySelectorAll(".dragging").forEach((n) => n.classList.remove("dragging"));
    document.querySelectorAll(".drag-over").forEach((n) => n.classList.remove("drag-over"));
  });

  // Finds the card element the dragged card should be placed before
  function getCardAfter(container, y) {
    const cards = [...container.querySelectorAll(".card:not(.dragging)")];
    return cards.find((c) => {
      const box = c.getBoundingClientRect();
      return y < box.top + box.height / 2;
    }) || null;
  }

  board.addEventListener("dragover", (e) => {
    const list = e.target.closest(".cards");
    if (!list || !draggedId) return;
    e.preventDefault(); // required to allow dropping
    e.dataTransfer.dropEffect = "move";
    list.classList.add("drag-over");
  });

  board.addEventListener("dragleave", (e) => {
    const list = e.target.closest(".cards");
    if (list && !list.contains(e.relatedTarget)) list.classList.remove("drag-over");
  });

  board.addEventListener("drop", (e) => {
    const list = e.target.closest(".cards");
    if (!list || !draggedId) return;
    e.preventDefault();

    const targetCol = findColumn(list.dataset.col);
    const afterEl = getCardAfter(list, e.clientY);
    const afterId = afterEl ? afterEl.dataset.id : null;
    const movingId = draggedId;

    commit(() => {
      const source = findCard(movingId);
      if (!source) return;
      source.col.cards = source.col.cards.filter((c) => c.id !== movingId);
      let index = afterId ? targetCol.cards.findIndex((c) => c.id === afterId) : targetCol.cards.length;
      if (index < 0) index = targetCol.cards.length;
      targetCol.cards.splice(index, 0, source.card);
    });
  });

  /* ---------- Search & filter ---------- */
  $("#search").addEventListener("input", debounce((e) => {
    filters.text = e.target.value.trim();
    render();
  }, 250));

  $("#priorityFilter").addEventListener("change", (e) => {
    filters.priority = e.target.value;
    render();
  });

  /* ---------- Toolbar buttons ---------- */
  $("#undoBtn").addEventListener("click", undo);
  $("#redoBtn").addEventListener("click", redo);

  $("#exportBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { attrs: { href: url, download: "taskflow-backup.json" } });
    a.click();
    URL.revokeObjectURL(url);
    toast("Backup downloaded");
  });

  $("#importBtn").addEventListener("click", () => $("#importFile").click());

  $("#importFile").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!isValidState(data)) throw new Error("Invalid file");
      commit(() => { state = data; });
      toast("Board imported");
    } catch (_) {
      toast("Import failed: invalid file");
    }
    e.target.value = "";
  });

  /* ---------- Theme ---------- */
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    $("#themeBtn").textContent = theme === "dark" ? "☀️" : "🌙";
  }

  const savedTheme = localStorage.getItem(THEME_KEY) ||
    (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  applyTheme(savedTheme);

  $("#themeBtn").addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
    localStorage.setItem(THEME_KEY, next);
  });

  /* ---------- Keyboard shortcuts ---------- */
  document.addEventListener("keydown", (e) => {
    const typing = /input|textarea|select/i.test(e.target.tagName);
    const mod = e.ctrlKey || e.metaKey;

    if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === "y" && !typing) { e.preventDefault(); redo(); }
    else if (!typing && !dialog.open && e.key === "/") { e.preventDefault(); $("#search").focus(); }
    else if (!typing && !dialog.open && e.key.toLowerCase() === "n" && !mod) {
      e.preventDefault();
      openCardDialog(state.columns[0].id);
    }
  });

  /* ---------- Start ---------- */
  render();
})();
