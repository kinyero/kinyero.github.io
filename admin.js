/**
 * Anniversary Celebration - Admin Dashboard
 * -----------------------------------------
 * PIN-gated admin view for monitoring and removing guest memory-wall posts.
 */
(function () {
  "use strict";

  const CONFIG = window.APP_CONFIG || {};
  const EVENT = Object.assign({
    coupleNames: "Adolf & Joyce",
    eventName: "Our Wedding Anniversary",
    adminPin: "2468"
  }, CONFIG.event || {});

  const state = {
    unlocked: false,
    memories: [],
    memoryFilter: "visible",
    confirmAction: null
  };

  const $ = (id) => document.getElementById(id);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(message, type) {
    const wrap = $("toastWrap");
    if (!wrap) return;
    const el = document.createElement("div");
    el.className = "toast " + (type === "error" ? "toast-error" : type === "success" ? "toast-success" : "");
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => { el.remove(); }, 3800);
  }

  function setButtonLoading(btn, loading, loadingText) {
    if (!btn) return;
    if (!btn.dataset.originalText) btn.dataset.originalText = btn.innerHTML;
    btn.disabled = !!loading;
    btn.innerHTML = loading
      ? "<span>" + escapeHtml(loadingText || "Please wait...") + "</span>"
      : btn.dataset.originalText;
  }

  function formatTime(ts) {
    if (!ts) return "Just now";
    let date;
    if (typeof ts === "number") date = new Date(ts);
    else if (ts instanceof Date) date = ts;
    else if (ts && typeof ts.toDate === "function") date = ts.toDate();
    else if (ts && ts.seconds) date = new Date(ts.seconds * 1000);
    else return "Just now";
    const now = new Date();
    const sameDay = now.toDateString() === date.toDateString();
    const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (sameDay) return "Today, " + time;
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (yesterday.toDateString() === date.toDateString()) return "Yesterday, " + time;
    return date.toLocaleDateString([], { month: "short", day: "numeric" }) + ", " + time;
  }

  function getMillis(ts) {
    if (!ts) return 0;
    if (typeof ts === "number") return ts;
    if (ts instanceof Date) return ts.getTime();
    if (ts && typeof ts.toDate === "function") return ts.toDate().getTime();
    if (ts && ts.seconds) return ts.seconds * 1000;
    return 0;
  }

  function readLocal(name, fallback) {
    try {
      const raw = localStorage.getItem("anniv_" + name);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) { return fallback; }
  }

  function writeLocal(name, value) {
    try { localStorage.setItem("anniv_" + name, JSON.stringify(value)); } catch (e) {}
  }

  function initialsFromNames(names) {
    const parts = String(names || "").split(/&|\band\b|,/i).map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + " & " + parts[1][0]).toUpperCase();
    const letters = String(names || "").replace(/[^A-Za-z ]/g, " ").trim().split(/\s+/).filter(Boolean);
    if (letters.length >= 2) return (letters[0][0] + " & " + letters[1][0]).toUpperCase();
    return "A & J";
  }

  function setSyncBadge(mode, text) {
    const badge = $("adminSyncBadge");
    const label = $("adminSyncText");
    if (!badge || !label) return;
    badge.classList.remove("is-live", "is-demo", "is-error");
    if (mode) badge.classList.add(mode);
    label.textContent = text;
  }

  function applyBranding() {
    const brand = $("adminBrandInitials");
    if (brand) brand.textContent = initialsFromNames(EVENT.coupleNames);
    const eventName = $("adminEventName");
    if (eventName) eventName.textContent = EVENT.eventName || "Anniversary celebration";
    document.title = "Admin — " + (EVENT.coupleNames || "Anniversary Celebration");
  }

  // --------------------------------------------------
  // AUTH (simple PIN gate - client-side)
  // --------------------------------------------------
  const PIN_SESSION_KEY = "anniv_admin_unlocked";

  function isUnlocked() {
    try { return sessionStorage.getItem(PIN_SESSION_KEY) === "1"; } catch (e) { return false; }
  }

  function setUnlocked(val) {
    state.unlocked = !!val;
    try {
      if (val) sessionStorage.setItem(PIN_SESSION_KEY, "1");
      else sessionStorage.removeItem(PIN_SESSION_KEY);
    } catch (e) {}
  }

  function showGate() {
    $("adminGate").hidden = false;
    $("adminDashboard").hidden = true;
  }

  function showDashboard() {
    $("adminGate").hidden = true;
    $("adminDashboard").hidden = false;
  }

  function handleUnlock() {
    const input = $("adminPinInput");
    const err = $("adminPinError");
    err.textContent = "";
    const pin = (input ? input.value : "").trim();
    const expected = String(EVENT.adminPin || "2468");
    if (!pin) { err.textContent = "Please enter the admin PIN."; return; }
    if (pin !== expected) { err.textContent = "Incorrect PIN. Please try again."; if (input) input.select(); return; }
    setUnlocked(true);
    if (input) input.value = "";
    showDashboard();
    initDataLayer();
    showToast("Dashboard unlocked.", "success");
  }

  function handleLogout() {
    setUnlocked(false);
    showGate();
    showToast("Dashboard locked.");
  }

  function setupAuth() {
    $("adminUnlockBtn").addEventListener("click", handleUnlock);
    $("adminPinInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); handleUnlock(); }
    });
    $("adminLogoutBtn").addEventListener("click", handleLogout);

    if (isUnlocked()) {
      state.unlocked = true;
      showDashboard();
      initDataLayer();
    } else {
      showGate();
    }
  }

  // --------------------------------------------------
  // DATA LAYER (memories only)
  // --------------------------------------------------
  function initDataLayer() {
    if (!state.unlocked) return;
    const list = readLocal("memories", []);
    state.memories = Array.isArray(list) ? list : [];
    setSyncBadge("is-demo", "Saved on this device");
    renderAll();
  }

  function renderAll() {
    renderStats();
    renderMemories();
  }

  // --------------------------------------------------
  // STATS
  // --------------------------------------------------
  function renderStats() {
    const memories = Array.isArray(state.memories) ? state.memories : [];
    const visible = memories.filter(m => !m.hidden).length;
    const hidden = memories.length - visible;

    const vm = $("statMemories");
    const hm = $("statHiddenMemories");
    if (vm) vm.textContent = String(visible);
    if (hm) hm.textContent = String(hidden);
  }

  // --------------------------------------------------
  // MEMORY WALL MODERATION
  // --------------------------------------------------
  function setupMemories() {
    const filter = $("memoryStatusFilter");
    if (filter) {
      filter.value = state.memoryFilter;
      filter.addEventListener("change", () => {
        state.memoryFilter = filter.value;
        renderMemories();
      });
    }

    const grid = $("adminMemoriesGrid");
    if (grid) {
      grid.addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-memory-action]");
        if (!btn) return;
        const action = btn.getAttribute("data-memory-action");
        const id = btn.getAttribute("data-memory-id");
        if (!id) return;
        if (action === "hide") await setMemoryHidden(id, true);
        if (action === "unhide") await setMemoryHidden(id, false);
        if (action === "delete") await confirmDeleteMemory(id);
      });
    }
  }

  function getFilteredMemories() {
    const all = Array.isArray(state.memories) ? state.memories.slice() : [];
    let list;
    if (state.memoryFilter === "visible") list = all.filter(m => !m.hidden);
    else if (state.memoryFilter === "hidden") list = all.filter(m => !!m.hidden);
    else list = all;
    list.sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt));
    return list;
  }

  function renderMemories() {
    const grid = $("adminMemoriesGrid");
    const empty = $("adminMemoriesEmpty");
    if (!grid) return;

    const list = getFilteredMemories();
    grid.innerHTML = "";

    if (list.length === 0) {
      if (empty) {
        empty.hidden = false;
        const msg = state.memoryFilter === "hidden"
          ? "No hidden posts."
          : state.memoryFilter === "visible"
            ? "No visible posts on the memory wall yet."
            : "No posts yet.";
        const txt = empty.querySelector(".admin-empty-text");
        if (txt) txt.textContent = msg;
      }
      return;
    }
    if (empty) empty.hidden = true;

    list.forEach((m) => {
      const card = document.createElement("article");
      card.className = "admin-memory-card" + (m.hidden ? " is-hidden-post" : "");

      const caption = (m.caption || "").trim();
      const captionHtml = caption
        ? '<p class="admin-memory-caption">' + escapeHtml(caption) + '</p>'
        : '<p class="admin-memory-caption is-empty">No message (photo only)</p>';

      const photoHtml = m.photoURL
        ? '<img class="admin-memory-photo" src="' + escapeHtml(m.photoURL) + '" alt="Photo shared by ' + escapeHtml(m.guestName || "guest") + '" loading="lazy" />'
        : '<div class="admin-memory-photo-fallback"><span>“A lovely message”</span></div>';

      const statusLabel = m.hidden ? '<span class="status-badge status-cancelled" style="margin-left:auto;">Hidden</span>' : '';

      card.innerHTML = `
        ${photoHtml}
        <div class="admin-memory-body">
          <div class="admin-memory-top">
            <div style="min-width:0;">
              <p class="admin-memory-author">${escapeHtml(m.guestName || "Guest")}</p>
              <p class="admin-memory-meta">${escapeHtml(formatTime(m.createdAt))}</p>
            </div>
            ${statusLabel}
          </div>
          ${captionHtml}
          <div class="admin-memory-actions">
            ${m.hidden
              ? '<button class="btn-secondary btn-sm btn-unhide" data-memory-action="unhide" data-memory-id="' + escapeHtml(m.id) + '">Show on wall</button>'
              : '<button class="btn-secondary btn-sm btn-hide" data-memory-action="hide" data-memory-id="' + escapeHtml(m.id) + '">Hide</button>'
            }
            <button class="btn-secondary btn-sm btn-delete" data-memory-action="delete" data-memory-id="${escapeHtml(m.id)}">Delete</button>
          </div>
        </div>
      `;
      grid.appendChild(card);
    });
  }

  function setMemoryHidden(id, hidden) {
    try {
      const memories = readLocal("memories", []);
      const idx = memories.findIndex(m => m.id === id);
      if (idx !== -1) {
        memories[idx].hidden = !!hidden;
        memories[idx].updatedAt = Date.now();
        writeLocal("memories", memories);
        state.memories = memories;
        renderAll();
      }
      showToast(hidden ? "Post hidden from the gallery." : "Post is visible in the gallery.", "success");
    } catch (e) {
      console.error(e);
      showToast("Could not update the post.", "error");
    }
  }

  function confirmDeleteMemory(id) {
    const memory = state.memories.find(m => m.id === id);
    const who = memory ? (memory.guestName || "this guest") : "this guest";
    openConfirm({
      title: "Delete this post?",
      message: "This will permanently remove " + who + "'s post from the memory wall. This cannot be undone.",
      okLabel: "Delete post",
      danger: true,
      onConfirm: () => {
        try {
          const memories = readLocal("memories", []).filter(m => m.id !== id);
          writeLocal("memories", memories);
          state.memories = memories;
          renderAll();
          showToast("Post deleted.", "success");
        } catch (e) {
          console.error(e);
          showToast("Could not delete the post.", "error");
        }
      }
    });
  }

  // --------------------------------------------------
  // CONFIRM MODAL
  // --------------------------------------------------
  function openConfirm({ title, message, okLabel, danger, onConfirm }) {
    state.confirmAction = typeof onConfirm === "function" ? onConfirm : null;
    $("confirmModalTitle").textContent = title || "Are you sure?";
    $("confirmModalMessage").textContent = message || "This action cannot be undone.";
    const okBtn = $("confirmModalOk");
    okBtn.textContent = okLabel || "Confirm";
    okBtn.className = danger ? "btn-danger" : "btn-primary";

    const modal = $("confirmModal");
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function closeConfirm() {
    const modal = $("confirmModal");
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    state.confirmAction = null;
    releaseBodyScroll();
  }

  async function runConfirmAction() {
    const fn = state.confirmAction;
    const btn = $("confirmModalOk");
    if (!fn) { closeConfirm(); return; }
    setButtonLoading(btn, true, "Please wait...");
    try {
      await fn();
      closeConfirm();
    } catch (e) {
      console.error(e);
      showToast("Something went wrong. Please try again.", "error");
    } finally {
      setButtonLoading(btn, false);
    }
  }

  function setupConfirmModal() {
    $("confirmModalBackdrop").addEventListener("click", closeConfirm);
    $("confirmModalCancel").addEventListener("click", closeConfirm);
    $("confirmModalOk").addEventListener("click", runConfirmAction);
  }

  function releaseBodyScroll() {
    const anyOpen = $$(".modal.is-open").length > 0;
    document.body.style.overflow = anyOpen ? "hidden" : "";
  }

  function setupGlobalHandlers() {
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && $("confirmModal").classList.contains("is-open")) closeConfirm();
    });
  }

  // --------------------------------------------------
  // INIT
  // --------------------------------------------------
  function init() {
    applyBranding();
    setupAuth();
    setupMemories();
    setupConfirmModal();
    setupGlobalHandlers();

    // If already unlocked (session restore), data layer was started in setupAuth.
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();
