/**
 * Anniversary Celebration - Guest App
 * ------------------------------------
 * Handles welcome, menu navigation, drink ordering, memory wall, and contact.
 * Data layer: Firebase (Firestore + Storage) when configured, otherwise localStorage demo.
 */
(function () {
  "use strict";

  // --------------------------------------------------
  // CONFIG & STATE
  // --------------------------------------------------
  const CONFIG = window.APP_CONFIG || {};
  const EVENT = Object.assign({
    coupleNames: "Adolf & Joyce",
    eventName: "Our Wedding Anniversary",
    tagline: "Celebrating love, laughter, and forever",
    dateLine: "Welcome to our special celebration",
    whatsappNumber: "",
    phoneNumber: "",
    adminPin: "2468",
    defaultGuestName: "Lovely Guest"
  }, CONFIG.event || {});

  const DEFAULT_DRINKS = Array.isArray(CONFIG.defaultDrinks) ? CONFIG.defaultDrinks : [];

  const state = {
    table: "—",
    guestName: "",
    drinks: [],
    memories: [],
    activeScreen: "welcome",
    activeDrink: null,
    selectedPhotoFile: null,
    selectedPhotoDataUrl: null,
    drinksFilter: "all",
    firebaseReady: false,
    db: null,
    storage: null,
    unsubDrinks: null,
    unsubMemories: null
  };

  // --------------------------------------------------
  // UTILITIES
  // --------------------------------------------------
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

  function normalizeTable(raw) {
    if (raw === null || raw === undefined) return "—";
    const v = String(raw).trim();
    if (!v) return "—";
    // Keep it short and safe
    const clean = v.replace(/[^\w\s-]/g, "").trim().slice(0, 24);
    return clean || "—";
  }

  function getTableFromUrl() {
    const params = new URLSearchParams(window.location.search);
    // Accept common parameter names
    const raw = params.get("table") || params.get("t") || params.get("tableNumber") || params.get("seat");
    if (raw) return normalizeTable(raw);

    // Also support /?table=... or hash like #table=5
    if (window.location.hash) {
      const hash = window.location.hash.replace(/^#/, "");
      const hp = new URLSearchParams(hash);
      const hraw = hp.get("table") || hp.get("t");
      if (hraw) return normalizeTable(hraw);
      // plain hash like #5
      if (/^[A-Za-z0-9\s-]{1,24}$/.test(hash) && !hash.includes("=")) return normalizeTable(hash);
    }
    return "—";
  }

  function getGuestName() {
    try {
      return localStorage.getItem("anniv_guest_name") || "";
    } catch (e) {
      return "";
    }
  }

  function setGuestName(name) {
    state.guestName = name;
    try { localStorage.setItem("anniv_guest_name", name); } catch (e) {}
  }

  function getInitial(name) {
    const n = (name || "").trim();
    return n ? n.charAt(0).toUpperCase() : "G";
  }

  function formatTime(ts) {
    if (!ts) return "Just now";
    let date;
    if (typeof ts === "number") date = new Date(ts);
    else if (ts instanceof Date) date = ts;
    else if (ts && typeof ts.toDate === "function") date = ts.toDate(); // Firestore Timestamp
    else if (ts && ts.seconds) date = new Date(ts.seconds * 1000);
    else return "Just now";

    const now = new Date();
    const diff = now - date;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return mins + " min ago";
    const hrs = Math.floor(mins / 60);
    if (hrs < 24 && now.toDateString() === date.toDateString()) {
      return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    }
    if (hrs < 48) {
      return "Yesterday, " + date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    }
    return date.toLocaleDateString([], { month: "short", day: "numeric" }) +
      ", " + date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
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
    if (loading) {
      btn.innerHTML = "<span>" + escapeHtml(loadingText || "Please wait...") + "</span>";
    } else {
      btn.innerHTML = btn.dataset.originalText;
    }
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function debounce(fn, delay) {
    let t = null;
    return function () {
      const args = arguments;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(null, args), delay);
    };
  }

  function initialsFromNames(names) {
    const parts = String(names || "").split(/&|\band\b|,/i).map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const a = parts[0].charAt(0) || "A";
      const b = parts[1].charAt(0) || "J";
      return (a + " & " + b).toUpperCase();
    }
    const letters = String(names || "").replace(/[^A-Za-z ]/g, " ").trim().split(/\s+/).filter(Boolean);
    if (letters.length >= 2) return (letters[0][0] + " & " + letters[1][0]).toUpperCase();
    return "A & J";
  }

  // --------------------------------------------------
  // DATA LAYER (Firebase or localStorage demo)
  // --------------------------------------------------
  function isFirebaseConfigured() {
    const f = CONFIG.firebase || {};
    return !!(f.apiKey && f.projectId && f.appId);
  }

  function localKey(name) {
    return "anniv_" + name;
  }

  function readLocal(name, fallback) {
    try {
      const raw = localStorage.getItem(localKey(name));
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function writeLocal(name, value) {
    try { localStorage.setItem(localKey(name), JSON.stringify(value)); } catch (e) {}
  }

  function seedLocalDrinksIfNeeded() {
    const existing = readLocal("drinks", null);
    if (Array.isArray(existing) && existing.length > 0) return existing;
    const seeded = DEFAULT_DRINKS.map(d => Object.assign({
      available: 0,
      price: "Complimentary",
      category: "Drink",
      description: "",
      emoji: "🥂"
    }, d));
    writeLocal("drinks", seeded);
    return seeded;
  }

  async function initDataLayer() {
    if (isFirebaseConfigured() && window.firebase) {
      try {
        const app = firebase.apps && firebase.apps.length ? firebase.app() : firebase.initializeApp(CONFIG.firebase);
        state.db = firebase.firestore();
        try { state.storage = firebase.storage(); } catch (e) { state.storage = null; }
        state.firebaseReady = true;
        await seedFirestoreDrinksIfNeeded();
        subscribeDrinks();
        subscribeMemories();
        return;
      } catch (err) {
        console.error("Firebase init failed, falling back to local demo:", err);
        state.firebaseReady = false;
      }
    }
    // Local demo fallback
    state.firebaseReady = false;
    state.drinks = seedLocalDrinksIfNeeded();
    state.memories = readLocal("memories", []);
    renderDrinks();
    renderMemories();
  }

  async function seedFirestoreDrinksIfNeeded() {
    const ref = state.db.collection("drinks");
    const snap = await ref.limit(1).get();
    if (!snap.empty) return;
    const batch = state.db.batch();
    DEFAULT_DRINKS.forEach((d, idx) => {
      const id = d.id || ("drink_" + idx + "_" + Date.now());
      const docRef = ref.doc(id);
      batch.set(docRef, {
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
    if (!state.firebaseReady) return;
    if (state.unsubDrinks) state.unsubDrinks();
    state.unsubDrinks = state.db.collection("drinks")
      .orderBy("sortOrder", "asc")
      .onSnapshot((snap) => {
        const list = [];
        snap.forEach((doc) => list.push(Object.assign({ id: doc.id }, doc.data())));
        state.drinks = list;
        renderDrinks();
        // If an order modal is open, refresh its availability
        if (state.activeDrink) {
          const fresh = state.drinks.find(d => d.id === state.activeDrink.id);
          if (fresh) {
            state.activeDrink = fresh;
            syncOrderModal();
          }
        }
      }, (err) => {
        console.error("Drinks subscription error:", err);
        showToast("Could not load drinks. Please refresh.", "error");
      });
  }

  function subscribeMemories() {
    if (!state.firebaseReady) return;
    if (state.unsubMemories) state.unsubMemories();
    state.unsubMemories = state.db.collection("memories")
      .orderBy("createdAt", "desc")
      .limit(60)
      .onSnapshot((snap) => {
        const list = [];
        snap.forEach((doc) => list.push(Object.assign({ id: doc.id }, doc.data())));
        state.memories = list;
        renderMemories();
      }, (err) => {
        console.error("Memories subscription error:", err);
        // fallback to one-time read if ordering fails (e.g. missing index)
        state.db.collection("memories").get().then((snap) => {
          const list = [];
          snap.forEach((doc) => list.push(Object.assign({ id: doc.id }, doc.data())));
          list.sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt));
          state.memories = list;
          renderMemories();
        }).catch(() => {});
      });
  }

  function getMillis(ts) {
    if (!ts) return 0;
    if (typeof ts === "number") return ts;
    if (ts instanceof Date) return ts.getTime();
    if (ts && typeof ts.toDate === "function") return ts.toDate().getTime();
    if (ts && ts.seconds) return ts.seconds * 1000;
    return 0;
  }
  // --------------------------------------------------
  // RENDER: EVENT / PERSONALIZATION
  // --------------------------------------------------
  function applyEventConfig() {
    const initials = initialsFromNames(EVENT.coupleNames);
    const a = initials.split("&")[0].trim() || "A";
    const b = initials.split("&")[1] ? initials.split("&")[1].trim() : "D";

    const brand = $("brandInitials");
    if (brand) brand.textContent = a + " & " + b;
    const mA = $("monogramA");
    const mB = $("monogramB");
    if (mA) mA.textContent = a.charAt(0);
    if (mB) mB.textContent = b.charAt(0);

    setText("coupleNames", ""); // handled below to keep amp styling
    const coupleEl = $("coupleNames");
    if (coupleEl) {
      const parts = String(EVENT.coupleNames).split(/\s*&\s*|\s+and\s+/i);
      if (parts.length >= 2) {
        coupleEl.innerHTML = escapeHtml(parts[0].trim()) + ' <span class="names-amp">&amp;</span> ' + escapeHtml(parts.slice(1).join(" & ").trim());
      } else {
        coupleEl.textContent = EVENT.coupleNames;
      }
    }

    setText("tagline", EVENT.tagline);
    setText("dateLine", EVENT.dateLine);
    setText("menuCoupleNames", EVENT.coupleNames);
    document.title = EVENT.coupleNames + " — Anniversary Celebration";

    // Meta theme
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", "#f8f1ea");
  }

  function setText(id, value) {
    const el = $(id);
    if (el) el.textContent = value;
  }

  function applyTableUI() {
    const label = state.table === "—" ? "Table —" : "Table " + state.table;
    setText("tablePillText", label);
    setText("tableBadgeValue", label);
    setText("drinksTableLabel", label.toLowerCase() === "table —" ? "your table" : label);
    setText("contactTableLabel", label);
    setText("orderTableLabel", label);
  }

  function applyGuestNameUI() {
    const name = state.guestName || EVENT.defaultGuestName || "Lovely Guest";
    setText("guestNameDisplay", name);
    setText("composerName", name);
    setText("composerInitial", getInitial(name));
    const orderName = $("orderGuestName");
    if (orderName && !orderName.value.trim()) orderName.value = state.guestName || "";
  }

  // --------------------------------------------------
  // NAVIGATION
  // --------------------------------------------------
  function showScreen(name) {
    const screens = $$(".screen");
    screens.forEach(s => {
      const match = s.id === "screen-" + name;
      s.classList.toggle("screen-active", match);
    });
    state.activeScreen = name;
    // Scroll top of main content for a clean transition
    const app = $("app");
    if (app) {
      const top = app.getBoundingClientRect().top + window.scrollY - 90;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
    // Refresh per-screen dynamic bits
    if (name === "drinks") renderDrinks();
  }

  function setupNavigation() {
    document.addEventListener("click", (e) => {
      const go = e.target.closest("[data-go]");
      if (go) {
        const target = go.getAttribute("data-go");
        if (target) showScreen(target);
        return;
      }
    });

    const enterBtn = $("enterCelebrationBtn");
    if (enterBtn) {
      enterBtn.addEventListener("click", () => showScreen("menu"));
    }

    const brand = $("brandHome");
    if (brand) {
      brand.addEventListener("click", () => showScreen("welcome"));
    }
  }

  // --------------------------------------------------
  // NAME MODAL
  // --------------------------------------------------
  function openNameModal() {
    const modal = $("nameModal");
    if (!modal) return;
    const input = $("nameInput");
    if (input) input.value = state.guestName || "";
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    setTimeout(() => { if (input) input.focus(); }, 100);
  }

  function closeNameModal() {
    const modal = $("nameModal");
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    releaseBodyScroll();
  }

  function saveNameFromModal() {
    const input = $("nameInput");
    const val = (input ? input.value : "").trim().slice(0, 40);
    if (!val) {
      showToast("Please enter your name.", "error");
      if (input) input.focus();
      return;
    }
    setGuestName(val);
    applyGuestNameUI();
    closeNameModal();
    showToast("Lovely to have you, " + val.split(/\s+/)[0] + "!", "success");
  }

  function setupNameModal() {
    const editBtn = $("editNameBtn");
    if (editBtn) editBtn.addEventListener("click", openNameModal);
    $("nameModalBackdrop") && $("nameModalBackdrop").addEventListener("click", closeNameModal);
    $("nameModalClose") && $("nameModalClose").addEventListener("click", closeNameModal);
    $("saveNameBtn") && $("saveNameBtn").addEventListener("click", saveNameFromModal);
    const input = $("nameInput");
    if (input) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); saveNameFromModal(); }
      });
    }
  }

  function releaseBodyScroll() {
    // Only release if no other modals are open
    const anyOpen = $$(".modal.is-open").length > 0;
    const lightboxOpen = $("lightbox") && $("lightbox").classList.contains("is-open");
    document.body.style.overflow = (anyOpen || lightboxOpen) ? "hidden" : "";
  }

  // --------------------------------------------------
  // DRINKS RENDERING & FILTERING
  // --------------------------------------------------
  function getFilteredDrinks() {
    const all = Array.isArray(state.drinks) ? state.drinks.slice() : [];
    const filter = state.drinksFilter;
    let list = filter === "all" ? all : all.filter(d => (d.category || "").toLowerCase() === filter.toLowerCase());
    // sort: available first, then by sortOrder/name
    list.sort((a, b) => {
      const aOut = Number(a.available) <= 0 ? 1 : 0;
      const bOut = Number(b.available) <= 0 ? 1 : 0;
      if (aOut !== bOut) return aOut - bOut;
      const sa = Number.isFinite(Number(a.sortOrder)) ? Number(a.sortOrder) : 999;
      const sb = Number.isFinite(Number(b.sortOrder)) ? Number(b.sortOrder) : 999;
      if (sa !== sb) return sa - sb;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
    return list;
  }

  function renderDrinks() {
    const grid = $("drinksGrid");
    const empty = $("drinksEmpty");
    if (!grid) return;

    const list = getFilteredDrinks();
    grid.innerHTML = "";

    if (list.length === 0) {
      if (empty) empty.hidden = false;
      return;
    }
    if (empty) empty.hidden = true;

    list.forEach((drink) => {
      const available = Number(drink.available);
      const isOut = !Number.isFinite(available) || available <= 0;
      const isLow = !isOut && available <= 5;

      const card = document.createElement("article");
      card.className = "drink-card" + (isOut ? " is-unavailable" : "");
      card.innerHTML = `
        <div class="drink-card-top">
          <div class="drink-emoji" aria-hidden="true">${escapeHtml(drink.emoji || "🥂")}</div>
          <span class="drink-category">${escapeHtml(drink.category || "Drink")}</span>
        </div>
        <h3 class="drink-name">${escapeHtml(drink.name || "Drink")}</h3>
        <p class="drink-desc">${escapeHtml(drink.description || "")}</p>
        <div class="drink-footer">
          <div>
            <p class="drink-price">${escapeHtml(drink.price || "Complimentary")}</p>
            <p class="drink-availability ${isOut ? "is-out" : isLow ? "is-low" : ""}">
              ${isOut ? "Sold out" : (isLow ? "Only " + available + " left" : available + " available")}
            </p>
          </div>
          <button class="btn-order" data-drink-id="${escapeHtml(drink.id)}" ${isOut ? "disabled" : ""}>
            ${isOut ? "Unavailable" : "Order"}
          </button>
        </div>
      `;
      grid.appendChild(card);
    });
  }

  function setupDrinkFilters() {
    const wrap = $("drinkFilters");
    if (!wrap) return;
    wrap.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-filter]");
      if (!btn) return;
      const filter = btn.getAttribute("data-filter") || "all";
      state.drinksFilter = filter;
      $$(".pill", wrap).forEach(p => p.classList.toggle("pill-active", p.getAttribute("data-filter") === filter));
      renderDrinks();
    });

    // Delegate order button clicks
    const grid = $("drinksGrid");
    if (grid) {
      grid.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-drink-id]");
        if (!btn || btn.disabled) return;
        const id = btn.getAttribute("data-drink-id");
        const drink = state.drinks.find(d => d.id === id);
        if (drink) openOrderModal(drink);
      });
    }
  }
  // --------------------------------------------------
  // ORDER MODAL & PLACEMENT
  // --------------------------------------------------
  function openOrderModal(drink) {
    state.activeDrink = drink;
    $("orderError").textContent = "";
    setText("orderDrinkEmoji", drink.emoji || "🥂");
    setText("orderDrinkName", drink.name || "Drink");
    setText("orderDrinkMeta", (drink.category || "Drink") + (drink.price ? " · " + drink.price : ""));
    syncOrderModal();

    const nameInput = $("orderGuestName");
    if (nameInput) nameInput.value = state.guestName || nameInput.value || "";
    const note = $("orderNote");
    if (note) note.value = "";
    const qty = $("orderQty");
    if (qty) qty.value = "1";

    const modal = $("orderModal");
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function syncOrderModal() {
    const drink = state.activeDrink;
    if (!drink) return;
    const available = Math.max(0, Number(drink.available) || 0);
    setText("orderDrinkAvail", String(available));
    const qty = $("orderQty");
    if (qty) {
      qty.max = String(Math.max(1, available));
      const current = Number(qty.value) || 1;
      if (available > 0) qty.value = String(clamp(current, 1, available));
      else qty.value = "1";
    }
    const hint = $("qtyHint");
    if (hint) {
      if (available <= 0) hint.textContent = "This drink is currently unavailable.";
      else if (available === 1) hint.textContent = "Only 1 left.";
      else hint.textContent = "You can order up to " + available + ".";
    }
    const placeBtn = $("placeOrderBtn");
    if (placeBtn) placeBtn.disabled = available <= 0;
  }

  function closeOrderModal() {
    const modal = $("orderModal");
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    state.activeDrink = null;
    $("orderError").textContent = "";
    releaseBodyScroll();
  }

  function setupOrderModal() {
    $("orderModalBackdrop") && $("orderModalBackdrop").addEventListener("click", closeOrderModal);
    $("orderModalClose") && $("orderModalClose").addEventListener("click", closeOrderModal);

    $("qtyMinus") && $("qtyMinus").addEventListener("click", () => adjustQty(-1));
    $("qtyPlus") && $("qtyPlus").addEventListener("click", () => adjustQty(1));

    const qty = $("orderQty");
    if (qty) {
      qty.addEventListener("input", () => {
        const drink = state.activeDrink;
        const max = drink ? Math.max(1, Number(drink.available) || 1) : 99;
        let v = parseInt(qty.value, 10);
        if (!Number.isFinite(v) || v < 1) v = 1;
        if (v > max) v = max;
        qty.value = String(v);
      });
    }

    $("placeOrderBtn") && $("placeOrderBtn").addEventListener("click", placeOrder);
  }

  function adjustQty(delta) {
    const qty = $("orderQty");
    if (!qty) return;
    const drink = state.activeDrink;
    const max = drink ? Math.max(1, Number(drink.available) || 1) : 99;
    let v = parseInt(qty.value, 10);
    if (!Number.isFinite(v)) v = 1;
    v = clamp(v + delta, 1, max);
    qty.value = String(v);
  }

  async function placeOrder() {
    const err = $("orderError");
    err.textContent = "";
    const drink = state.activeDrink;
    if (!drink) { err.textContent = "No drink selected."; return; }

    const name = ($("orderGuestName").value || "").trim().slice(0, 40);
    const note = ($("orderNote").value || "").trim().slice(0, 100);
    const qty = clamp(parseInt($("orderQty").value, 10) || 1, 1, 99);
    const available = Number(drink.available) || 0;

    if (!name) { err.textContent = "Please enter your name so we know who the order is for."; $("orderGuestName").focus(); return; }
    if (available <= 0) { err.textContent = "Sorry, this drink is no longer available."; return; }
    if (qty > available) { err.textContent = "Only " + available + " left. Please reduce the quantity."; return; }

    // Save guest name for convenience
    setGuestName(name);
    applyGuestNameUI();

    const placeBtn = $("placeOrderBtn");
    setButtonLoading(placeBtn, true, "Placing order...");

    try {
      if (state.firebaseReady) {
        await placeOrderFirebase(drink, { name, note, qty });
      } else {
        await placeOrderLocal(drink, { name, note, qty });
      }
      closeOrderModal();
      showToast("Your order has been placed! We'll bring it to " + (state.table === "—" ? "your table" : "Table " + state.table) + ".", "success");
    } catch (e) {
      console.error("Order failed:", e);
      const msg = (e && e.message) ? e.message : "Could not place the order. Please try again.";
      err.textContent = msg;
      showToast(msg, "error");
    } finally {
      setButtonLoading(placeBtn, false);
    }
  }

  async function placeOrderFirebase(drink, details) {
    const drinkRef = state.db.collection("drinks").doc(drink.id);
    const orderRef = state.db.collection("orders").doc();

    await state.db.runTransaction(async (tx) => {
      const snap = await tx.get(drinkRef);
      if (!snap.exists) throw new Error("This drink is no longer available.");
      const data = snap.data() || {};
      const available = Number(data.available) || 0;
      if (available < details.qty) {
        throw new Error("Only " + available + " left. Please adjust your quantity.");
      }
      tx.update(drinkRef, {
        available: available - details.qty
      });
      tx.set(orderRef, {
        drinkId: drink.id,
        drinkName: data.name || drink.name || "Drink",
        drinkEmoji: data.emoji || drink.emoji || "🥂",
        category: data.category || drink.category || "",
        quantity: details.qty,
        guestName: details.name,
        note: details.note || "",
        table: state.table,
        status: "new",
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
  }

  async function placeOrderLocal(drink, details) {
    // Simulate small delay
    await new Promise(r => setTimeout(r, 300));
    const drinks = readLocal("drinks", []);
    const idx = drinks.findIndex(d => d.id === drink.id);
    if (idx === -1) throw new Error("This drink is no longer available.");
    const available = Number(drinks[idx].available) || 0;
    if (available < details.qty) throw new Error("Only " + available + " left. Please adjust your quantity.");
    drinks[idx].available = available - details.qty;
    writeLocal("drinks", drinks);

    const orders = readLocal("orders", []);
    orders.unshift({
      id: uid("order"),
      drinkId: drink.id,
      drinkName: drink.name,
      drinkEmoji: drink.emoji || "🥂",
      category: drink.category || "",
      quantity: details.qty,
      guestName: details.name,
      note: details.note || "",
      table: state.table,
      status: "new",
      createdAt: Date.now()
    });
    writeLocal("orders", orders);

    state.drinks = drinks;
    renderDrinks();
  }
  // --------------------------------------------------
  // MEMORIES / PHOTO LIBRARY
  // --------------------------------------------------
  function setupMemories() {
    const caption = $("memoryCaption");
    const count = $("captionCount");
    if (caption && count) {
      const update = () => { count.textContent = String(caption.value.length); };
      caption.addEventListener("input", update);
      update();
    }

    const fileInput = $("memoryPhotoInput");
    if (fileInput) fileInput.addEventListener("change", handlePhotoSelection);

    const removeBtn = $("removePhotoBtn");
    if (removeBtn) removeBtn.addEventListener("click", clearSelectedPhoto);

    const postBtn = $("postMemoryBtn");
    if (postBtn) postBtn.addEventListener("click", postMemory);
  }

  function handlePhotoSelection(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    if (!file.type || !file.type.startsWith("image/")) {
      showToast("Please choose an image file.", "error");
      e.target.value = "";
      return;
    }
    const maxBytes = 6 * 1024 * 1024;
    if (file.size > maxBytes) {
      showToast("Please choose a photo under 6MB.", "error");
      e.target.value = "";
      return;
    }

    state.selectedPhotoFile = file;
    const reader = new FileReader();
    reader.onload = function (ev) {
      state.selectedPhotoDataUrl = ev.target.result;
      const preview = $("photoPreview");
      const wrap = $("photoPreviewWrap");
      if (preview) preview.src = state.selectedPhotoDataUrl;
      if (wrap) wrap.hidden = false;
      const note = $("photoPickerNote");
      if (note) note.textContent = file.name;
    };
    reader.readAsDataURL(file);
  }

  function clearSelectedPhoto() {
    state.selectedPhotoFile = null;
    state.selectedPhotoDataUrl = null;
    const input = $("memoryPhotoInput");
    if (input) input.value = "";
    const preview = $("photoPreview");
    const wrap = $("photoPreviewWrap");
    if (preview) preview.src = "";
    if (wrap) wrap.hidden = true;
    const note = $("photoPickerNote");
    if (note) note.textContent = "Optional — JPG/PNG, up to 6MB";
  }

  async function postMemory() {
    const captionEl = $("memoryCaption");
    const caption = (captionEl ? captionEl.value : "").trim().slice(0, 280);
    const name = (state.guestName || "").trim() || EVENT.defaultGuestName || "Lovely Guest";
    const file = state.selectedPhotoFile;
    const dataUrl = state.selectedPhotoDataUrl;

    if (!caption && !file) {
      showToast("Please add a message or a photo to share.", "error");
      return;
    }

    // Make sure we have a name
    if (!state.guestName) {
      // Use a gentle prompt
      openNameModal();
      showToast("Please add your name before posting.", "error");
      return;
    }

    const btn = $("postMemoryBtn");
    setButtonLoading(btn, true, "Sharing...");

    try {
      if (state.firebaseReady) {
        await postMemoryFirebase({ caption, name, file });
      } else {
        await postMemoryLocal({ caption, name, dataUrl });
      }

      // Reset composer
      if (captionEl) captionEl.value = "";
      const count = $("captionCount");
      if (count) count.textContent = "0";
      clearSelectedPhoto();

      showToast("Your memory has been shared. Thank you!", "success");
    } catch (e) {
      console.error("Post memory failed:", e);
      showToast("Could not share your memory. Please try again.", "error");
    } finally {
      setButtonLoading(btn, false);
    }
  }

  async function postMemoryFirebase({ caption, name, file }) {
    let photoURL = "";
    let photoPath = "";

    if (file && state.storage) {
      const safeName = (file.name || "photo").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 60);
      photoPath = "memories/" + Date.now() + "_" + Math.random().toString(36).slice(2, 8) + "_" + safeName;
      const storageRef = state.storage.ref().child(photoPath);
      const metadata = { contentType: file.type || "image/jpeg" };
      await storageRef.put(file, metadata);
      photoURL = await storageRef.getDownloadURL();
    } else if (file && !state.storage) {
      // If Storage isn't enabled, fall back to storing nothing for photo but keep message
      // (or we could store a data URL, but Firestore has size limits)
      throw new Error("Photo upload is not available (Storage not configured). You can still post a message.");
    }

    await state.db.collection("memories").add({
      guestName: name,
      caption: caption || "",
      photoURL: photoURL,
      photoPath: photoPath,
      table: state.table,
      hidden: false,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  }

  async function postMemoryLocal({ caption, name, dataUrl }) {
    await new Promise(r => setTimeout(r, 250));
    const memories = readLocal("memories", []);
    memories.unshift({
      id: uid("mem"),
      guestName: name,
      caption: caption || "",
      photoURL: dataUrl || "",
      photoPath: "",
      table: state.table,
      hidden: false,
      createdAt: Date.now()
    });
    // Keep local storage small (drop oldest if too many or very large)
    const trimmed = memories.slice(0, 40);
    writeLocal("memories", trimmed);
    state.memories = trimmed;
    renderMemories();
  }

  function renderMemories() {
    const grid = $("memoriesGrid");
    const empty = $("memoriesEmpty");
    const countEl = $("memoriesCount");
    if (!grid) return;

    // Show only non-hidden memories to guests
    const list = (Array.isArray(state.memories) ? state.memories : []).filter(m => !m.hidden);
    grid.innerHTML = "";

    if (countEl) {
      countEl.textContent = list.length + (list.length === 1 ? " memory shared" : " memories shared");
    }

    if (list.length === 0) {
      if (empty) empty.hidden = false;
      return;
    }
    if (empty) empty.hidden = true;

    list.forEach((m) => {
      const card = document.createElement("article");
      card.className = "memory-card";

      const hasPhoto = !!m.photoURL;
      const caption = (m.caption || "").trim();
      const captionHtml = caption
        ? '<p class="memory-caption">' + escapeHtml(caption) + '</p>'
        : '<p class="memory-caption is-empty">Shared a photo</p>';

      const photoHtml = hasPhoto
        ? '<div class="memory-photo-wrap"><img class="memory-photo" src="' + escapeHtml(m.photoURL) + '" alt="Memory shared by ' + escapeHtml(m.guestName || "guest") + '" loading="lazy" data-full="' + escapeHtml(m.photoURL) + '" data-caption="' + escapeHtml(caption) + '" /></div>'
        : '<div class="memory-photo-wrap"><div class="memory-photo-fallback"><span>“' + escapeHtml(caption ? caption.slice(0, 60) + (caption.length > 60 ? "…" : "") : "A lovely moment") + '”</span></div></div>';

      const tableLabel = m.table && m.table !== "—" ? "Table " + escapeHtml(m.table) : "A guest";

      card.innerHTML = `
        ${photoHtml}
        <div class="memory-body">
          <div class="memory-meta">
            <span class="memory-author">${escapeHtml(m.guestName || "Guest")}</span>
            <span class="memory-time">${escapeHtml(formatTime(m.createdAt))}</span>
          </div>
          ${captionHtml}
          <div class="memory-footer">
            <span>${tableLabel}</span>
            <span aria-hidden="true">♥</span>
          </div>
        </div>
      `;
      grid.appendChild(card);
    });
  }
  // --------------------------------------------------
  // LIGHTBOX
  // --------------------------------------------------
  function setupLightbox() {
    const grid = $("memoriesGrid");
    if (grid) {
      grid.addEventListener("click", (e) => {
        const img = e.target.closest(".memory-photo");
        if (!img) return;
        const src = img.getAttribute("data-full") || img.getAttribute("src");
        const caption = img.getAttribute("data-caption") || "";
        openLightbox(src, caption);
      });
    }
    $("lightboxClose") && $("lightboxClose").addEventListener("click", closeLightbox);
    $("lightbox") && $("lightbox").addEventListener("click", (e) => {
      if (e.target === $("lightbox")) closeLightbox();
    });
  }

  function openLightbox(src, caption) {
    const lb = $("lightbox");
    const img = $("lightboxImg");
    const cap = $("lightboxCaption");
    if (!lb || !img) return;
    img.src = src;
    img.alt = caption ? "Memory photo: " + caption : "Memory photo";
    if (cap) cap.textContent = caption || "";
    lb.classList.add("is-open");
    lb.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function closeLightbox() {
    const lb = $("lightbox");
    const img = $("lightboxImg");
    if (!lb) return;
    lb.classList.remove("is-open");
    lb.setAttribute("aria-hidden", "true");
    if (img) img.src = "";
    releaseBodyScroll();
  }

  // --------------------------------------------------
  // CONTACT
  // --------------------------------------------------
  function setupContact() {
    const wa = $("whatsappBtn");
    const call = $("callBtn");
    const fallback = $("contactFallback");

    const tableLabel = state.table === "—" ? "a guest table" : "Table " + state.table;
    const message = "Hello! This is " + (state.guestName || "a guest") + " from " + tableLabel +
      " at " + (EVENT.coupleNames || "the anniversary celebration") + ". I need some assistance, please.";
    const encoded = encodeURIComponent(message);

    let hasContact = false;

    if (wa) {
      const num = (EVENT.whatsappNumber || "").replace(/[^\d]/g, "");
      if (num) {
        wa.href = "https://wa.me/" + num + "?text=" + encoded;
        wa.classList.remove("is-disabled");
        hasContact = true;
      } else {
        wa.href = "#";
        wa.classList.add("is-disabled");
        wa.addEventListener("click", (e) => {
          if (wa.classList.contains("is-disabled")) {
            e.preventDefault();
            showToast("WhatsApp number hasn't been set up yet.", "error");
          }
        });
      }
    }

    if (call) {
      const phone = (EVENT.phoneNumber || "").trim();
      if (phone) {
        const tel = phone.replace(/[^\d+]/g, "");
        call.href = "tel:" + tel;
        call.classList.remove("is-disabled");
        hasContact = true;
      } else {
        call.href = "#";
        call.classList.add("is-disabled");
        call.addEventListener("click", (e) => {
          if (call.classList.contains("is-disabled")) {
            e.preventDefault();
            showToast("Phone number hasn't been set up yet.", "error");
          }
        });
      }
    }

    if (fallback) {
      fallback.hidden = hasContact;
    }
  }

  // --------------------------------------------------
  // GLOBAL ESC KEY / MODAL BEHAVIOR
  // --------------------------------------------------
  function setupGlobalHandlers() {
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if ($("lightbox") && $("lightbox").classList.contains("is-open")) { closeLightbox(); return; }
        if ($("orderModal") && $("orderModal").classList.contains("is-open")) { closeOrderModal(); return; }
        if ($("nameModal") && $("nameModal").classList.contains("is-open")) { closeNameModal(); return; }
      }
    });
  }

  // --------------------------------------------------
  // INIT
  // --------------------------------------------------
  async function init() {
    state.table = getTableFromUrl();
    state.guestName = getGuestName();

    applyEventConfig();
    applyTableUI();
    applyGuestNameUI();
    setupNavigation();
    setupNameModal();
    setupDrinkFilters();
    setupOrderModal();
    setupMemories();
    setupLightbox();
    setupContact();
    setupGlobalHandlers();

    // Load data (firebase or local)
    await initDataLayer();

    // If no name is set, gently prompt after the welcome screen has painted
    // (but don't block the welcome view)
    // We do nothing intrusive here; the name is asked when posting or can be edited.
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();
