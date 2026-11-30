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
  menu.innerHTML =
    '<div class="ubnb-module-menu-card"><h1>Pilih modul</h1><p data-name></p><div class="ubnb-module-options"><button data-database><b>Database</b><span>Data jamaah, pengurus, acara dan administrasi sesuai hak akses Anda.</span></button><button data-ppg><b>PPG Online</b><span>Laporan keluarga, kelas KBM dan pembinaan sesuai peran Anda.</span></button></div><p data-status role="status"></p><button data-exit>Keluar akun</button></div>';
  document.body.append(menu);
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
    if (busy) return;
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
    ++loginGeneration;
    ++lookupGeneration;
    const identity = access.identity;
    access.clear();
    if (identity)
      access
        .rpc("ppg_review_logout", {}, { selected: identity.token })
        .catch(() => {});
    sessionStorage.removeItem(DK_EDITOR_SESSION_KEY);
    sessionStorage.removeItem("ubnb_umum_jamaah");
    sessionStorage.removeItem("ubnb_login_lock_grant_v89");
    localStorage.removeItem("ubnb_dashboard_last_login_v70");
    if (DK_ATT_TOKEN)
      sb.rpc("dk_attendance_logout", { p_token: DK_ATT_TOKEN }).catch(() => {});
    DK_ATT_TOKEN = null;
    CU = null;
    location.assign("/dashboard-kelompok.html");
  }
  menu.querySelector("[data-exit]").onclick = logout;
  const oldLogout = window.keluar;
  window.keluar = async () => {
    const identity = access.identity;
    access.clear();
    if (identity)
      access
        .rpc("ppg_review_logout", {}, { selected: identity.token })
        .catch(() => {});
    return oldLogout?.();
  };
  // Attendance continues using the existing grant-aware RPC and original permissions.
  window.dkAttendanceAuthenticate = async () => {
    if (!CU?.did) throw Error("Pilih akun dahulu");
    let grant = sessionStorage.getItem("dk_attendance_unlock_grant_" + CU.did);
    const args = { p_did: CU.did, ...(grant ? { p_unlock_token: grant } : {}) };
    const { data, error } = await sb.rpc("dk_attendance_login_pengurus", args);
    if (error || !data?.ok)
      throw Error(error?.message || data?.error || "Autentikasi Absen ditolak");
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
    wrap.innerHTML =
      '<div class="login-box"><div class="login-logo"><h1>Dashboard Kelompok</h1><p>UBNB Desa Perwira</p></div><form id="module-name-form"><label for="module-name-search">Nama</label><input id="module-name-search" type="text" autocomplete="off" placeholder="Ketik nama Anda" style="width:100%;box-sizing:border-box;font:inherit;padding:12px;margin:8px 0"><label for="module-name-pick">Pilih nama yang sesuai</label><select id="module-name-pick" required style="width:100%;font:inherit;padding:12px;margin:8px 0"><option value="">Ketik minimal 2 huruf</option></select><p id="module-name-status" role="status"></p><button class="btn-login" type="submit">Masuk</button></form><p style="font-size:14px">Kunci Login diperiksa setelah Anda memilih modul.</p></div>';
    const search = document.getElementById("module-name-search"),
      pick = document.getElementById("module-name-pick"),
      status = document.getElementById("module-name-status"),
      form = document.getElementById("module-name-form");
    search.oninput = () => {
      const n = ++lookupGeneration;
      clearTimeout(timer);
      pick.replaceChildren(new Option("Mencari nama…", ""));
      timer = setTimeout(async () => {
        try {
          const q = search.value.trim();
          if (q.length < 2) {
            pick.replaceChildren(new Option("Ketik minimal 2 huruf", ""));
            return;
          }
          const d = await access.rpc("ppg_online_names", { p_query: q });
          if (n !== lookupGeneration) return;
          pick.replaceChildren(new Option("Pilih nama Anda", ""));
          for (const p of d.people)
            pick.add(new Option(p.nama + " · " + p.group, p.did));
          status.textContent = d.people.length ? "" : "Nama tidak ditemukan.";
        } catch (e) {
          if (n === lookupGeneration) status.textContent = e.message;
        }
      }, 250);
    };
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const b = form.querySelector("button"),
        n = ++loginGeneration;
      b.disabled = true;
      try {
        const person = await access.select(pick.value);
        if (n !== loginGeneration || !person) return;
        showModules();
      } catch (e) {
        status.textContent = e.message;
      } finally {
        b.disabled = false;
      }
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
