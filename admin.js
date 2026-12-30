/**
 * Anniversary Celebration - Admin Dashboard
 * -----------------------------------------
 * PIN-gated admin view for monitoring orders, moderating memories,
 * managing drinks, and generating table QR links.
 */
(function () {
  "use strict";

  const CONFIG = window.APP_CONFIG || {};
  const EVENT = Object.assign({
    coupleNames: "Adolf & Joyce",
    eventName: "Our Wedding Anniversary",
    tagline: "Celebrating love, laughter, and forever",
    adminPin: "2468"
  }, CONFIG.event || {});
  const DEFAULT_DRINKS = Array.isArray(CONFIG.defaultDrinks) ? CONFIG.defaultDrinks : [];

  const state = {
    unlocked: false,
    firebaseReady: false,
    db: null,
    storage: null,
    drinks: [],
    orders: [],
    memories: [],
    activeTab: "orders",
    orderFilter: "new",
    memoryFilter: "visible",
    editingDrinkId: null,
    confirmAction: null,
    unsubDrinks: null,
    unsubOrders: null,
    unsubMemories: null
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

  function uid(prefix) {
    return (prefix || "id") + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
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

  function localKey(name) { return "anniv_" + name; }
  function readLocal(name, fallback) {
    try {
      const raw = localStorage.getItem(localKey(name));
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function writeLocal(name, value) {
    try { localStorage.setItem(localKey(name), JSON.stringify(value)); } catch (e) {}
  }

  function isFirebaseConfigured() {
    const f = CONFIG.firebase || {};
    return !!(f.apiKey && f.projectId && f.appId);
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
    const initials = initialsFromNames(EVENT.coupleNames);
    const brand = $("adminBrandInitials");
    if (brand) brand.textContent = initials;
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
  // DATA LAYER
  // --------------------------------------------------
  async function initDataLayer() {
    if (!state.unlocked) return;

    if (isFirebaseConfigured() && window.firebase) {
      try {
        const app = firebase.apps && firebase.apps.length ? firebase.app() : firebase.initializeApp(CONFIG.firebase);
        state.db = firebase.firestore();
        try { state.storage = firebase.storage(); } catch (e) { state.storage = null; }
        state.firebaseReady = true;
        setSyncBadge("is-live", "Live sync connected");
        await seedFirestoreDrinksIfNeeded();
        subscribeDrinks();
        subscribeOrders();
        subscribeMemories();
        return;
      } catch (err) {
        console.error("Firebase init failed:", err);
        state.firebaseReady = false;
        setSyncBadge("is-error", "Live sync unavailable (using local demo)");
      }
    } else {
      setSyncBadge("is-demo", "Demo mode (this device only)");
    }

    // Local fallback
    state.firebaseReady = false;
    state.drinks = seedLocalDrinksIfNeeded();
    state.orders = readLocal("orders", []);
    state.memories = readLocal("memories", []);
    renderAll();
  }

  function seedLocalDrinksIfNeeded() {
    const existing = readLocal("drinks", null);
    if (Array.isArray(existing) && existing.length > 0) return existing;
    const seeded = DEFAULT_DRINKS.map((d, idx) => Object.assign({
      available: 0, price: "Complimentary", category: "Drink", description: "", emoji: "🥂", sortOrder: idx
    }, d));
    writeLocal("drinks", seeded);
    return seeded;
  }

  async function seedFirestoreDrinksIfNeeded() {
    const ref = state.db.collection("drinks");
    const snap = await ref.limit(1).get();
    if (!snap.empty) return;
    const batch = state.db.batch();
    DEFAULT_DRINKS.forEach((d, idx) => {
      const id = d.id || ("drink_" + idx + "_" + Date.now());
      batch.set(ref.doc(id), {
        name: d.name || "Drink",
        category: d.category || "Drink",
        description: d.description || "",
        emoji: d.emoji || "🥂",
        price: d.price || "Complimentary",
        available: Number.isFinite(Number(d.available)) ? Number(d.available) : 0,
        sortOrder: idx,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
    await batch.commit();
  }

  function subscribeDrinks() {
    if (state.unsubDrinks) state.unsubDrinks();
    state.unsubDrinks = state.db.collection("drinks").orderBy("sortOrder", "asc").onSnapshot((snap) => {
      const list = [];
      snap.forEach(doc => list.push(Object.assign({ id: doc.id }, doc.data())));
      state.drinks = list;
      renderDrinks();
      renderStats();
    }, (err) => {
      console.error("Drinks sub error:", err);
      // fallback without orderBy
      state.db.collection("drinks").get().then(snap => {
        const list = [];
        snap.forEach(doc => list.push(Object.assign({ id: doc.id }, doc.data())));
        list.sort((a,b) => (Number(a.sortOrder)||0) - (Number(b.sortOrder)||0));
        state.drinks = list; renderDrinks(); renderStats();
      });
    });
  }

  function subscribeOrders() {
    if (state.unsubOrders) state.unsubOrders();
    state.unsubOrders = state.db.collection("orders").orderBy("createdAt", "desc").limit(200).onSnapshot((snap) => {
      const list = [];
      snap.forEach(doc => list.push(Object.assign({ id: doc.id }, doc.data())));
      state.orders = list;
      renderOrders();
      renderStats();
    }, (err) => {
      console.error("Orders sub error:", err);
      state.db.collection("orders").get().then(snap => {
        const list = [];
        snap.forEach(doc => list.push(Object.assign({ id: doc.id }, doc.data())));
        list.sort((a,b) => getMillis(b.createdAt) - getMillis(a.createdAt));
        state.orders = list; renderOrders(); renderStats();
      });
    });
  }

  function subscribeMemories() {
    if (state.unsubMemories) state.unsubMemories();
    state.unsubMemories = state.db.collection("memories").orderBy("createdAt", "desc").limit(200).onSnapshot((snap) => {
      const list = [];
      snap.forEach(doc => list.push(Object.assign({ id: doc.id }, doc.data())));
      state.memories = list;
      renderMemories();
      renderStats();
    }, (err) => {
      console.error("Memories sub error:", err);
      state.db.collection("memories").get().then(snap => {
        const list = [];
        snap.forEach(doc => list.push(Object.assign({ id: doc.id }, doc.data())));
        list.sort((a,b) => getMillis(b.createdAt) - getMillis(a.createdAt));
        state.memories = list; renderMemories(); renderStats();
      });
    });
  }

  function renderAll() {
    renderStats();
    renderOrders();
    renderMemories();
    renderDrinks();
  }
  // --------------------------------------------------
  // STATS
  // --------------------------------------------------
  function renderStats() {
    const orders = Array.isArray(state.orders) ? state.orders : [];
    const memories = Array.isArray(state.memories) ? state.memories : [];
    const drinks = Array.isArray(state.drinks) ? state.drinks : [];

    const newOrders = orders.filter(o => (o.status || "new") === "new").length;
    const visibleMemories = memories.filter(m => !m.hidden).length;
    const drinksAvailable = drinks.reduce((sum, d) => sum + (Math.max(0, Number(d.available) || 0)), 0);

    setText("statNewOrders", String(newOrders));
    setText("statTotalOrders", String(orders.length));
    setText("statMemories", String(visibleMemories));
    setText("statDrinks", String(drinksAvailable));
  }

  function setText(id, value) {
    const el = $(id);
    if (el) el.textContent = value;
  }

  // --------------------------------------------------
  // TABS
  // --------------------------------------------------
  function setupTabs() {
    const tabs = $$(".admin-tab[data-tab]");
    tabs.forEach(tab => {
      tab.addEventListener("click", () => {
        const name = tab.getAttribute("data-tab");
        switchTab(name);
      });
    });
  }

  function switchTab(name) {
    state.activeTab = name;
    $$(".admin-tab[data-tab]").forEach(t => {
      const active = t.getAttribute("data-tab") === name;
      t.classList.toggle("is-active", active);
      t.setAttribute("aria-selected", active ? "true" : "false");
    });
    $$(".admin-panel").forEach(p => {
      p.classList.toggle("is-active", p.id === "panel-" + name);
    });
  }

  // --------------------------------------------------
  // ORDERS
  // --------------------------------------------------
  function setupOrders() {
    const filter = $("orderStatusFilter");
    if (filter) {
      filter.value = state.orderFilter;
      filter.addEventListener("change", () => {
        state.orderFilter = filter.value;
        renderOrders();
      });
    }

    const list = $("ordersList");
    if (list) {
      list.addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-order-action]");
        if (!btn) return;
        const action = btn.getAttribute("data-order-action");
        const id = btn.getAttribute("data-order-id");
        if (!id) return;
        if (action === "fulfill") await updateOrderStatus(id, "fulfilled");
        if (action === "cancel") await cancelOrder(id);
        if (action === "reopen") await updateOrderStatus(id, "new");
      });
    }
  }

  function getFilteredOrders() {
    const all = Array.isArray(state.orders) ? state.orders.slice() : [];
    const filter = state.orderFilter;
    let list = filter === "all" ? all : all.filter(o => (o.status || "new") === filter);
    list.sort((a, b) => {
      // New first, then by time desc
      const statusRank = (s) => s === "new" ? 0 : s === "fulfilled" ? 1 : 2;
      const ar = statusRank(a.status || "new");
      const br = statusRank(b.status || "new");
      if (filter === "all" && ar !== br) return ar - br;
      return getMillis(b.createdAt) - getMillis(a.createdAt);
    });
    return list;
  }

  function renderOrders() {
    const listEl = $("ordersList");
    const empty = $("ordersEmpty");
    if (!listEl) return;

    const list = getFilteredOrders();
    listEl.innerHTML = "";

    if (list.length === 0) {
      if (empty) {
        empty.hidden = false;
        const msg = state.orderFilter === "new"
          ? "No new orders right now."
          : "No orders found for this filter.";
        empty.querySelector(".admin-empty-text").textContent = msg;
      }
      return;
    }
    if (empty) empty.hidden = true;

    list.forEach(order => {
      const status = order.status || "new";
      const card = document.createElement("div");
      card.className = "order-card is-" + status;

      const noteHtml = order.note
        ? '<div class="order-note"><strong>Note:</strong> ' + escapeHtml(order.note) + '</div>'
        : '';

      const tableLabel = order.table && order.table !== "—" ? "Table " + escapeHtml(order.table) : "Table not specified";
      const qty = Number(order.quantity) || 1;

      let actionsHtml = "";
      if (status === "new") {
        actionsHtml = `
          <button class="btn-secondary btn-sm btn-fulfill" data-order-action="fulfill" data-order-id="${escapeHtml(order.id)}">Mark fulfilled</button>
          <button class="btn-secondary btn-sm btn-cancel-order" data-order-action="cancel" data-order-id="${escapeHtml(order.id)}">Cancel order</button>
        `;
      } else if (status === "fulfilled") {
        actionsHtml = `
          <button class="btn-secondary btn-sm" data-order-action="reopen" data-order-id="${escapeHtml(order.id)}">Reopen</button>
        `;
      } else {
        actionsHtml = `
          <button class="btn-secondary btn-sm" data-order-action="reopen" data-order-id="${escapeHtml(order.id)}">Reopen</button>
        `;
      }

      card.innerHTML = `
        <div class="order-main">
          <div class="order-headline">
            <div class="order-emoji" aria-hidden="true">${escapeHtml(order.drinkEmoji || "🥂")}</div>
            <div style="min-width:0;">
              <p class="order-drink-name">${escapeHtml(order.drinkName || "Drink")}</p>
              <p class="order-subline">${qty} ${qty === 1 ? "item" : "items"}${order.category ? " · " + escapeHtml(order.category) : ""}</p>
            </div>
          </div>
          <div class="order-meta-grid">
            <span class="order-meta-item"><strong>Guest:</strong> ${escapeHtml(order.guestName || "Guest")}</span>
            <span class="order-meta-item"><strong>Table:</strong> ${tableLabel}</span>
            <span class="order-meta-item"><strong>Qty:</strong> ${qty}</span>
          </div>
          ${noteHtml}
        </div>
        <div class="order-status-col">
          <span class="status-badge status-${status}">${status === "new" ? "New" : status === "fulfilled" ? "Fulfilled" : "Cancelled"}</span>
          <span class="order-time">${escapeHtml(formatTime(order.createdAt))}</span>
        </div>
        <div class="order-actions">
          ${actionsHtml}
        </div>
      `;
      listEl.appendChild(card);
    });
  }

  async function updateOrderStatus(orderId, newStatus) {
    try {
      if (state.firebaseReady) {
        await state.db.collection("orders").doc(orderId).update({
          status: newStatus,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
      } else {
        const orders = readLocal("orders", []);
        const idx = orders.findIndex(o => o.id === orderId);
        if (idx !== -1) {
          orders[idx].status = newStatus;
          orders[idx].updatedAt = Date.now();
          writeLocal("orders", orders);
          state.orders = orders;
          renderOrders();
          renderStats();
        }
      }
      showToast(newStatus === "fulfilled" ? "Order marked as fulfilled." : "Order updated.", "success");
    } catch (e) {
      console.error(e);
      showToast("Could not update the order.", "error");
    }
  }

  async function cancelOrder(orderId) {
    const order = state.orders.find(o => o.id === orderId);
    const label = order ? (order.drinkName + " (Table " + (order.table || "—") + ")") : "this order";

    openConfirm({
      title: "Cancel this order?",
      message: "This will mark " + label + " as cancelled. If you want, you can restock the drink quantity manually in the Drinks menu.",
      okLabel: "Cancel order",
      danger: true,
      onConfirm: async () => {
        try {
          if (state.firebaseReady) {
            await state.db.collection("orders").doc(orderId).update({
              status: "cancelled",
              updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
          } else {
            const orders = readLocal("orders", []);
            const idx = orders.findIndex(o => o.id === orderId);
            if (idx !== -1) {
              orders[idx].status = "cancelled";
              orders[idx].updatedAt = Date.now();
              writeLocal("orders", orders);
              state.orders = orders;
              renderOrders();
              renderStats();
            }
          }
          showToast("Order cancelled.", "success");
        } catch (e) {
          console.error(e);
          showToast("Could not cancel the order.", "error");
        }
      }
    });
  }
  // --------------------------------------------------
  // MEMORIES MODERATION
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
    const filter = state.memoryFilter;
    let list;
    if (filter === "visible") list = all.filter(m => !m.hidden);
    else if (filter === "hidden") list = all.filter(m => !!m.hidden);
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
        empty.querySelector(".admin-empty-text").textContent = msg;
      }
      return;
    }
    if (empty) empty.hidden = true;

    list.forEach((m) => {
      const card = document.createElement("article");
      card.className = "admin-memory-card" + (m.hidden ? " is-hidden-post" : "");

      const hasPhoto = !!m.photoURL;
      const caption = (m.caption || "").trim();
      const captionHtml = caption
        ? '<p class="admin-memory-caption">' + escapeHtml(caption) + '</p>'
        : '<p class="admin-memory-caption is-empty">No message (photo only)</p>';

      const photoHtml = hasPhoto
        ? '<img class="admin-memory-photo" src="' + escapeHtml(m.photoURL) + '" alt="Photo shared by ' + escapeHtml(m.guestName || "guest") + '" loading="lazy" />'
        : '<div class="admin-memory-photo-fallback"><span>“A lovely message”</span></div>';

      const tableLabel = m.table && m.table !== "—" ? "Table " + escapeHtml(m.table) : "Table not specified";
      const statusLabel = m.hidden ? '<span class="status-badge status-cancelled" style="margin-left:auto;">Hidden</span>' : '';

      card.innerHTML = `
        ${photoHtml}
        <div class="admin-memory-body">
          <div class="admin-memory-top">
            <div style="min-width:0;">
              <p class="admin-memory-author">${escapeHtml(m.guestName || "Guest")}</p>
              <p class="admin-memory-meta">${tableLabel} · ${escapeHtml(formatTime(m.createdAt))}</p>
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

  async function setMemoryHidden(id, hidden) {
    try {
      if (state.firebaseReady) {
        await state.db.collection("memories").doc(id).update({
          hidden: !!hidden,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
      } else {
        const memories = readLocal("memories", []);
        const idx = memories.findIndex(m => m.id === id);
        if (idx !== -1) {
          memories[idx].hidden = !!hidden;
          memories[idx].updatedAt = Date.now();
          writeLocal("memories", memories);
          state.memories = memories;
          renderMemories();
          renderStats();
        }
      }
      showToast(hidden ? "Post hidden from the memory wall." : "Post is visible on the memory wall.", "success");
    } catch (e) {
      console.error(e);
      showToast("Could not update the post.", "error");
    }
  }

  async function confirmDeleteMemory(id) {
    const memory = state.memories.find(m => m.id === id);
    const who = memory ? (memory.guestName || "this guest") : "this guest";
    openConfirm({
      title: "Delete this post?",
      message: "This will permanently remove " + who + "'s post from the memory wall. This cannot be undone.",
      okLabel: "Delete post",
      danger: true,
      onConfirm: async () => {
        try {
          if (state.firebaseReady) {
            // delete storage file if present
            if (memory && memory.photoPath && state.storage) {
              try {
                await state.storage.ref().child(memory.photoPath).delete();
              } catch (storageErr) {
                console.warn("Could not delete storage object:", storageErr);
              }
            }
            await state.db.collection("memories").doc(id).delete();
          } else {
            const memories = readLocal("memories", []).filter(m => m.id !== id);
            writeLocal("memories", memories);
            state.memories = memories;
            renderMemories();
            renderStats();
          }
          showToast("Post deleted.", "success");
        } catch (e) {
          console.error(e);
          showToast("Could not delete the post.", "error");
        }
      }
    });
  }
  // --------------------------------------------------
  // DRINKS MANAGEMENT
  // --------------------------------------------------
  function setupDrinksAdmin() {
    $("addDrinkBtn").addEventListener("click", () => openDrinkModal(null));

    const list = $("adminDrinksList");
    list.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-drink-action]");
      if (!btn) return;
      const action = btn.getAttribute("data-drink-action");
      const id = btn.getAttribute("data-drink-id");
      if (!id) return;
      if (action === "edit") {
        const drink = state.drinks.find(d => d.id === id);
        if (drink) openDrinkModal(drink);
      } else if (action === "delete") {
        await confirmDeleteDrink(id);
      } else if (action === "restock") {
        await quickAdjustDrink(id, 1);
      } else if (action === "decrease") {
        await quickAdjustDrink(id, -1);
      }
    });

    $("drinkModalBackdrop").addEventListener("click", closeDrinkModal);
    $("drinkModalClose").addEventListener("click", closeDrinkModal);
    $("drinkModalCancel").addEventListener("click", closeDrinkModal);
    $("drinkModalSave").addEventListener("click", saveDrinkFromModal);
  }

  function renderDrinks() {
    const listEl = $("adminDrinksList");
    const empty = $("adminDrinksEmpty");
    if (!listEl) return;

    const drinks = Array.isArray(state.drinks) ? state.drinks.slice() : [];
    drinks.sort((a, b) => {
      const sa = Number.isFinite(Number(a.sortOrder)) ? Number(a.sortOrder) : 999;
      const sb = Number.isFinite(Number(b.sortOrder)) ? Number(b.sortOrder) : 999;
      if (sa !== sb) return sa - sb;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });

    listEl.innerHTML = "";
    if (drinks.length === 0) {
      if (empty) empty.hidden = false;
      return;
    }
    if (empty) empty.hidden = true;

    drinks.forEach(drink => {
      const available = Math.max(0, Number(drink.available) || 0);
      const pillClass = available <= 0 ? "is-out" : available <= 5 ? "is-low" : "";
      const pillText = available <= 0 ? "Sold out" : available + " available";

      const row = document.createElement("div");
      row.className = "admin-drink-row";
      row.innerHTML = `
        <div class="admin-drink-emoji" aria-hidden="true">${escapeHtml(drink.emoji || "🥂")}</div>
        <div style="min-width:0;">
          <p class="admin-drink-name">${escapeHtml(drink.name || "Drink")}</p>
          <p class="admin-drink-desc">${escapeHtml(drink.description || "")}</p>
        </div>
        <div class="admin-drink-meta">
          <span><strong>Category:</strong> ${escapeHtml(drink.category || "Drink")}</span>
          <span><strong>Price:</strong> ${escapeHtml(drink.price || "Complimentary")}</span>
          <span class="availability-pill ${pillClass}">${pillText}</span>
        </div>
        <div class="admin-drink-actions">
          <button class="btn-secondary btn-sm" data-drink-action="decrease" data-drink-id="${escapeHtml(drink.id)}" aria-label="Decrease availability">-1</button>
          <button class="btn-secondary btn-sm" data-drink-action="restock" data-drink-id="${escapeHtml(drink.id)}" aria-label="Increase availability">+1</button>
          <button class="btn-secondary btn-sm" data-drink-action="edit" data-drink-id="${escapeHtml(drink.id)}">Edit</button>
          <button class="btn-secondary btn-sm btn-delete" data-drink-action="delete" data-drink-id="${escapeHtml(drink.id)}">Delete</button>
        </div>
      `;
      listEl.appendChild(row);
    });
  }

  function openDrinkModal(drink) {
    state.editingDrinkId = drink ? drink.id : null;
    $("drinkModalTitle").textContent = drink ? "Edit drink" : "Add a drink";
    $("drinkModalError").textContent = "";
    $("drinkNameInput").value = drink ? (drink.name || "") : "";
    $("drinkCategoryInput").value = drink ? (drink.category || "") : "";
    $("drinkDescInput").value = drink ? (drink.description || "") : "";
    $("drinkEmojiInput").value = drink ? (drink.emoji || "🥂") : "🥂";
    $("drinkPriceInput").value = drink ? (drink.price || "Complimentary") : "Complimentary";
    $("drinkAvailableInput").value = drink ? String(Math.max(0, Number(drink.available) || 0)) : "10";

    const modal = $("drinkModal");
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    setTimeout(() => $("drinkNameInput").focus(), 80);
  }

  function closeDrinkModal() {
    const modal = $("drinkModal");
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    state.editingDrinkId = null;
    $("drinkModalError").textContent = "";
    releaseBodyScroll();
  }

  async function saveDrinkFromModal() {
    const err = $("drinkModalError");
    err.textContent = "";

    const name = $("drinkNameInput").value.trim().slice(0, 60);
    const category = $("drinkCategoryInput").value.trim().slice(0, 30) || "Drink";
    const description = $("drinkDescInput").value.trim().slice(0, 120);
    const emoji = $("drinkEmojiInput").value.trim().slice(0, 8) || "🥂";
    const price = $("drinkPriceInput").value.trim().slice(0, 30) || "Complimentary";
    const availableRaw = parseInt($("drinkAvailableInput").value, 10);
    const available = Number.isFinite(availableRaw) ? Math.max(0, availableRaw) : 0;

    if (!name) { err.textContent = "Please enter a drink name."; $("drinkNameInput").focus(); return; }

    const btn = $("drinkModalSave");
    setButtonLoading(btn, true, "Saving...");

    try {
      if (state.firebaseReady) {
        if (state.editingDrinkId) {
          await state.db.collection("drinks").doc(state.editingDrinkId).update({
            name, category, description, emoji, price, available,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          });
        } else {
          const sortOrder = getNextDrinkSortOrder();
          const ref = state.db.collection("drinks").doc();
          await ref.set({
            name, category, description, emoji, price, available,
            sortOrder,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
        }
      } else {
        const drinks = readLocal("drinks", []);
        if (state.editingDrinkId) {
          const idx = drinks.findIndex(d => d.id === state.editingDrinkId);
          if (idx !== -1) {
            drinks[idx] = Object.assign({}, drinks[idx], { name, category, description, emoji, price, available, updatedAt: Date.now() });
          }
        } else {
          drinks.push({
            id: uid("drink"),
            name, category, description, emoji, price, available,
            sortOrder: getNextDrinkSortOrder(),
            createdAt: Date.now()
          });
        }
        writeLocal("drinks", drinks);
        state.drinks = drinks;
        renderDrinks();
        renderStats();
      }

      closeDrinkModal();
      showToast(state.editingDrinkId ? "Drink updated." : "Drink added.", "success");
    } catch (e) {
      console.error(e);
      err.textContent = "Could not save the drink. Please try again.";
    } finally {
      setButtonLoading(btn, false);
    }
  }

  function getNextDrinkSortOrder() {
    const drinks = Array.isArray(state.drinks) ? state.drinks : [];
    let max = -1;
    drinks.forEach(d => {
      const n = Number(d.sortOrder);
      if (Number.isFinite(n) && n > max) max = n;
    });
    return max + 1;
  }

  async function quickAdjustDrink(id, delta) {
    const drink = state.drinks.find(d => d.id === id);
    if (!drink) return;
    const current = Math.max(0, Number(drink.available) || 0);
    const next = Math.max(0, current + delta);
    if (next === current) return;

    try {
      if (state.firebaseReady) {
        await state.db.collection("drinks").doc(id).update({
          available: next,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
      } else {
        const drinks = readLocal("drinks", []);
        const idx = drinks.findIndex(d => d.id === id);
        if (idx !== -1) {
          drinks[idx].available = next;
          writeLocal("drinks", drinks);
          state.drinks = drinks;
          renderDrinks();
          renderStats();
        }
      }
    } catch (e) {
      console.error(e);
      showToast("Could not update availability.", "error");
    }
  }

  async function confirmDeleteDrink(id) {
    const drink = state.drinks.find(d => d.id === id);
    const name = drink ? drink.name : "this drink";
    openConfirm({
      title: "Delete this drink?",
      message: "This will remove \"" + name + "\" from the menu. Existing orders will keep their drink name, but guests will no longer be able to order it.",
      okLabel: "Delete drink",
      danger: true,
      onConfirm: async () => {
        try {
          if (state.firebaseReady) {
            await state.db.collection("drinks").doc(id).delete();
          } else {
            const drinks = readLocal("drinks", []).filter(d => d.id !== id);
            writeLocal("drinks", drinks);
            state.drinks = drinks;
            renderDrinks();
            renderStats();
          }
          showToast("Drink deleted.", "success");
        } catch (e) {
          console.error(e);
          showToast("Could not delete the drink.", "error");
        }
      }
    });
  }
  // --------------------------------------------------
  // TABLE QR LINKS
  // --------------------------------------------------
  function setupQrTools() {
    const baseInput = $("baseUrlInput");
    if (baseInput) {
      // Prefill with a sensible guess (current folder URL)
      const guess = window.location.href.replace(/admin\.html.*$/i, "index.html");
      baseInput.value = guess;
    }

    $("generateQrBtn").addEventListener("click", generateQrLinks);
    $("copyAllLinksBtn").addEventListener("click", copyAllLinks);
  }

  function getBaseGuestUrl() {
    const raw = ($("baseUrlInput").value || "").trim();
    if (!raw) return "";
    // If the user pasted a directory, append index.html
    try {
      const u = new URL(raw, window.location.href);
      // If it ends with / or has no .html at the end, assume index.html
      if (u.pathname.endsWith("/")) {
        u.pathname = u.pathname + "index.html";
      } else if (!/\.html?$/i.test(u.pathname)) {
        // Could be a clean route; leave as-is but ensure it works as base
        // We'll just append query param to whatever they gave us.
      }
      // remove existing table param to avoid duplication
      u.searchParams.delete("table");
      u.searchParams.delete("t");
      u.hash = "";
      return u.toString();
    } catch (e) {
      return raw;
    }
  }

  function generateQrLinks() {
    const list = $("qrLinksList");
    const base = getBaseGuestUrl();
    const countRaw = parseInt($("tableCountInput").value, 10);
    const count = Math.max(1, Math.min(200, Number.isFinite(countRaw) ? countRaw : 10));
    $("tableCountInput").value = String(count);

    list.innerHTML = "";

    if (!base) {
      showToast("Please enter your guest app URL first.", "error");
      $("baseUrlInput").focus();
      return;
    }

    // Save for convenience
    try { localStorage.setItem("anniv_admin_base_url", base); localStorage.setItem("anniv_admin_table_count", String(count)); } catch (e) {}

    for (let i = 1; i <= count; i++) {
      const url = buildTableUrl(base, String(i));
      const card = document.createElement("div");
      card.className = "qr-link-card";
      card.innerHTML = `
        <div class="qr-link-main">
          <p class="qr-link-table">Table ${i}</p>
          <p class="qr-link-url">${escapeHtml(url)}</p>
        </div>
        <div class="qr-link-actions">
          <button class="btn-copy" data-copy-url="${escapeHtml(url)}">Copy link</button>
          <a class="btn-open" href="${escapeHtml(url)}" target="_blank" rel="noopener">Open</a>
        </div>
      `;
      list.appendChild(card);
    }

    // Delegate copy
    list.querySelectorAll("[data-copy-url]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const url = btn.getAttribute("data-copy-url");
        await copyText(url, btn);
      });
    });

    showToast(count + " table link" + (count === 1 ? "" : "s") + " generated.", "success");
  }

  function buildTableUrl(base, tableNumber) {
    try {
      const u = new URL(base, window.location.href);
      u.searchParams.set("table", tableNumber);
      return u.toString();
    } catch (e) {
      const sep = base.includes("?") ? "&" : "?";
      return base + sep + "table=" + encodeURIComponent(tableNumber);
    }
  }

  async function copyText(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
      if (btn) {
        const original = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(() => { btn.textContent = original; }, 1400);
      } else {
        showToast("Copied to clipboard.", "success");
      }
    } catch (e) {
      // Fallback
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        if (btn) { const original = btn.textContent; btn.textContent = "Copied!"; setTimeout(() => { btn.textContent = original; }, 1400); }
        else showToast("Copied to clipboard.", "success");
      } catch (err) {
        showToast("Could not copy. Please copy the link manually.", "error");
      }
      document.body.removeChild(ta);
    }
  }

  async function copyAllLinks() {
    const base = getBaseGuestUrl();
    const countRaw = parseInt($("tableCountInput").value, 10);
    const count = Math.max(1, Math.min(200, Number.isFinite(countRaw) ? countRaw : 10));
    if (!base) { showToast("Please enter your guest app URL first.", "error"); return; }

    const lines = [];
    for (let i = 1; i <= count; i++) {
      lines.push("Table " + i + ": " + buildTableUrl(base, String(i)));
    }
    await copyText(lines.join("\n"), $("copyAllLinksBtn"));
    if (!$("copyAllLinksBtn")) showToast("All links copied.", "success");
  }

  function restoreQrSettings() {
    try {
      const savedBase = localStorage.getItem("anniv_admin_base_url");
      const savedCount = localStorage.getItem("anniv_admin_table_count");
      if (savedBase && $("baseUrlInput")) $("baseUrlInput").value = savedBase;
      if (savedCount && $("tableCountInput")) $("tableCountInput").value = savedCount;
    } catch (e) {}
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
      // Restore label in case modal stays open (it shouldn't)
      // closeConfirm resets state but not label; label is set on next open.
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

  // --------------------------------------------------
  // GLOBAL HANDLERS
  // --------------------------------------------------
  function setupGlobalHandlers() {
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if ($("confirmModal").classList.contains("is-open")) { closeConfirm(); return; }
        if ($("drinkModal").classList.contains("is-open")) { closeDrinkModal(); return; }
      }
    });
  }

  // --------------------------------------------------
  // INIT
  // --------------------------------------------------
  function init() {
    applyBranding();
    setupAuth();
    setupTabs();
    setupOrders();
    setupMemories();
    setupDrinksAdmin();
    setupQrTools();
    setupConfirmModal();
    setupGlobalHandlers();
    restoreQrSettings();

    // Default filter: show new orders
    const orderFilter = $("orderStatusFilter");
    if (orderFilter) orderFilter.value = state.orderFilter;

    // If already unlocked (session restore), data layer was started in setupAuth.
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();
