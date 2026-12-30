/**
 * Anniversary Celebration - Guest App
 * ------------------------------------
 * Self-contained celebration app: guests take photos or leave a wish (caption optional),
 * saved locally for the hosts and sent to them on WhatsApp. Everything is posted
 * together the next morning. Optional home-screen install (PWA).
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
    adminPin: "2468"
  }, CONFIG.event || {});

  const state = {
    guestName: "",
    tipNetwork: "vodacom",
    memories: [],
    activeScreen: "welcome",
    selectedPhotoFile: null,
    selectedPhotoDataUrl: null,
    deferredInstallPrompt: null,
    installed: false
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
    return n ? n.charAt(0).toUpperCase() : "Y";
  }

  function formatTime(ts) {
    if (!ts) return "Just now";
    const date = typeof ts === "number" ? new Date(ts) : (ts instanceof Date ? ts : null);
    if (!date || isNaN(date.getTime())) return "Just now";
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
    btn.innerHTML = loading
      ? "<span>" + escapeHtml(loadingText || "Please wait...") + "</span>"
      : btn.dataset.originalText;
  }

  function initialsFromNames(names) {
    const parts = String(names || "").split(/&|\band\b|,/i).map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2) return (parts[0].charAt(0) + " & " + parts[1].charAt(0)).toUpperCase();
    const letters = String(names || "").replace(/[^A-Za-z ]/g, " ").trim().split(/\s+/).filter(Boolean);
    if (letters.length >= 2) return (letters[0][0] + " & " + letters[1][0]).toUpperCase();
    return "A & J";
  }

  function setText(id, value) {
    const el = $(id);
    if (el) el.textContent = value;
  }

  // --------------------------------------------------
  // LOCAL DATA LAYER (no cloud database needed)
  // --------------------------------------------------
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
    try {
      localStorage.setItem(localKey(name), JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function initDataLayer() {
    const list = readLocal("memories", []);
    state.memories = Array.isArray(list) ? list : [];
    renderMemories();
  }

  // --------------------------------------------------
  // RENDER: EVENT / PERSONALIZATION
  // --------------------------------------------------
  function applyEventConfig() {
    const initials = initialsFromNames(EVENT.coupleNames);
    const a = initials.split("&")[0].trim() || "A";
    const b = initials.split("&")[1] ? initials.split("&")[1].trim() : "J";

    const brand = $("brandInitials");
    if (brand) brand.textContent = a + " & " + b;
    const mA = $("monogramA");
    const mB = $("monogramB");
    if (mA) mA.textContent = a.charAt(0);
    if (mB) mB.textContent = b.charAt(0);

    setText("coupleNames", "");
    const coupleEl = $("coupleNames");
    if (coupleEl) {
      const parts = String(EVENT.coupleNames).split(/\s*&\s*|\s+and\s+/i);
      if (parts.length >= 2) {
        coupleEl.innerHTML = escapeHtml(parts[0].trim()) + ' <span class="names-amp">&amp;</span> ' +
          escapeHtml(parts.slice(1).join(" & ").trim());
      } else {
        coupleEl.textContent = EVENT.coupleNames;
      }
    }

    setText("tagline", EVENT.tagline);
    setText("dateLine", EVENT.dateLine);
    setText("menuCoupleNames", EVENT.coupleNames);
    document.title = EVENT.coupleNames + " — Anniversary Celebration";

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", "#f8f1ea");
    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) appleTitle.setAttribute("content", initials + " 20th");
  }

  function applyGuestNameUI() {
    const name = (state.guestName || "").trim();
    setText("guestNameDisplay", name || "dear guest");
    setText("composerName", name || "You");
    setText("composerInitial", name ? getInitial(name) : "Y");
  }

  // --------------------------------------------------
  // NAVIGATION
  // --------------------------------------------------
  function showScreen(name) {
    $$(".screen").forEach(s => {
      s.classList.toggle("screen-active", s.id === "screen-" + name);
    });
    state.activeScreen = name;
    const app = $("app");
    if (app) {
      const top = app.getBoundingClientRect().top + window.scrollY - 90;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
  }

  function setupNavigation() {
    document.addEventListener("click", (e) => {
      const go = e.target.closest("[data-go]");
      if (go) {
        const target = go.getAttribute("data-go");
        if (target) showScreen(target);
      }
    });
    const enterBtn = $("enterCelebrationBtn");
    if (enterBtn) enterBtn.addEventListener("click", () => showScreen("menu"));
    const brand = $("brandHome");
    if (brand) brand.addEventListener("click", () => showScreen("welcome"));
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
    updateWhatsAppLinks();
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
    const anyOpen = $$(".modal.is-open").length > 0;
    const lightboxOpen = $("lightbox") && $("lightbox").classList.contains("is-open");
    document.body.style.overflow = (anyOpen || lightboxOpen) ? "hidden" : "";
  }

  // --------------------------------------------------
  // MEMORIES / CAMERA
  // --------------------------------------------------
  function setupMemories() {
    const caption = $("memoryCaption");
    const count = $("captionCount");
    if (caption && count) {
      const update = () => { count.textContent = String(caption.value.length); };
      caption.addEventListener("input", update);
      update();
    }

    ["memoryPhotoInput", "memoryGalleryInput"].forEach((id) => {
      const input = $(id);
      if (input) input.addEventListener("change", handlePhotoSelection);
    });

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
      setText("photoPickerNote", "Photo ready: " + (file.name || "camera photo"));
    };
    reader.readAsDataURL(file);
  }

  function clearSelectedPhoto() {
    state.selectedPhotoFile = null;
    state.selectedPhotoDataUrl = null;
    ["memoryPhotoInput", "memoryGalleryInput"].forEach((id) => {
      const input = $(id);
      if (input) input.value = "";
    });
    const preview = $("photoPreview");
    const wrap = $("photoPreviewWrap");
    if (preview) preview.src = "";
    if (wrap) wrap.hidden = true;
    setText("photoPickerNote", "Camera or gallery · JPG/PNG, up to 6MB");
  }

  // Compress photo to a small JPEG data URL so many photos fit in browser storage.
  function compressPhoto(file, maxSide, quality) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const src = reader.result;
        const img = new Image();
        img.onload = () => {
          try {
            const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
            const w = Math.max(1, Math.round((img.width || 1) * scale));
            const h = Math.max(1, Math.round((img.height || 1) * scale));
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL("image/jpeg", quality));
          } catch (e) {
            reject(e);
          }
        };
        img.onerror = () => reject(new Error("Could not process the photo."));
        img.src = src;
      };
      reader.onerror = () => reject(new Error("Could not read the photo."));
      reader.readAsDataURL(file);
    });
  }

  async function postMemory() {
    const captionEl = $("memoryCaption");
    const caption = (captionEl ? captionEl.value : "").trim().slice(0, 280);
    const name = (state.guestName || "").trim();
    const file = state.selectedPhotoFile;

    // Caption is optional, photo is optional, but at least one of the two is needed
    if (!caption && !file) {
      showToast("Take a photo or write a short message to save.", "error");
      return;
    }

    if (!name) {
      openNameModal();
      showToast("Please enter your name first so the hosts know who shared it.", "error");
      return;
    }

    const btn = $("postMemoryBtn");
    setButtonLoading(btn, true, "Saving...");

    try {
      let photoDataUrl = "";
      if (file) {
        photoDataUrl = await compressPhoto(file, 1100, 0.72);
      }

      const memories = readLocal("memories", []);
      if (!Array.isArray(memories)) memories.length = 0;
      memories.unshift({
        id: uid("mem"),
        guestName: name,
        caption: caption,
        photoURL: photoDataUrl,
        hidden: false,
        createdAt: Date.now()
      });

      // Try progressively smaller photo if the browser storage quota is tight
      let saved = writeLocal("memories", memories);
      if (!saved && photoDataUrl) {
        memories[0].photoURL = await compressPhoto(file, 700, 0.55);
        saved = writeLocal("memories", memories);
      }
      if (!saved) {
        memories[0].photoURL = "";
        saved = writeLocal("memories", memories);
        if (!saved) throw new Error("This phone's storage is full. Please free up some space and try again.");
        showToast("Saved your message, but this phone couldn't store the photo — try sending the photo to the hosts on WhatsApp.", "error");
      }

      state.memories = memories;
      renderMemories();

      if (captionEl) captionEl.value = "";
      setText("captionCount", "0");
      clearSelectedPhoto();

      const savedCard = $("postSavedCard");
      if (savedCard) savedCard.hidden = false;
      updateWhatsAppLinks();
      showToast("Saved for the hosts! All memories will be posted together tomorrow morning.", "success");
    } catch (e) {
      console.error("Save memory failed:", e);
      showToast(e && e.message ? e.message : "Could not save your memory. Please try again.", "error");
    } finally {
      setButtonLoading(btn, false);
    }
  }

  function renderMemories() {
    const grid = $("memoriesGrid");
    const empty = $("memoriesEmpty");
    const countEl = $("memoriesCount");
    if (!grid) return;

    const list = (Array.isArray(state.memories) ? state.memories : []).filter(m => !m.hidden);
    grid.innerHTML = "";

    if (countEl) {
      countEl.textContent = list.length + (list.length === 1 ? " saved moment" : " saved moments");
    }

    if (list.length === 0) {
      if (empty) empty.hidden = false;
      const card = $("postSavedCard");
      if (card) card.hidden = true;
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
        : '<p class="memory-caption is-empty">Photo only — no caption</p>';

      const photoHtml = hasPhoto
        ? '<div class="memory-photo-wrap"><img class="memory-photo" src="' + escapeHtml(m.photoURL) + '" alt="Memory by ' + escapeHtml(m.guestName || "guest") + '" loading="lazy" data-full="' + escapeHtml(m.photoURL) + '" data-caption="' + escapeHtml(caption) + '" /></div>'
        : '<div class="memory-photo-wrap"><div class="memory-photo-fallback"><span>“' + escapeHtml(caption.slice(0, 60) + (caption.length > 60 ? "…" : "")) + '”</span></div></div>';

      card.innerHTML = `
        ${photoHtml}
        <div class="memory-body">
          <div class="memory-meta">
            <span class="memory-author">${escapeHtml(m.guestName || "Guest")}</span>
            <span class="memory-time">${escapeHtml(formatTime(m.createdAt))}</span>
          </div>
          ${captionHtml}
          <div class="memory-footer">
            <span>Saved for tomorrow's gallery</span>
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
        openLightbox(img.getAttribute("data-full") || img.getAttribute("src"), img.getAttribute("data-caption") || "");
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
  // WHATSAPP HELP + SEND MOMENTS TO HOSTS
  // --------------------------------------------------
  function whatsappUrl(message) {
    const num = (EVENT.whatsappNumber || "").replace(/[^\d]/g, "");
    if (!num) return "";
    return "https://wa.me/" + num + "?text=" + encodeURIComponent(message);
  }

  function updateWhatsAppLinks() {
    const guest = (state.guestName || "").trim();
    const who = guest ? " This is " + guest + "." : "";

    // General help link on memories screen
    const help = $("helpWhatsappBtn");
    if (help) {
      const url = whatsappUrl("Hello!" + who + " I need a little help with the " + (EVENT.coupleNames || "anniversary") + " website.");
      if (url) { help.href = url; help.classList.remove("is-disabled"); }
      else { help.href = "#"; help.classList.add("is-disabled"); }
    }

    // "Send my moments to the hosts" link (shown after posting)
    const send = $("sendMomentsBtn");
    if (send) {
      const saved = (Array.isArray(state.memories) ? state.memories : []).filter(m => !m.hidden);
      const photos = saved.filter(m => m.photoURL).length;
      let msg = "Hello!" + who + " Here are my " + (EVENT.coupleNames || "anniversary") + " moments for tomorrow morning's gallery:\n";
      saved.slice(0, 12).forEach((m, i) => {
        msg += (i + 1) + ". " + ((m.caption || "").trim() || "📷 photo") + "\n";
      });
      if (photos > 0) msg += "\nI have " + photos + " photo(s) — I'll attach them in this chat.";
      const url = whatsappUrl(msg);
      if (url) { send.href = url; send.classList.remove("is-disabled"); }
      else { send.href = "#"; send.classList.add("is-disabled"); }
    }
  }

  // --------------------------------------------------
  // TIP THE HOST (Tanzania mobile money / mobile banking)
  // --------------------------------------------------
  const TIP_METHODS = {
    vodacom: {
      label: "Vodacom M-Pesa",
      defaultUssd: "*150*00#",
      steps: "Dial *150*00#, choose Send Money, enter the host's number and your amount."
    },
    airtel: {
      label: "Airtel Money",
      defaultUssd: "*150*60#",
      steps: "Dial *150*60#, choose Send Money, enter the host's number and your amount."
    },
    yas: {
      label: "Yas Pesa",
      defaultUssd: "*150*01#",
      steps: "Dial *150*01# (Yas / Tigo Pesa), choose Send Money, enter the host's number and your amount."
    },
    halopesa: {
      label: "HaloPesa",
      defaultUssd: "*150*88#",
      steps: "Dial *150*88#, choose Send Money, enter the host's number and your amount."
    },
    azampesa: {
      label: "AzamPesa",
      defaultUssd: "*150*50#",
      steps: "Dial *150*50#, choose Send Money, enter the host's number and your amount."
    },
    bank: {
      label: "Mobile banking / other app",
      defaultUssd: "",
      steps: "Open your banking app (NMB, CRDB, NBC, ABC, etc.) or any other money app you use, choose Send Money / Transfer, and enter the host's number and your amount."
    }
  };

  function getTipRecipient(network) {
    const numbers = (CONFIG.event && CONFIG.event.mobileMoneyNumbers) || {};
    return String(numbers[network] || EVENT.tipNumber || EVENT.phoneNumber || "").trim();
  }

  function getTipUssd(network) {
    const overrides = (CONFIG.event && CONFIG.event.mobileMoneyUssd) || {};
    return String(overrides[network] || TIP_METHODS[network].defaultUssd || "").trim();
  }

  function formatTzs(amount) {
    const n = Number(amount);
    if (!isFinite(n) || n <= 0) return "";
    return n.toLocaleString("en-TZ", { maximumFractionDigits: 0 });
  }

  function getTipAmount() {
    const input = $("tipAmount");
    const n = Number(input ? String(input.value).trim() : 0);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function updateTipWhatsAppLink() {
    const wa = $("whatsappBtn");
    if (!wa) return;
    const method = TIP_METHODS[state.tipNetwork] || TIP_METHODS.vodacom;
    const amount = getTipAmount();
    const recipient = getTipRecipient(state.tipNetwork);
    const guest = (state.guestName || "").trim();
    let message = "Hello!" + (guest ? " This is " + guest + "." : "") +
      " Wishing " + (EVENT.coupleNames || "you") + " a wonderful anniversary!";
    if (amount) message += " I've sent (or am sending) a tip of TZS " + formatTzs(amount) + " via " + method.label + ".";
    else message += " I'd love to send a little tip with love.";
    if (recipient) message += " Sent to " + recipient + ".";

    const url = whatsappUrl(message);
    if (url) {
      wa.href = url;
      wa.classList.remove("is-disabled");
    } else {
      wa.href = "#";
      wa.classList.add("is-disabled");
    }
  }

  function renderTipDetails() {
    const method = TIP_METHODS[state.tipNetwork] || TIP_METHODS.vodacom;
    const amount = getTipAmount();
    const recipient = getTipRecipient(state.tipNetwork);
    const ussd = getTipUssd(state.tipNetwork);

    setText("tipMethodTitle", method.label);
    setText("tipMethodText", method.steps);
    setText("tipRecipientNumber", recipient || "Not set yet (ask the host)");

    const summary = $("tipSummary");
    if (summary) {
      summary.textContent = amount
        ? "Your tip: TZS " + formatTzs(amount) + " via " + method.label
        : "Enter any amount above to see your payment details.";
    }

    const block = $("tipCopyBlock");
    if (block) {
      if (amount) {
        const lines = [
          (EVENT.coupleNames || "Anniversary") + " — Tip details",
          "Network / app: " + method.label,
          "Amount: TZS " + formatTzs(amount)
        ];
        if (recipient) lines.push("Send to: " + recipient);
        if (ussd) lines.push("USSD: " + ussd);
        lines.push(method.steps);
        block.textContent = lines.join("\n");
        block.hidden = false;
      } else {
        block.textContent = "";
        block.hidden = true;
      }
    }

    const ussdBtn = $("tipUssdBtn");
    if (ussdBtn) {
      if (ussd) {
        ussdBtn.hidden = false;
        ussdBtn.href = "tel:" + ussd.replace(/\*/g, "%2A").replace(/#/g, "%23");
        setText("tipUssdLabel", "Dial " + ussd);
      } else {
        ussdBtn.hidden = true;
      }
    }

    updateTipWhatsAppLink();
  }

  async function copyTipDetails() {
    const amount = getTipAmount();
    if (!amount) {
      showToast("Please enter your tip amount first.", "error");
      const input = $("tipAmount");
      if (input) input.focus();
      return;
    }
    const method = TIP_METHODS[state.tipNetwork] || TIP_METHODS.vodacom;
    const recipient = getTipRecipient(state.tipNetwork);
    const ussd = getTipUssd(state.tipNetwork);
    const lines = [
      (EVENT.coupleNames || "Anniversary") + " — Tip details",
      "Network / app: " + method.label,
      "Amount: TZS " + formatTzs(amount)
    ];
    if (recipient) lines.push("Send to: " + recipient);
    if (ussd) lines.push("USSD: " + ussd);
    lines.push(method.steps);
    const text = lines.join("\n");

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        area.remove();
      }
      showToast("Payment details copied. Paste them into your mobile money app.", "success");
    } catch (e) {
      console.warn("Copy failed:", e);
      showToast("Could not copy automatically — you can select and copy the details shown.", "error");
    }
  }

  function setupContact() {
    const amountInput = $("tipAmount");
    if (amountInput) amountInput.addEventListener("input", renderTipDetails);

    const chips = $("tipQuickAmounts");
    if (chips) {
      chips.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-amount]");
        if (!chip || !amountInput) return;
        amountInput.value = chip.getAttribute("data-amount");
        $$(".tip-chip", chips).forEach(c => c.classList.toggle("is-selected", c === chip));
        renderTipDetails();
      });
    }

    const networks = $("tipNetworks");
    if (networks) {
      networks.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-network]");
        if (!btn) return;
        const net = btn.getAttribute("data-network");
        if (!TIP_METHODS[net]) return;
        state.tipNetwork = net;
        $$(".tip-network", networks).forEach(b => b.classList.toggle("is-selected", b === btn));
        renderTipDetails();
      });
    }

    const copyBtn = $("tipCopyBtn");
    if (copyBtn) copyBtn.addEventListener("click", copyTipDetails);

    const call = $("callBtn");
    if (call) {
      const phone = (EVENT.phoneNumber || "").trim();
      if (phone) {
        call.href = "tel:" + phone.replace(/[^\d+]/g, "");
        call.classList.remove("is-disabled");
      } else {
        call.href = "#";
        call.classList.add("is-disabled");
      }
    }

    const hasContact = !!((EVENT.whatsappNumber || "").replace(/[^\d]/g, "") ||
      (EVENT.phoneNumber || "").trim() || getTipRecipient(state.tipNetwork));
    const fallback = $("contactFallback");
    if (fallback) fallback.hidden = hasContact;

    $$(".contact-btn.is-disabled, .btn-primary.is-disabled").forEach((el) => {
      if (el.dataset.disabledBound) return;
      el.dataset.disabledBound = "1";
      el.addEventListener("click", (e) => {
        if (el.classList.contains("is-disabled")) {
          e.preventDefault();
          showToast("This number hasn't been set up yet by the host.", "error");
        }
      });
    });

    renderTipDetails();
    updateWhatsAppLinks();
  }

  // --------------------------------------------------
  // INSTALL / SAVE TO HOME SCREEN (PWA)
  // --------------------------------------------------
  function isStandalone() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true;
  }

  function isIos() {
    return /iP(hone|ad|od)/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function updateInstallButtons() {
    const show = !state.installed && !isStandalone();
    const topBtn = $("installAppBtn");
    const menuBtn = $("menuInstallBtn");
    const postBtn = $("postInstallBtn");
    if (topBtn) topBtn.hidden = !show;
    if (menuBtn) menuBtn.hidden = !show;
    if (postBtn) postBtn.hidden = !show;
  }

  function openInstallModal() {
    const modal = $("installModal");
    if (!modal) return;
    const canPrompt = !!state.deferredInstallPrompt;
    const nowBtn = $("installNowBtn");
    if (nowBtn) nowBtn.hidden = !canPrompt;
    const iosSteps = $("installStepsIos");
    const androidSteps = $("installStepsAndroid");
    if (iosSteps) iosSteps.hidden = !(isIos() || !canPrompt);
    if (androidSteps) androidSteps.hidden = isIos() || canPrompt;
    const lead = $("installModalLead");
    if (lead) {
      lead.textContent = canPrompt
        ? "Tap below to add " + (EVENT.coupleNames || "this app") + " to your phone. No app store needed."
        : "Optional: add this app to your phone so you can open the full memory collection tomorrow morning — no app store needed.";
    }
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function closeInstallModal() {
    const modal = $("installModal");
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    releaseBodyScroll();
  }

  async function triggerNativeInstall() {
    const promptEvent = state.deferredInstallPrompt;
    if (!promptEvent) { openInstallModal(); return; }
    closeInstallModal();
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === "accepted") {
        state.installed = true;
        state.deferredInstallPrompt = null;
        updateInstallButtons();
        showToast("App added to your home screen!", "success");
      }
    } catch (e) {
      console.warn("Install prompt failed:", e);
      showToast("Use your browser menu to add this app to your home screen.", "error");
    }
  }

  function setupInstall() {
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      updateInstallButtons();
    });
    window.addEventListener("appinstalled", () => {
      state.installed = true;
      state.deferredInstallPrompt = null;
      updateInstallButtons();
    });

    const topBtn = $("installAppBtn");
    const menuBtn = $("menuInstallBtn");
    const postBtn = $("postInstallBtn");
    if (topBtn) topBtn.addEventListener("click", () => {
      if (state.deferredInstallPrompt) triggerNativeInstall();
      else openInstallModal();
    });
    if (menuBtn) menuBtn.addEventListener("click", openInstallModal);
    if (postBtn) postBtn.addEventListener("click", () => {
      if (state.deferredInstallPrompt) triggerNativeInstall();
      else openInstallModal();
    });

    const nowBtn = $("installNowBtn");
    if (nowBtn) nowBtn.addEventListener("click", triggerNativeInstall);
    $("installModalBackdrop") && $("installModalBackdrop").addEventListener("click", closeInstallModal);
    $("installModalClose") && $("installModalClose").addEventListener("click", closeInstallModal);

    updateInstallButtons();
  }

  // --------------------------------------------------
  // GLOBAL ESC KEY / MODAL BEHAVIOR
  // --------------------------------------------------
  function setupGlobalHandlers() {
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if ($("lightbox") && $("lightbox").classList.contains("is-open")) { closeLightbox(); return; }
        if ($("installModal") && $("installModal").classList.contains("is-open")) { closeInstallModal(); return; }
        if ($("nameModal") && $("nameModal").classList.contains("is-open")) { closeNameModal(); return; }
      }
    });
  }

  // --------------------------------------------------
  // INIT
  // --------------------------------------------------
  function init() {
    state.guestName = getGuestName();

    applyEventConfig();
    applyGuestNameUI();
    setupNavigation();
    setupNameModal();
    setupMemories();
    setupLightbox();
    setupContact();
    setupInstall();
    setupGlobalHandlers();

    initDataLayer();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();
