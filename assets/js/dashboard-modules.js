/* Dashboard entry: choose identity first, lock only after choosing Database or PPG Online. */
(function () {
  "use strict";
  const access = window.UBNBModuleAccess;
  access.configure(SURL, SKEY);
  const originalInit = window.init;
  let loginGeneration = 0,
    lookupGeneration = 0,
    timer,
    busy = false;
  const menu = document.createElement("section");
  menu.id = "ubnb-module-menu";
  menu.hidden = true;
  menu.innerHTML = `<div class="ubnb-module-menu-card"><div class="module-welcome"><div><h1>Selamat Datang</h1><p>Pilih modul yang akan digunakan</p></div><p data-name></p></div><div class="ubnb-module-options"><button data-database><i aria-hidden="true">🗂️</i><b>Database Perwira</b><span>Data jamaah dan pengurus, sensus, acara, absensi kegiatan, pernikahan, serta administrasi Desa Perwira.</span><em>Jamaah · Sensus · Acara · Absensi</em><strong>Masuk Database Perwira</strong></button><button data-ppg><i aria-hidden="true">📚</i><b>PPG Online</b><span>Program Pembinaan Generasi Penerus. Raport keluarga, kelas KBM, kurikulum, dan Chat Konsultasi.</span><em>Raport · KBM · Kehadiran · Kurikulum</em><strong>Masuk PPG Online</strong></button></div><p data-status role="status"></p><div class="module-footer"><span>UBNB · Desa Perwira</span><button data-exit>Keluar akun</button></div></div>`;
  document.body.append(menu);
  const exitButton = menu.querySelector("[data-exit]");
  exitButton.type = "button";
  const message = (text) =>
    (menu.querySelector("[data-status]").textContent = text);
  function showModules() {
    document.getElementById("login-wrap").style.display = "none";
    document.getElementById("app").style.display = "none";
    menu.querySelector("[data-name]").textContent =
      access.identity?.name || CU?.nama || "";
    message("");
    menu.hidden = false;
    document.documentElement.classList.remove("ppg54-lock-page");
    document.body.classList.remove("ppg54-lock-page");
  }
  window.init = showModules;
  window.ppgShowPortal = showModules;
  window.ppgBackPortal = showModules;
  window.ppgCanAccess = () => !!access.identity;
  async function database() {
    if (busy || !access.identity) return;
    busy = true;
    message("");
    const generation = loginGeneration;
    try {
      const result = await access.gate("database");
      if (!result || generation !== loginGeneration) return;
      const person = access.identity;
      if (result.profile?.ok) {
        CU = profileToDashboardCU(result.profile);
        sessionStorage.setItem(
          DK_EDITOR_SESSION_KEY,
          JSON.stringify({ did: CU.did }),
        );
        sessionStorage.removeItem("ubnb_umum_jamaah");
      } else {
        CU = {
          did: person.did,
          id: "umum-" + person.did,
          nama: person.name,
          username: person.name,
          role: "viewer",
          kelompok_scope: null,
          permissions: { jamaah: "view", sensus: "view" },
          _umum_match: {
            matched_did: person.did,
            matched_nama: person.name,
            matched_kelompok: person.group,
          },
        };
        sessionStorage.setItem("ubnb_umum_jamaah", JSON.stringify(CU));
        sessionStorage.removeItem(DK_EDITOR_SESSION_KEY);
      }
      DK_ATT_TOKEN = null;
      sessionStorage.removeItem(DK_ATT_TOKEN_KEY);
      if (result.grant_token) {
        sessionStorage.setItem(
          "dk_attendance_unlock_grant_" + person.did,
          result.grant_token,
        );
        sessionStorage.setItem(
          "ubnb_login_lock_grant_v89",
          JSON.stringify({
            did: person.did,
            token: result.grant_token,
            method: "pin",
            expires_at: Date.now() + 2 * 3600000,
          }),
        );
      }
      if (result.profile?.ok)
        try {
          await dkAttendanceAuthenticate();
        } catch (e) {
          console.warn("Absen:", e.message);
        }
      if (generation !== loginGeneration) return;
      await originalInit();
      if (generation !== loginGeneration) return;
      menu.hidden = true;
      ensureMenuButton();
    } catch (e) {
      message(e.message);
    } finally {
      busy = false;
    }
  }
  function openPPG() {
    if (busy || !access.identity) return;
    location.assign("/ppg-online/");
  }
  window.ppgChooseDatabase = database;
  window.ppgChoosePPG = openPPG;
  menu.querySelector("[data-database]").onclick = database;
  menu.querySelector("[data-ppg]").onclick = openPPG;
  async function logout() {
    if (exitButton.disabled) return;
    exitButton.disabled = true;
    ++loginGeneration;
    ++lookupGeneration;
    const identity = access.identity;
    const attendanceToken = DK_ATT_TOKEN;
    access.clear();
    DK_ATT_TOKEN = null;
    CU = null;
    const revocations = [];
    if (identity)
      revocations.push(access.rpc("ppg_review_logout", {}, { selected: identity.token }));
    if (attendanceToken)
      revocations.push(Promise.resolve().then(() => sb.rpc("dk_attendance_logout", { p_token: attendanceToken })));
    let timeout;
    await Promise.race([
      Promise.allSettled(revocations),
      new Promise(resolve => { timeout = setTimeout(resolve, 1500); }),
    ]);
    clearTimeout(timeout);
    location.replace("/dashboard-kelompok.html");
  }
  exitButton.onclick = logout;
  window.keluar = logout;
  // Attendance continues using the existing grant-aware RPC and original permissions.
  window.dkAttendanceAuthenticate = async () => {
    if (!CU?.did) throw Error("Pilih akun dahulu");
    const generation = loginGeneration;
    let grant = sessionStorage.getItem("dk_attendance_unlock_grant_" + CU.did);
    const args = { p_did: CU.did, ...(grant ? { p_unlock_token: grant } : {}) };
    const { data, error } = await sb.rpc("dk_attendance_login_pengurus", args);
    if (error || !data?.ok)
      throw Error(error?.message || data?.error || "Autentikasi Absen ditolak");
    if (generation !== loginGeneration) return data;
    DK_ATT_TOKEN = data.token;
    sessionStorage.setItem(DK_ATT_TOKEN_KEY, DK_ATT_TOKEN);
    return data;
  };
  function ensureMenuButton() {
    const bar = document.querySelector("#app .topbar-right");
    if (!bar || document.getElementById("ubnb-module-switch")) return;
    const b = document.createElement("button");
    b.id = "ubnb-module-switch";
    b.className = "btn";
    b.type = "button";
    b.textContent = "Pilihan modul";
    b.onclick = showModules;
    bar.append(b);
  }
  async function start() {
    const wrap = document.getElementById("login-wrap");
    wrap.style.display = "flex";
    document.getElementById("app").style.display = "none";
    wrap.innerHTML = `<div class="login-box"><div class="login-logo"><h1>Dashboard Kelompok</h1><p>UBNB Desa Perwira</p></div><form id="module-name-form"><label for="module-name-search">Nama Anda</label><input id="module-name-search" type="text" autocomplete="off" placeholder="Ketik nama Anda…" aria-autocomplete="list" aria-controls="module-name-results" aria-expanded="false"><div id="module-name-results" role="listbox" hidden></div><input id="module-name-pick" type="hidden"><p id="module-name-status" role="status">Ketik minimal 2 huruf, lalu pilih nama yang sesuai.</p><button class="btn-login" type="submit" disabled>Masuk</button></form></div>`;
    const search = document.getElementById("module-name-search"),
      pick = document.getElementById("module-name-pick"),
      results = document.getElementById("module-name-results"),
      status = document.getElementById("module-name-status"),
      form = document.getElementById("module-name-form"),
      submit = form.querySelector('[type="submit"]');
    const closeResults = () => { results.hidden = true; search.setAttribute("aria-expanded", "false"); };
    search.oninput = () => {
      const n = ++lookupGeneration;
      clearTimeout(timer);
      pick.value = "";
      submit.disabled = true;
      results.replaceChildren();
      closeResults();
      if (search.value.trim().length < 2) {
        status.textContent = "Ketik minimal 2 huruf, lalu pilih nama yang sesuai.";
        return;
      }
      status.textContent = "Mencari nama…";
      timer = setTimeout(async () => {
        try {
          const d = await access.rpc("ppg_online_names", { p_query: search.value.trim() });
          if (n !== lookupGeneration) return;
          for (const p of d.people || []) {
            const b = document.createElement("button"), name = document.createElement("b"), group = document.createElement("small");
            b.type = "button";
            b.setAttribute("role", "option");
            name.textContent = p.nama;
            group.textContent = p.group;
            b.append(name, group);
            b.onclick = () => {
              pick.value = p.did; search.value = p.nama;
              closeResults(); submit.disabled = false;
              status.textContent = p.nama + " · " + p.group;
              submit.focus();
            };
            results.append(b);
          }
          results.hidden = !results.children.length;
          search.setAttribute("aria-expanded", String(!results.hidden));
          status.textContent = results.children.length ? "Pilih nama Anda di bawah." : "Nama tidak ditemukan.";
        } catch (e) {
          if (n === lookupGeneration) status.textContent = e.message;
        }
      }, 250);
    };
    search.onkeydown = e => {
      if (e.key === "ArrowDown" && !results.hidden) { e.preventDefault(); results.firstElementChild?.focus(); }
      if (e.key === "Escape") closeResults();
    };
    results.onkeydown = e => {
      if (e.key === "ArrowDown") { e.preventDefault(); e.target.nextElementSibling?.focus(); }
      if (e.key === "ArrowUp") { e.preventDefault(); (e.target.previousElementSibling || search).focus(); }
      if (e.key === "Escape") { closeResults(); search.focus(); }
    };
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      if (!pick.value || submit.disabled) return;
      const n = ++loginGeneration;
      submit.disabled = true;
      try {
        const person = await access.select(pick.value);
        if (n !== loginGeneration || !person) return;
        const entry = await access.gate("ppg", { initial: true });
        if (n !== loginGeneration || !entry) return;
        showModules();
      } catch (e) { status.textContent = e.message; }
      finally { submit.disabled = !pick.value; }
    };
    if (new URLSearchParams(location.search).get("modules") === "1")
      try {
        if (await access.resume()) showModules();
      } catch {
        access.clear();
      }
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
