(function () {
  const STATUS_STYLES = {
    kosong: {
      card: "bg-teal-50/90 border-teal-200 text-teal-800",
      label: "kosong",
      dbStatus: "empty",
    },
    terisi: {
      card: "bg-red-50/90 border-red-200 text-red-700",
      label: "terisi",
      dbStatus: "occupied",
    },
    nonaktif: {
      card: "bg-amber-50/90 border-amber-200 text-amber-700",
      label: "nonaktif",
      dbStatus: "inactive",
    },
  };

  function normalizeStatus(raw) {
    const val = String(raw || "").trim().toLowerCase();
    if (["terisi", "occupied", "busy", "active"].includes(val)) return "terisi";
    if (["nonaktif", "maintenance", "disabled", "inactive", "cleaning"].includes(val)) return "nonaktif";
    return "kosong";
  }

  function buildDefaultTables() {
    return Array.from({ length: 30 }, (_, i) => {
      const num = String(i + 1).padStart(2, "0");
      return { id: i + 1, tableNumber: i + 1, code: `M${num}`, status: "kosong" };
    });
  }

  let tablesData = buildDefaultTables();
  let queuesData = [];
  let waitlistSupported = true;

  function showNotice(message, type = "info") {
    const box = document.getElementById("lapanganNotice");
    if (!box) return;
    box.classList.remove(
      "hidden",
      "border-emerald-200",
      "bg-emerald-50",
      "text-emerald-900",
      "border-amber-200",
      "bg-amber-50",
      "text-amber-900",
      "border-red-200",
      "bg-red-50",
      "text-red-900"
    );

    if (type === "success") {
      box.classList.add("border-emerald-200", "bg-emerald-50", "text-emerald-900");
    } else if (type === "error") {
      box.classList.add("border-red-200", "bg-red-50", "text-red-900");
    } else {
      box.classList.add("border-amber-200", "bg-amber-50", "text-amber-900");
    }
    box.textContent = message;
  }

  function setSyncBadge(text, ok = true) {
    const badge = document.getElementById("syncIndicator");
    if (!badge) return;
    badge.className = ok
      ? "hidden sm:inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[10px] font-bold text-emerald-700"
      : "hidden sm:inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-[10px] font-bold text-amber-700";
    badge.lastElementChild.textContent = text;
  }

  function toggleSidebar() {
    const sidebar = document.getElementById("lapanganSidebar");
    const overlay = document.getElementById("sidebarOverlay");
    if (!sidebar || !overlay) return;
    sidebar.classList.toggle("-translate-x-full");
    overlay.classList.toggle("hidden");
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
    if (!res.ok || data.ok === false || data.success === false) {
      throw new Error(data.error || data.message || `HTTP ${res.status}`);
    }
    return data;
  }

  async function loadTablesFromBackend() {
    try {
      const data = await apiRequest("/api/tables", { method: "GET" });
      const rows = Array.isArray(data) ? data : data.tables || data.data || [];
      if (rows.length > 0) {
        const mapped = buildDefaultTables();
        rows.forEach((row) => {
          const tblNo = Number(row.table_number ?? row.table_no ?? row.number ?? row.id);
          if (tblNo >= 1 && tblNo <= 30) {
            mapped[tblNo - 1] = {
              id: row.id ?? tblNo,
              tableNumber: tblNo,
              code: `M${String(tblNo).padStart(2, "0")}`,
              status: normalizeStatus(row.status),
            };
          }
        });
        tablesData = mapped;
      }
      setSyncBadge("Turso Sync", true);
    } catch (err) {
      setSyncBadge("Mode Lokal", false);
      showNotice(`Gagal memuat status meja dari server: ${err.message}`, "error");
    }
  }

  async function saveTableStatusToBackend(table, newStatus) {
    const dbStatus = STATUS_STYLES[newStatus]?.dbStatus || newStatus;
    try {
      await apiRequest(`/api/tables/${table.tableNumber}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: dbStatus, ui_status: newStatus }),
      });
      setSyncBadge("Turso Sync", true);
      return true;
    } catch (err) {
      setSyncBadge("Gagal Simpan", false);
      showNotice(`Status ${table.code} gagal disimpan ke database: ${err.message}`, "error");
      return false;
    }
  }

  async function loadWaitlistFromBackend() {
    if (!waitlistSupported) return;
    try {
      const data = await apiRequest("/api/waitlist", { method: "GET" });
      const rows = Array.isArray(data) ? data : data.waitlist || data.queues || data.data || [];
      queuesData = rows.map((item, idx) => ({
        id: item.id ?? Date.now() + idx,
        name: item.customer_name || item.name || `Antrean ${idx + 1}`,
        code: item.code || `#${item.id ?? idx + 1}-${(item.customer_name || item.name || "tamu").toLowerCase()}`,
        pax: Number(item.pax ?? item.guests ?? 2),
      }));
    } catch (err) {
      if (String(err.message || "").includes("404")) {
        waitlistSupported = false;
      }
    }
  }

  function renderTables(filterText = "") {
    const grid = document.getElementById("tablesGrid");
    if (!grid) return;
    grid.innerHTML = "";

    tablesData
      .filter((t) => t.code.toLowerCase().includes(filterText.toLowerCase()))
      .forEach((table) => {
        const style = STATUS_STYLES[table.status] || STATUS_STYLES.kosong;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `rounded-xl border py-3 px-2 text-center transition hover:-translate-y-0.5 hover:shadow-xs cursor-pointer ${style.card}`;
        btn.onclick = () => cycleTableStatus(table.tableNumber);
        btn.innerHTML = `
          <span class="block text-xs sm:text-sm font-bold">${table.code}</span>
          <span class="block text-[11px] font-semibold mt-0.5">${style.label}</span>
        `;
        grid.appendChild(btn);
      });

    renderQueues();
  }

  async function cycleTableStatus(tableNumber) {
    const table = tablesData.find((t) => t.tableNumber === tableNumber);
    if (!table) return;

    const prevStatus = table.status;
    const nextStatus =
      prevStatus === "kosong" ? "terisi" : prevStatus === "terisi" ? "nonaktif" : "kosong";

    table.status = nextStatus;
    const searchVal = document.getElementById("searchInput")?.value || "";
    renderTables(searchVal);

    const saved = await saveTableStatusToBackend(table, nextStatus);
    if (!saved) {
      table.status = prevStatus;
      renderTables(searchVal);
    }
  }

  function renderQueues() {
    const list = document.getElementById("queueList");
    const countLabel = document.getElementById("queueCount");
    if (!list || !countLabel) return;

    list.innerHTML = "";
    countLabel.textContent = `${queuesData.length} Antrean`;

    if (queuesData.length === 0) {
      list.innerHTML = `<div class="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-5 text-center text-xs font-medium text-slate-500">Belum ada pelanggan dalam daftar tunggu.</div>`;
      return;
    }

    const emptyTables = tablesData.filter((t) => t.status === "kosong");

    queuesData.forEach((q, idx) => {
      const suggestedTable = emptyTables[idx] || emptyTables[0];
      const btnLabel = suggestedTable ? `Arahkan ke ${suggestedTable.code}` : "Meja Penuh";

      const item = document.createElement("div");
      item.className = "rounded-xl bg-slate-200/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5";
      item.innerHTML = `
        <div>
          <div class="text-xs sm:text-sm font-bold text-slate-900">${q.code}</div>
          <div class="text-[11px] font-medium text-slate-600">Menunggu ${q.pax} orang</div>
        </div>
        <div class="flex items-center justify-between sm:justify-end gap-3">
          <button
            type="button"
            class="btn-assign-queue rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-[11px] font-semibold text-white transition cursor-pointer"
          >
            ${btnLabel}
          </button>
          <button
            type="button"
            title="Hapus Antrean"
            class="btn-remove-queue rounded-lg px-2 py-1 text-sm font-bold text-red-800 hover:bg-red-100 cursor-pointer"
          >
            ✕
          </button>
        </div>
      `;

      item.querySelector(".btn-assign-queue")?.addEventListener("click", () => {
        assignTable(q.id, suggestedTable ? suggestedTable.tableNumber : null);
      });
      item.querySelector(".btn-remove-queue")?.addEventListener("click", () => {
        removeQueue(q.id);
      });

      list.appendChild(item);
    });
  }

  async function addQueue(event) {
    event.preventDefault();
    const nameInput = document.getElementById("custName");
    const paxInput = document.getElementById("custPax");
    if (!nameInput || !paxInput) return;

    const name = nameInput.value.trim();
    const pax = Math.max(1, parseInt(paxInput.value, 10) || 1);
    if (!name) {
      nameInput.focus();
      return;
    }

    const tempId = Date.now();
    const nextNum = queuesData.length + 1;
    const entry = {
      id: tempId,
      name,
      code: `#${nextNum}-${name.toLowerCase()}`,
      pax,
    };

    queuesData.push(entry);
    nameInput.value = "";
    paxInput.value = 2;
    renderQueues();

    if (waitlistSupported) {
      try {
        const res = await apiRequest("/api/waitlist", {
          method: "POST",
          body: JSON.stringify({ customer_name: name, pax }),
        });
        const createdId = res.entry?.id ?? res.id;
        if (createdId) {
          entry.id = createdId;
          entry.code = `#${createdId}-${name.toLowerCase()}`;
        }
        renderQueues();
      } catch (err) {
        if (String(err.message || "").includes("404")) {
          waitlistSupported = false;
        } else {
          showNotice(`Antrean tampil lokal, tapi gagal simpan ke server: ${err.message}`, "info");
        }
      }
    }
  }

  async function assignTable(queueId, tableNumber) {
    if (!tableNumber) {
      showNotice("Tidak ada meja kosong yang tersedia saat ini.", "info");
      return;
    }

    const table = tablesData.find((t) => t.tableNumber === tableNumber);
    if (!table) return;

    const searchVal = document.getElementById("searchInput")?.value || "";

    if (waitlistSupported) {
      try {
        await apiRequest(`/api/waitlist/${queueId}/assign`, {
          method: "POST",
          body: JSON.stringify({ table_number: tableNumber }),
        });
        await loadTablesFromBackend();
        await loadWaitlistFromBackend();
        renderTables(searchVal);
        showNotice(`Pelanggan diarahkan ke ${table.code} dan status meja diperbarui.`, "success");
        return;
      } catch (err) {
        if (String(err.message || "").includes("404")) {
          waitlistSupported = false;
        } else {
          showNotice(`Gagal mengarahkan antrean: ${err.message}`, "error");
          return;
        }
      }
    }

    const prevStatus = table.status;
    table.status = "terisi";
    queuesData = queuesData.filter((q) => q.id !== queueId);
    renderTables(searchVal);

    const saved = await saveTableStatusToBackend(table, "terisi");
    if (!saved) {
      table.status = prevStatus;
      renderTables(searchVal);
    }
  }

  async function removeQueue(queueId) {
    queuesData = queuesData.filter((q) => q.id !== queueId);
    renderQueues();

    if (waitlistSupported) {
      try {
        await apiRequest(`/api/waitlist/${queueId}/cancel`, { method: "POST" });
      } catch (_) {}
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    document.getElementById("btnToggleSidebar")?.addEventListener("click", toggleSidebar);
    document.getElementById("sidebarOverlay")?.addEventListener("click", toggleSidebar);
    document.getElementById("searchInput")?.addEventListener("keyup", (e) => {
      renderTables(e.target.value || "");
    });
    document.getElementById("queueForm")?.addEventListener("submit", addQueue);

    renderTables();
    await loadTablesFromBackend();
    await loadWaitlistFromBackend();
    renderTables(document.getElementById("searchInput")?.value || "");
  });
})();