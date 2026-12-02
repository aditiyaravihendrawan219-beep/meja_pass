(() => {
  const PARKIRAN_STORAGE_KEY = "mejapass_parkiran_display_v1";

  let ordersData = [];
  let menusData = [];
  let tablesData = Array.from({ length: 30 }, (_, idx) => ({
    table_number: idx + 1,
    status: "empty",
    label: "Kosong",
  }));

  const defaultGateProfiles = {
    green: {
      welcome: "BISA MAKAN DI TEMPAT",
      status: "Longgar",
      slots: 18,
      announcement: "Silakan masuk & scan QR di meja kosong.",
    },
    red: {
      welcome: "FULL / PENUH",
      status: "Penuh",
      slots: 0,
      announcement: "Mohon maaf, tempat makan penuh. Silakan menunggu antrean atau pesan take away.",
    },
  };

  function loadSavedGateProfiles() {
    try {
      const raw = JSON.parse(localStorage.getItem(PARKIRAN_STORAGE_KEY) || "{}") || {};
      const saved = raw.profiles || {};
      return {
        green: { ...defaultGateProfiles.green, ...(saved.green || {}) },
        red: { ...defaultGateProfiles.red, ...(saved.red || {}) },
      };
    } catch (_) {
      return {
        green: { ...defaultGateProfiles.green },
        red: { ...defaultGateProfiles.red },
      };
    }
  }

  const gateProfiles = loadSavedGateProfiles();

  const storeSettings = {
    storeName: "MEJAPASS Kedai Utama",
    regToken: "MEJAPASS-2026",
    qrisLabel: "QRIS MEJAPASS OFFICIAL",
    receiptNote: "Terima kasih telah berkunjung ke MEJAPASS!",
    gateMode: "green",
    parkiranWelcome: gateProfiles.green.welcome,
    parkiranStatus: gateProfiles.green.status,
    parkiranSlots: gateProfiles.green.slots,
    parkiranAnnouncement: gateProfiles.green.announcement,
  };

  let activeOrderFilter = "all";
  let selectedOrderId = null;
  let activeMenuCategory = "Semua";
  let selectedTableId = null;
  let webcamStream = null;
  let matchedScanOrder = null;

  function formatRp(num) {
    return "Rp " + Number(num || 0).toLocaleString("id-ID");
  }

  function normalizeItem(it) {
    return {
      name: it.item_name || it.name || "Item",
      qty: Number(it.qty || 1),
      price: Number(it.unit_price ?? it.price ?? 0),
      note: it.note || "",
      split: it.split_person || it.split || "",
    };
  }

  function normalizeOrder(o) {
    const rawItems = Array.isArray(o.items) ? o.items : [];
    return {
      id: Number(o.id),
      invoice_code: o.invoice_code || `INV-${o.id}`,
      barcode_code: o.barcode_code || `MP-${o.id}`,
      table_number: o.table_number ? Number(o.table_number) : 0,
      customer_name: o.customer_name || "Pelanggan",
      bill_mode: o.bill_mode || "single",
      payment_method: o.payment_method || "kasir",
      payment_status: o.payment_status || "pending",
      created_at: o.created_at || "Baru saja",
      total_amount: o.total_amount !== undefined ? Number(o.total_amount) : null,
      items: rawItems.map(normalizeItem),
    };
  }

  function normalizeMenu(m) {
    return {
      id: Number(m.id),
      name: m.name,
      category: m.category || "Makanan",
      price: Number(m.price || 0),
      is_available: Number(m.is_available ?? 1) === 1,
      drive_url: m.image_url || m.drive_url || "",
    };
  }

  function calcTotal(order) {
    if (Array.isArray(order.items) && order.items.length > 0) {
      return order.items.reduce((sum, it) => sum + Number(it.qty || 0) * Number(it.price || 0), 0);
    }
    return Number(order.total_amount || 0);
  }

  async function apiRequest(url, options = {}) {
    const res = await fetch(url, {
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function showToast(msg, tone = "maroon") {
    const box = document.getElementById("toast-container");
    if (!box) return;
    const el = document.createElement("div");
    const accent =
      tone === "emerald"
        ? "border-emerald-400"
        : tone === "red"
          ? "border-[#e60000]"
          : "border-rose-300";

    el.className = `pointer-events-auto rounded-2xl border-l-4 ${accent} bg-[#480505] text-white px-4 py-3 shadow-xl text-xs leading-relaxed fade-in`;
    el.innerHTML = `
      <div class="flex items-start justify-between gap-3">
        <div>${msg}</div>
        <button type="button" class="text-rose-200 hover:text-white font-bold cursor-pointer">✕</button>
      </div>
    `;
    el.querySelector("button").addEventListener("click", () => el.remove());
    box.appendChild(el);
    setTimeout(() => {
      if (el.parentElement) el.remove();
    }, 3600);
  }

  function applyGateProfileToForm(mode) {
    const activeMode = mode === "red" ? "red" : "green";
    const profile = gateProfiles[activeMode] || defaultGateProfiles[activeMode];

    storeSettings.gateMode = activeMode;
    storeSettings.parkiranWelcome = profile.welcome;
    storeSettings.parkiranStatus = profile.status;
    storeSettings.parkiranSlots = Number(profile.slots ?? 0);
    storeSettings.parkiranAnnouncement = profile.announcement;

    const welcomeEl = document.getElementById("pk-welcome-text");
    const statusEl = document.getElementById("pk-status");
    const slotsEl = document.getElementById("pk-slots");
    const annEl = document.getElementById("pk-announcement");

    if (welcomeEl) welcomeEl.value = profile.welcome;
    if (statusEl) statusEl.value = profile.status;
    if (slotsEl) slotsEl.value = String(profile.slots ?? 0);
    if (annEl) annEl.value = profile.announcement;

    renderParkiranPreview();
  }

  function syncFormInputsToActiveProfile() {
    const mode = storeSettings.gateMode === "red" ? "red" : "green";
    const welcomeVal = document.getElementById("pk-welcome-text")?.value ?? "";
    const statusVal = document.getElementById("pk-status")?.value ?? "Longgar";
    const slotsRaw = document.getElementById("pk-slots")?.value ?? "0";
    const slotsVal = Number(slotsRaw);
    const annVal = document.getElementById("pk-announcement")?.value ?? "";

    gateProfiles[mode] = {
      welcome: welcomeVal,
      status: statusVal,
      slots: Number.isNaN(slotsVal) ? 0 : slotsVal,
      announcement: annVal,
    };

    storeSettings.parkiranWelcome = welcomeVal;
    storeSettings.parkiranStatus = statusVal;
    storeSettings.parkiranSlots = gateProfiles[mode].slots;
    storeSettings.parkiranAnnouncement = annVal;
  }

  function persistParkiranToStorage() {
    const mode = storeSettings.gateMode === "red" ? "red" : "green";
    const active = gateProfiles[mode];
    try {
      localStorage.setItem(
        PARKIRAN_STORAGE_KEY,
        JSON.stringify({
          mode,
          welcomeText: active.welcome,
          parkiranStatus: active.status,
          parkiranSlots: active.slots,
          announcement: active.announcement,
          profiles: gateProfiles,
          updatedAt: Date.now(),
        })
      );
    } catch (_) {}
  }

  function stopWebcam() {
    if (webcamStream) {
      webcamStream.getTracks().forEach((tr) => tr.stop());
      webcamStream = null;
    }
    document.getElementById("scan-nota-video")?.classList.add("hidden");
    document.getElementById("btn-capture-webcam")?.classList.add("hidden");
  }

  function setNotaPreview(dataUrl, filename = "nota.jpg") {
    const wrap = document.getElementById("scan-nota-preview-wrap");
    const img = document.getElementById("scan-nota-preview-img");
    const nameEl = document.getElementById("scan-nota-filename");
    const emptyBox = document.getElementById("scan-nota-empty-box");
    if (img) img.src = dataUrl;
    if (nameEl) nameEl.textContent = filename;
    wrap?.classList.remove("hidden");
    emptyBox?.classList.add("hidden");
  }

  function clearNotaPreview() {
    stopWebcam();
    const fileInput = document.getElementById("scan-nota-file");
    const img = document.getElementById("scan-nota-preview-img");
    if (fileInput) fileInput.value = "";
    if (img) img.src = "";
    document.getElementById("scan-nota-preview-wrap")?.classList.add("hidden");
    document.getElementById("scan-nota-empty-box")?.classList.remove("hidden");
  }

  async function syncOrdersFromDb() {
    const data = await apiRequest("/api/orders", { method: "GET" });
    const rows = Array.isArray(data.orders) ? data.orders : [];
    ordersData = rows.map(normalizeOrder);
    if (ordersData.length > 0 && !ordersData.some((o) => o.id === selectedOrderId)) {
      selectedOrderId = ordersData[0].id;
    }
  }

  async function syncMenusFromDb() {
    const data = await apiRequest("/api/menus", { method: "GET" });
    const rows = Array.isArray(data.menus) ? data.menus : [];
    menusData = rows.map(normalizeMenu);
  }

  async function syncTablesFromDb() {
    const data = await apiRequest("/api/tables", { method: "GET" });
    const rows = Array.isArray(data.tables) ? data.tables : [];
    const byNo = new Map();
    rows.forEach((r) => byNo.set(Number(r.table_number), r));

    tablesData = Array.from({ length: 30 }, (_, idx) => {
      const no = idx + 1;
      const dbRow = byNo.get(no);
      const st = dbRow?.status || "empty";
      const activeOrder = ordersData.find((o) => o.table_number === no && o.payment_status !== "paid");
      let label = "Kosong";
      if (st === "occupied") label = activeOrder ? activeOrder.customer_name : "Terisi";
      else if (st === "pending") label = activeOrder ? activeOrder.customer_name : "Menunggu Bayar";
      else if (st === "inactive" || st === "cleaning") label = "Nonaktif";
      return { table_number: no, status: st, label };
    });
  }

  async function syncSettingsFromDb() {
    try {
      const data = await apiRequest("/api/settings", { method: "GET" });
      const s = data.settings;
      if (!s) return;
      storeSettings.storeName = s.store_name || storeSettings.storeName;
      storeSettings.receiptNote = s.wa_footer || storeSettings.receiptNote;
      const isForceTakeaway = Number(s.force_takeaway || 0) === 1;
      const activeMode = isForceTakeaway ? "red" : "green";

      const sub = document.getElementById("navbar-store-subtitle");
      if (sub && sub.firstChild) {
        sub.firstChild.textContent = `${storeSettings.storeName} • `;
      }
      const cfgName = document.getElementById("cfg-store-name");
      const cfgNote = document.getElementById("cfg-receipt-note");
      if (cfgName) cfgName.value = storeSettings.storeName;
      if (cfgNote) cfgNote.value = storeSettings.receiptNote;

      applyGateProfileToForm(activeMode);
      persistParkiranToStorage();
    } catch (_) {}
  }

  window.switchWorkspaceTab = function switchWorkspaceTab(tabKey) {
    if (tabKey !== "scan-nota") stopWebcam();

    document.querySelectorAll(".ws-tab").forEach((btn) => {
      const active = btn.dataset.workspaceTab === tabKey;
      btn.className = active
        ? "ws-tab rounded-lg px-3.5 py-2 text-xs font-extrabold transition cursor-pointer bg-[#7a0a0a] text-white shadow-xs"
        : "ws-tab rounded-lg px-3.5 py-2 text-xs font-extrabold transition cursor-pointer text-slate-600 hover:text-slate-950";
    });

    document.querySelectorAll(".nav-quick-btn").forEach((btn) => {
      const target = btn.id === "nav-btn-parkiran" ? "parkiran" : "pengaturan";
      const active = tabKey === target;
      btn.className = active
        ? "nav-quick-btn inline-flex items-center gap-1.5 rounded-xl border border-[#7a0a0a] bg-[#7a0a0a] px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition cursor-pointer"
        : "nav-quick-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-extrabold text-slate-700 transition hover:border-red-200 hover:bg-red-50 hover:text-maroon cursor-pointer";
    });

    document.querySelectorAll(".ws-panel").forEach((panel) => {
      panel.classList.toggle("hidden", panel.id !== `panel-${tabKey}`);
    });
  };

  function updateMetrics() {
    const emptyCount = tablesData.filter((t) => t.status === "empty").length;
    const occupiedCount = 30 - emptyCount;
    const activeMenusCount = menusData.filter((m) => m.is_available).length;
    const soldoutCount = menusData.length - activeMenusCount;

    const pendingList = ordersData.filter((o) => o.payment_status === "pending");
    const paidList = ordersData.filter((o) => o.payment_status === "paid");
    const pendingRp = pendingList.reduce((acc, o) => acc + calcTotal(o), 0);
    const paidRp = paidList.reduce((acc, o) => acc + calcTotal(o), 0);

    document.getElementById("metric-empty-tables").textContent = String(emptyCount);
    document.getElementById("metric-occupied-tables").textContent = `${occupiedCount} meja`;
    document.getElementById("metric-active-menus").textContent = String(activeMenusCount);
    document.getElementById("metric-soldout-menus").textContent = `${soldoutCount} menu`;
    document.getElementById("metric-pending-orders").textContent = String(pendingList.length);
    document.getElementById("metric-pending-amount").textContent = formatRp(pendingRp);
    document.getElementById("metric-paid-orders").textContent = String(paidList.length);
    document.getElementById("metric-paid-revenue").textContent = formatRp(paidRp);
    document.getElementById("preview-pk-tables").textContent = `${emptyCount} / 30 Meja`;
  }

  function renderParkiranPreview() {
    const isGreen = storeSettings.gateMode === "green";
    const card = document.getElementById("parkiran-preview-card");
    const badge = document.getElementById("preview-pk-badge");
    const welcome = document.getElementById("preview-pk-welcome");
    const ann = document.getElementById("preview-pk-announcement");
    const slots = document.getElementById("preview-pk-slots");
    const btnGreen = document.getElementById("btn-gate-green");
    const btnRed = document.getElementById("btn-gate-red");

    if (card) {
      card.className = isGreen
        ? "rounded-[26px] border-t-4 border-white/40 p-6 sm:p-7 text-white shadow-xl space-y-5 bg-emerald-600 transition-colors"
        : "rounded-[26px] border-t-4 border-white/40 p-6 sm:p-7 text-white shadow-xl space-y-5 bg-[#c80000] transition-colors";
    }
    if (badge) {
      badge.textContent = isGreen ? "HIJAU • BISA MAKAN DI TEMPAT" : "MERAH • FULL / PENUH";
    }
    if (welcome) {
      welcome.textContent = storeSettings.parkiranWelcome || "";
    }
    if (ann) {
      ann.textContent = storeSettings.parkiranAnnouncement || "";
    }
    if (slots) {
      slots.textContent = `${storeSettings.parkiranStatus} (±${storeSettings.parkiranSlots})`;
    }
    if (btnGreen) {
      btnGreen.className = isGreen
        ? "rounded-2xl border-2 border-emerald-600 bg-emerald-100/80 p-4 text-left ring-2 ring-emerald-300 transition cursor-pointer"
        : "rounded-2xl border-2 border-emerald-200 bg-emerald-50/50 p-4 text-left transition cursor-pointer";
    }
    if (btnRed) {
      btnRed.className = !isGreen
        ? "rounded-2xl border-2 border-[#c80000] bg-red-100/80 p-4 text-left ring-2 ring-red-200 transition cursor-pointer"
        : "rounded-2xl border-2 border-red-200 bg-red-50/50 p-4 text-left transition cursor-pointer";
    }
  }

  window.selectOrder = function selectOrder(id) {
    selectedOrderId = id;
    renderOrders();
  };

  window.confirmPaid = async function confirmPaid(orderId) {
    const order = ordersData.find((o) => o.id === orderId);
    if (!order) return;

    const prevStatus = order.payment_status;
    order.payment_status = "paid";
    updateMetrics();
    renderOrders();
    showToast(`Pesanan <b>${order.invoice_code}</b> dikonfirmasi <b>LUNAS</b>.`, "emerald");

    try {
      await apiRequest("/api/orders/confirm-payment", {
        method: "POST",
        body: JSON.stringify({ order_id: order.id, code: order.invoice_code }),
      });
      Promise.allSettled([syncOrdersFromDb(), syncTablesFromDb()]).then(() => {
        updateMetrics();
        renderOrders();
        renderTables();
      });
    } catch (err) {
      order.payment_status = prevStatus;
      updateMetrics();
      renderOrders();
      showToast(`Gagal konfirmasi pembayaran: ${err.message}`, "red");
    }
  };

  window.clearTableAfterPaid = async function clearTableAfterPaid(orderId) {
    const order = ordersData.find((o) => o.id === orderId);
    if (!order || !order.table_number) return;

    const tbl = tablesData.find((t) => t.table_number === order.table_number);
    const prevTbl = tbl ? { status: tbl.status, label: tbl.label } : null;
    if (tbl) {
      tbl.status = "empty";
      tbl.label = "Kosong";
    }
    updateMetrics();
    renderTables();
    showToast(`Meja <b>${String(order.table_number).padStart(2, "0")}</b> dikosongkan.`, "maroon");

    try {
      await apiRequest(`/api/tables/${order.table_number}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "empty" }),
      });
      syncTablesFromDb().then(() => {
        updateMetrics();
        renderTables();
      });
    } catch (err) {
      if (tbl && prevTbl) {
        tbl.status = prevTbl.status;
        tbl.label = prevTbl.label;
      }
      updateMetrics();
      renderTables();
      showToast(`Gagal mengosongkan meja: ${err.message}`, "red");
    }
  };

  window.openReceiptModal = function openReceiptModal(orderId) {
    const order = ordersData.find((o) => o.id === orderId);
    if (!order) return;
    const total = calcTotal(order);

    document.getElementById("rm-store-label").textContent = storeSettings.storeName;
    document.getElementById("rm-body").innerHTML = `
      <div class="flex justify-between text-[11px] text-slate-500 font-semibold">
        <span>${order.invoice_code}</span>
        <span>Meja ${String(order.table_number).padStart(2, "0")}</span>
      </div>
      <div class="flex justify-between text-xs font-bold text-slate-800">
        <span>Pemesan: ${order.customer_name}</span>
        <span class="uppercase">${order.payment_method}</span>
      </div>
      <div class="border-y border-dashed border-slate-200 py-2.5 space-y-1.5">
        ${order.items
          .map(
            (it) => `
            <div class="flex justify-between gap-2">
              <span>${it.qty}x ${it.name}${it.note ? ` (${it.note})` : ""}</span>
              <span class="font-bold">${formatRp(it.qty * it.price)}</span>
            </div>
          `
          )
          .join("")}
      </div>
      <div class="flex justify-between items-center text-sm font-extrabold text-slate-950">
        <span>TOTAL</span>
        <span class="text-brand-red">${formatRp(total)}</span>
      </div>
      <div class="rounded-xl bg-slate-100 px-3 py-2 text-center font-mono text-[11px] font-bold text-slate-700">
        KODE: ${order.barcode_code}
      </div>
      <p class="text-center text-[11px] text-slate-500 font-medium">${storeSettings.receiptNote}</p>
    `;
    document.getElementById("receipt-modal")?.classList.remove("hidden");
  };

  function renderOrderDetail() {
    const panel = document.getElementById("order-detail-panel");
    const order = ordersData.find((o) => o.id === selectedOrderId);
    if (!panel) return;
    if (!order) {
      panel.innerHTML = `<div class="py-12 text-center text-xs font-bold text-slate-400">Pilih pesanan untuk melihat rincian.</div>`;
      return;
    }

    const isPending = order.payment_status === "pending";
    const total = calcTotal(order);

    panel.innerHTML = `
      <div class="flex items-center justify-between border-b border-slate-200 pb-3">
        <div>
          <span class="text-[10px] font-extrabold uppercase tracking-wider text-maroon">Rincian Pesanan</span>
          <h3 class="text-base font-extrabold text-slate-900">${order.invoice_code}</h3>
        </div>
        <span class="rounded-xl bg-[#7a0a0a] px-3 py-1 text-xs font-extrabold text-white">
          Meja ${String(order.table_number).padStart(2, "0")}
        </span>
      </div>
      <div class="grid grid-cols-2 gap-2.5 rounded-xl bg-white border border-slate-200/80 p-3 text-xs">
        <div><span class="text-[10px] font-bold text-slate-400 block">Pemesan</span><span class="font-extrabold text-slate-900">${order.customer_name}</span></div>
        <div><span class="text-[10px] font-bold text-slate-400 block">Mode Tagihan</span><span class="font-extrabold text-maroon">${order.bill_mode === "split" ? "Split Bill" : "Single Bill"}</span></div>
        <div><span class="text-[10px] font-bold text-slate-400 block">Metode Bayar</span><span class="font-extrabold uppercase text-slate-800">${order.payment_method}</span></div>
        <div><span class="text-[10px] font-bold text-slate-400 block">Status</span><span class="font-extrabold ${isPending ? "text-amber-700" : "text-emerald-700"}">${isPending ? "Menunggu Bayar" : "LUNAS"}</span></div>
      </div>
      <div class="space-y-2 max-h-56 overflow-y-auto pr-1">
        ${order.items
          .map(
            (it) => `
            <div class="rounded-xl bg-white border border-slate-200/80 p-3 text-xs flex items-start justify-between gap-2">
              <div>
                <div class="font-extrabold text-slate-900">${it.qty}x ${it.name}</div>
                ${it.note ? `<div class="text-[11px] font-semibold text-amber-800 mt-0.5">Catatan: ${it.note}</div>` : ""}
              </div>
              <div class="font-extrabold text-slate-800 shrink-0">${formatRp(it.qty * it.price)}</div>
            </div>
          `
          )
          .join("")}
      </div>
      <div class="flex items-center justify-between pt-3 border-t border-slate-200">
        <span class="text-xs font-extrabold uppercase text-slate-500">Total Tagihan</span>
        <span class="text-xl font-extrabold text-brand-red">${formatRp(total)}</span>
      </div>
      <div class="space-y-2 pt-1">
        ${
          isPending
            ? `<button type="button" onclick="confirmPaid(${order.id})" class="w-full rounded-xl bg-brand-red py-3 text-xs font-extrabold text-white shadow-xs transition cursor-pointer">Konfirmasi LUNAS (Kirim ke Dapur)</button>`
            : `<button type="button" onclick="clearTableAfterPaid(${order.id})" class="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 py-3 text-xs font-extrabold text-white shadow-xs transition cursor-pointer">Kosongkan Meja ${String(order.table_number).padStart(2, "0")}</button>`
        }
        <button type="button" onclick="openReceiptModal(${order.id})" class="w-full rounded-xl border border-slate-300 bg-white hover:bg-slate-100 py-2.5 text-xs font-extrabold text-slate-700 transition cursor-pointer">Cetak Nota</button>
      </div>
    `;
  }

  function renderOrders() {
    const q = (document.getElementById("order-search-input")?.value || "").trim().toLowerCase();
    document.querySelectorAll(".order-filter-btn").forEach((btn) => {
      const active = btn.dataset.orderFilter === activeOrderFilter;
      btn.className = active
        ? "order-filter-btn rounded-full px-4 py-1.5 text-xs font-extrabold transition cursor-pointer bg-brand-red text-white shadow-2xs"
        : "order-filter-btn rounded-full px-4 py-1.5 text-xs font-extrabold transition cursor-pointer bg-slate-100 text-slate-600 hover:bg-slate-200";
    });

    const filtered = ordersData.filter((o) => {
      const matchFilter = activeOrderFilter === "all" || o.payment_status === activeOrderFilter;
      const mejaLabel = `meja ${String(o.table_number).padStart(2, "0")}`;
      const matchQ =
        !q ||
        o.invoice_code.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        mejaLabel.includes(q);
      return matchFilter && matchQ;
    });

    const listEl = document.getElementById("orders-list-container");
    if (!listEl) return;
    if (!filtered.length) {
      listEl.innerHTML = `<div class="rounded-2xl border border-dashed border-slate-200 bg-slate-50 py-12 text-center text-xs font-bold text-slate-400">Tidak ada data pesanan untuk filter ini.</div>`;
      renderOrderDetail();
      return;
    }

    if (!filtered.some((o) => o.id === selectedOrderId)) selectedOrderId = filtered[0].id;

    listEl.innerHTML = filtered
      .map((o) => {
        const selected = o.id === selectedOrderId;
        const isPending = o.payment_status === "pending";
        const total = calcTotal(o);
        const summary = o.items.map((it) => `${it.qty}x ${it.name}`).join(", ");
        return `
          <div onclick="selectOrder(${o.id})" class="rounded-2xl border-2 ${selected ? "border-[#7a0a0a] bg-red-50/30 shadow-xs" : "border-slate-200 bg-white hover:border-slate-300"} p-4 transition cursor-pointer space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2.5">
                <span class="rounded-xl bg-[#7a0a0a] px-3 py-1 text-xs font-extrabold text-white">Meja ${String(o.table_number).padStart(2, "0")}</span>
                <div>
                  <div class="text-sm font-extrabold text-slate-900">${o.customer_name}</div>
                  <div class="text-[11px] font-mono font-semibold text-slate-500">${o.invoice_code} • ${o.created_at}</div>
                </div>
              </div>
              <span class="rounded-full px-3 py-1 text-[11px] font-extrabold ${isPending ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}">${isPending ? "Menunggu Bayar" : "LUNAS"}</span>
            </div>
            <p class="text-xs font-medium text-slate-600">${summary}</p>
            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div class="text-xs font-bold text-slate-500">${o.payment_method.toUpperCase()} • <span class="text-sm font-extrabold text-brand-red">${formatRp(total)}</span></div>
              <div class="flex items-center gap-2">
                <button type="button" onclick="event.stopPropagation(); openReceiptModal(${o.id});" class="rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3 py-1.5 text-xs font-extrabold text-slate-700 transition cursor-pointer">Cetak Nota</button>
                ${
                  isPending
                    ? `<button type="button" onclick="event.stopPropagation(); confirmPaid(${o.id});" class="rounded-xl bg-brand-red px-3.5 py-1.5 text-xs font-extrabold text-white shadow-2xs transition cursor-pointer">Konfirmasi LUNAS</button>`
                    : `<span class="text-[11px] font-extrabold text-emerald-700 px-2">Terkirim ke Dapur</span>`
                }
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    renderOrderDetail();
  }

  window.saveMenuPrice = async function saveMenuPrice(menuId) {
    const m = menusData.find((item) => item.id === menuId);
    const val = Number(document.getElementById(`price-input-${menuId}`)?.value);
    if (!m || !val || val < 500) return;

    const prevPrice = m.price;
    m.price = val;
    renderMenus();
    showToast(`Harga <b>${m.name}</b> diperbarui menjadi <b>${formatRp(val)}</b>.`, "emerald");

    try {
      await apiRequest(`/api/menus/${menuId}`, {
        method: "PATCH",
        body: JSON.stringify({ price: val }),
      });
    } catch (err) {
      m.price = prevPrice;
      renderMenus();
      showToast(`Gagal memperbarui harga: ${err.message}`, "red");
    }
  };

  window.saveMenuDrive = async function saveMenuDrive(menuId) {
    const m = menusData.find((item) => item.id === menuId);
    const urlVal = (document.getElementById(`drive-input-${menuId}`)?.value || "").trim();
    if (!m) return;

    const prevUrl = m.drive_url;
    m.drive_url = urlVal;
    renderMenus();
    showToast(urlVal ? `Link Google Drive <b>${m.name}</b> tersimpan.` : `Link foto <b>${m.name}</b> dikosongkan.`, "maroon");

    try {
      await apiRequest(`/api/menus/${menuId}`, {
        method: "PATCH",
        body: JSON.stringify({ image_url: urlVal }),
      });
    } catch (err) {
      m.drive_url = prevUrl;
      renderMenus();
      showToast(`Gagal menyimpan link foto: ${err.message}`, "red");
    }
  };

  window.toggleMenuStock = async function toggleMenuStock(menuId) {
    const m = menusData.find((item) => item.id === menuId);
    if (!m) return;
    const prevAvail = m.is_available;
    const nextAvail = !prevAvail;

    m.is_available = nextAvail;
    updateMetrics();
    renderMenus();
    showToast(`Status <b>${m.name}</b> diubah menjadi <b>${nextAvail ? "Tersedia" : "Habis"}</b>.`, nextAvail ? "emerald" : "red");

    try {
      await apiRequest(`/api/menus/${menuId}`, {
        method: "PATCH",
        body: JSON.stringify({ is_available: nextAvail }),
      });
    } catch (err) {
      m.is_available = prevAvail;
      updateMetrics();
      renderMenus();
      showToast(`Gagal mengubah stok menu: ${err.message}`, "red");
    }
  };

  function renderMenus() {
    const q = (document.getElementById("menu-search-input")?.value || "").trim().toLowerCase();
    document.querySelectorAll(".menu-cat-btn").forEach((btn) => {
      const active = btn.dataset.menuCat === activeMenuCategory;
      btn.className = active
        ? "menu-cat-btn rounded-full px-3.5 py-1.5 text-xs font-extrabold cursor-pointer bg-[#7a0a0a] text-white"
        : "menu-cat-btn rounded-full px-3.5 py-1.5 text-xs font-extrabold cursor-pointer bg-slate-100 text-slate-600 hover:bg-slate-200";
    });

    const list = menusData.filter((m) => {
      const matchCat = activeMenuCategory === "Semua" || m.category === activeMenuCategory;
      const matchQ = !q || m.name.toLowerCase().includes(q);
      return matchCat && matchQ;
    });

    const tbody = document.getElementById("menus-table-body");
    if (tbody) {
      tbody.innerHTML = list
        .map(
          (m) => `
          <tr class="hover:bg-slate-50/80 transition">
            <td class="py-3 px-4 font-mono font-bold text-slate-400">#${String(m.id).padStart(2, "0")}</td>
            <td class="py-3 px-4 font-extrabold text-slate-900">${m.name}</td>
            <td class="py-3 px-4"><span class="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700">${m.category}</span></td>
            <td class="py-3 px-4">
              <div class="flex items-center gap-1.5">
                <input id="price-input-${m.id}" type="number" min="500" step="500" value="${m.price}" class="w-28 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-extrabold text-slate-900" />
                <button type="button" onclick="saveMenuPrice(${m.id})" class="rounded-lg border border-slate-200 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-extrabold text-maroon cursor-pointer">Simpan</button>
              </div>
            </td>
            <td class="py-3 px-4">
              <div class="flex items-center gap-1.5">
                <input id="drive-input-${m.id}" type="url" value="${m.drive_url || ""}" placeholder="Link Google Drive..." class="w-48 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-800" />
                <button type="button" onclick="saveMenuDrive(${m.id})" class="rounded-lg bg-maroon-active px-2.5 py-1 text-[11px] font-extrabold text-white cursor-pointer">Simpan</button>
              </div>
            </td>
            <td class="py-3 px-4 text-center">
              <button type="button" onclick="toggleMenuStock(${m.id})" class="rounded-full px-3 py-1 text-[11px] font-extrabold transition cursor-pointer ${m.is_available ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200" : "bg-red-100 text-brand-red hover:bg-red-200"}">
                ${m.is_available ? "Tersedia" : "Habis"}
              </button>
            </td>
          </tr>
        `
        )
        .join("");
    }

    const moSelect = document.getElementById("mo-menu-item");
    if (moSelect) {
      moSelect.innerHTML = menusData
        .filter((m) => m.is_available)
        .map((m) => `<option value="${m.id}">${m.name} (${formatRp(m.price)})</option>`)
        .join("");
    }
  }

  window.openTableModal = function openTableModal(tableNo) {
    const t = tablesData.find((item) => item.table_number === tableNo);
    if (!t) return;
    selectedTableId = tableNo;
    document.getElementById("tam-title").textContent = `Status Meja ${String(tableNo).padStart(2, "0")}`;
    document.getElementById("tam-desc").textContent = `Status saat ini: ${t.label}. Pilih status baru:`;
    document.getElementById("table-action-modal")?.classList.remove("hidden");
  };

  function renderTables() {
    const grid = document.getElementById("tables-grid-container");
    if (!grid) return;
    grid.innerHTML = tablesData
      .map((t) => {
        let cardCls = "border-emerald-200 bg-emerald-50/70 text-emerald-950 hover:border-emerald-400";
        let badgeCls = "bg-emerald-600 text-white";
        let badgeText = "Kosong";
        if (t.status === "pending") {
          cardCls = "border-amber-300 bg-amber-50/80 text-amber-950 hover:border-amber-500";
          badgeCls = "bg-amber-500 text-slate-950";
          badgeText = "Menunggu Bayar";
        } else if (t.status === "occupied") {
          cardCls = "border-[#7a0a0a]/40 bg-red-50/80 text-slate-900 hover:border-[#7a0a0a]";
          badgeCls = "bg-[#7a0a0a] text-white";
          badgeText = "Terisi";
        }
        return `
          <button type="button" onclick="openTableModal(${t.table_number})" class="rounded-2xl border-2 ${cardCls} p-3.5 text-left transition flex flex-col justify-between gap-2 cursor-pointer">
            <div class="flex items-center justify-between w-full gap-1">
              <span class="text-sm font-extrabold">Meja ${String(t.table_number).padStart(2, "0")}</span>
              <span class="rounded-full px-2 py-0.5 text-[10px] font-extrabold ${badgeCls}">${badgeText}</span>
            </div>
            <span class="text-[11px] font-semibold opacity-80 truncate w-full">${t.label}</span>
          </button>
        `;
      })
      .join("");
  }

  function bindEvents() {
    document.querySelectorAll(".ws-tab").forEach((btn) => {
      btn.addEventListener("click", () => window.switchWorkspaceTab(btn.dataset.workspaceTab));
    });
    document.querySelectorAll(".order-filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeOrderFilter = btn.dataset.orderFilter;
        renderOrders();
      });
    });
    document.getElementById("order-search-input")?.addEventListener("input", renderOrders);
    document.querySelectorAll(".menu-cat-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeMenuCategory = btn.dataset.menuCat;
        renderMenus();
      });
    });
    document.getElementById("menu-search-input")?.addEventListener("input", renderMenus);

    // Scan Nota
    document.getElementById("scan-nota-file")?.addEventListener("change", (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => setNotaPreview(String(reader.result || ""), f.name);
      reader.readAsDataURL(f);
    });
    document.getElementById("btn-clear-nota-img")?.addEventListener("click", clearNotaPreview);

    document.getElementById("btn-toggle-webcam")?.addEventListener("click", async () => {
      if (webcamStream) {
        stopWebcam();
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        showToast("Kamera browser tidak tersedia di koneksi ini; gunakan <b>Pilih / Foto Nota</b>.", "maroon");
        return;
      }
      try {
        webcamStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        const video = document.getElementById("scan-nota-video");
        const capBtn = document.getElementById("btn-capture-webcam");
        if (video) {
          video.srcObject = webcamStream;
          video.classList.remove("hidden");
        }
        capBtn?.classList.remove("hidden");
      } catch (_) {
        showToast("Izin kamera ditolak atau perangkat kamera tidak ditemukan.", "red");
      }
    });

    document.getElementById("btn-capture-webcam")?.addEventListener("click", () => {
      const video = document.getElementById("scan-nota-video");
      const canvas = document.getElementById("scan-nota-canvas");
      if (!video || !canvas) return;
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      setNotaPreview(canvas.toDataURL("image/jpeg", 0.85), `nota-${Date.now()}.jpg`);
      stopWebcam();
    });

    document.getElementById("btn-find-order-from-scan")?.addEventListener("click", () => {
      const rawCode = (document.getElementById("scan-order-id")?.value || "").trim().toLowerCase();
      const rawTable = Number((document.getElementById("scan-table-no")?.value || "").trim());
      const resBox = document.getElementById("scan-match-result");

      const found = ordersData.find((o) => {
        const matchCode =
          rawCode &&
          (String(o.id) === rawCode.replace(/^#/, "") || o.invoice_code.toLowerCase().includes(rawCode));
        const matchTbl = rawTable && o.table_number === rawTable;
        return matchCode || matchTbl;
      });

      matchedScanOrder = found || null;
      if (!resBox) return;
      if (!found) {
        resBox.className = "rounded-xl border border-red-200 bg-red-50 p-3 text-red-900 font-bold";
        resBox.textContent = "Order tidak ditemukan. Periksa kembali ID/Invoice atau Nomor Meja.";
        return;
      }

      const nomEl = document.getElementById("scan-nominal");
      if (nomEl && !nomEl.value) nomEl.value = String(calcTotal(found));
      resBox.className = "rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-950 font-bold";
      resBox.innerHTML = `Cocok: <b>${found.invoice_code}</b> (Meja ${String(found.table_number).padStart(2, "0")}) • Total <b>${formatRp(calcTotal(found))}</b>`;
    });

    document.getElementById("btn-confirm-scanned-order")?.addEventListener("click", async () => {
      if (!matchedScanOrder) {
        document.getElementById("btn-find-order-from-scan")?.click();
      }
      if (!matchedScanOrder) return;
      const targetCode = matchedScanOrder.invoice_code;
      await window.confirmPaid(matchedScanOrder.id);
      const resBox = document.getElementById("scan-match-result");
      if (resBox) {
        resBox.className = "rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-950 font-bold";
        resBox.textContent = `Order ${targetCode} sudah ditandai LUNAS & dikirim ke dapur.`;
      }
      matchedScanOrder = null;
    });

    // Tambah menu baru
    document.getElementById("add-menu-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = document.getElementById("new-menu-name").value.trim();
      const category = document.getElementById("new-menu-cat").value;
      const price = Number(document.getElementById("new-menu-price").value);
      const image_url = document.getElementById("new-menu-drive").value.trim();
      if (!name || !price) return;

      try {
        await apiRequest("/api/menus", {
          method: "POST",
          body: JSON.stringify({ name, category, price, is_available: true, image_url }),
        });
        await syncMenusFromDb();
        e.target.reset();
        updateMetrics();
        renderMenus();
        showToast(`Menu <b>${name}</b> ditambahkan ke database.`, "emerald");
      } catch (err) {
        showToast(`Gagal menambah menu: ${err.message}`, "red");
      }
    });

    // Order manual
    const manualModal = document.getElementById("manual-order-modal");
    document.getElementById("btn-open-manual-order")?.addEventListener("click", () => manualModal?.classList.remove("hidden"));
    document.getElementById("btn-close-manual-modal")?.addEventListener("click", () => manualModal?.classList.add("hidden"));
    document.getElementById("btn-cancel-manual")?.addEventListener("click", () => manualModal?.classList.add("hidden"));

    document.getElementById("manual-order-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const tableNo = Number(document.getElementById("mo-table").value);
      const customer = document.getElementById("mo-customer").value.trim();
      const payMethod = document.getElementById("mo-pay").value;
      const status = document.getElementById("mo-status").value;
      const menuId = Number(document.getElementById("mo-menu-item").value);
      const qty = Number(document.getElementById("mo-qty").value);
      const m = menusData.find((item) => item.id === menuId) || menusData[0];
      if (!m || !customer) return;

      try {
        const res = await apiRequest("/api/orders", {
          method: "POST",
          body: JSON.stringify({
            customer_name: customer,
            table_number: tableNo,
            order_type: "kasir",
            payment_method: payMethod,
            items: [
              {
                menu_id: m.id,
                item_name: m.name,
                qty,
                unit_price: m.price,
                note: "Order manual kasir",
              },
            ],
          }),
        });
        const createdOrder = res.order;
        if (createdOrder && status === "paid" && createdOrder.payment_status !== "paid") {
          await apiRequest("/api/orders/confirm-payment", {
            method: "POST",
            body: JSON.stringify({ order_id: createdOrder.id }),
          });
        }
        await syncOrdersFromDb();
        await syncTablesFromDb();
        if (createdOrder?.id) selectedOrderId = Number(createdOrder.id);

        manualModal?.classList.add("hidden");
        e.target.reset();
        updateMetrics();
        renderOrders();
        renderTables();
        showToast(`Order manual <b>${createdOrder?.invoice_code || customer}</b> tersimpan ke database.`, "emerald");
      } catch (err) {
        showToast(`Gagal membuat order manual: ${err.message}`, "red");
      }
    });

    // Modal status meja
    const tableModal = document.getElementById("table-action-modal");
    document.getElementById("btn-close-tam")?.addEventListener("click", () => tableModal?.classList.add("hidden"));
    document.querySelectorAll(".tam-status-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!selectedTableId) return;
        const rawSt = btn.dataset.setTableStatus;
        const dbStatus = rawSt === "pending" ? "inactive" : rawSt;
        const tbl = tablesData.find((t) => t.table_number === selectedTableId);
        const prev = tbl ? { status: tbl.status, label: tbl.label } : null;

        if (tbl) {
          tbl.status = dbStatus;
          tbl.label = dbStatus === "empty" ? "Kosong" : dbStatus === "occupied" ? "Terisi" : "Nonaktif";
        }
        tableModal?.classList.add("hidden");
        updateMetrics();
        renderTables();
        showToast(`Status <b>Meja ${String(selectedTableId).padStart(2, "0")}</b> diperbarui.`, "maroon");

        try {
          await apiRequest(`/api/tables/${selectedTableId}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status: dbStatus }),
          });
        } catch (err) {
          if (tbl && prev) {
            tbl.status = prev.status;
            tbl.label = prev.label;
          }
          updateMetrics();
          renderTables();
          showToast(`Gagal memperbarui status meja: ${err.message}`, "red");
        }
      });
    });

    // Layar Depan (Parkiran) — 2 Mode (Hijau / Merah) + Edit Tulisan Papan + Sinkron /parkiran
    document.getElementById("btn-gate-green")?.addEventListener("click", () => {
      applyGateProfileToForm("green");
    });
    document.getElementById("btn-gate-red")?.addEventListener("click", () => {
      applyGateProfileToForm("red");
    });

    ["pk-welcome-text", "pk-status", "pk-slots", "pk-announcement"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const onEdit = () => {
        syncFormInputsToActiveProfile();
        renderParkiranPreview();
      };
      el.addEventListener("input", onEdit);
      el.addEventListener("change", onEdit);
    });

    document.getElementById("parkiran-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      syncFormInputsToActiveProfile();
      persistParkiranToStorage();
      renderParkiranPreview();
      showToast(
        `Layar depan mode <b>${storeSettings.gateMode.toUpperCase()}</b> tersimpan &amp; diterapkan ke <b>/parkiran</b>.`,
        "emerald"
      );

      try {
        await apiRequest("/api/settings", {
          method: "PATCH",
          body: JSON.stringify({
            force_takeaway: storeSettings.gateMode === "red" ? 1 : 0,
          }),
        });
      } catch (err) {
        showToast(`Gagal menyimpan pengaturan layar depan: ${err.message}`, "red");
      }
    });

    // Modal Nota & Logout
    const receiptModal = document.getElementById("receipt-modal");
    document.getElementById("btn-close-receipt-modal")?.addEventListener("click", () => receiptModal?.classList.add("hidden"));
    document.getElementById("btn-done-receipt-modal")?.addEventListener("click", () => receiptModal?.classList.add("hidden"));
    document.getElementById("btn-print-receipt-action")?.addEventListener("click", () => {
      receiptModal?.classList.add("hidden");
      showToast("Nota dikirim ke printer kasir.", "emerald");
    });

    const logoutModal = document.getElementById("logout-confirm-modal");
    document.getElementById("btn-open-logout-modal")?.addEventListener("click", () => logoutModal?.classList.remove("hidden"));
    document.getElementById("btn-cancel-logout")?.addEventListener("click", () => logoutModal?.classList.add("hidden"));
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindEvents();
    window.switchWorkspaceTab("orders");
    applyGateProfileToForm("green");

    updateMetrics();
    renderParkiranPreview();
    renderOrders();
    renderMenus();
    renderTables();

    Promise.allSettled([
      syncOrdersFromDb().then(() => {
        renderOrders();
        updateMetrics();
      }),
      syncMenusFromDb().then(() => {
        renderMenus();
        updateMetrics();
      }),
      syncSettingsFromDb().then(() => {
        renderParkiranPreview();
      }),
    ]).then(() => {
      syncTablesFromDb().then(() => {
        renderTables();
        updateMetrics();
      });
    });
  });
})();