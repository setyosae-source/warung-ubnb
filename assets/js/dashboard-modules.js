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
  menu.innerHTML = `<div class="ubnb-module-menu-card"><div class="module-welcome"><div><h1>Selamat Datang</h1><p>Pilih modul yang akan digunakan</p></div><p data-name></p></div><div class="ubnb-module-options"><button data-database><i aria-hidden="true">🗂️</i><b>Database Perwira</b><span>Data jamaah dan pengurus, sensus, acara, absensi kegiatan, pernikahan, serta administrasi Desa Perwira.</span><em>Jamaah · Sensus · Acara · Absensi</em><strong>Masuk Database Perwira</strong></button><button data-ppg><i aria-hidden="true">📚</i><b>PPG Online</b><span>Program Pembinaan Generasi Penerus. Raport keluarga, kelas KBM, kurikulum, dan Chat Konsultasi.</span><em>Raport · KBM · Kehadiran · Kurikulum</em><strong>Masuk PPG Online</strong></button><button type="button" data-attendance hidden><i aria-hidden="true">📷</i><b>Absen Acara</b><span>Kelola sesi absensi kegiatan dan kehadiran jamaah dengan UBAID sesuai lingkup akses.</span><em>Sesi aktif · Biometrik wajah · Riwayat · Terminal</em><strong>Masuk Absen Acara</strong></button></div><p data-status role="status"></p><section class="module-account-tools" aria-label="Pengaturan akun"><div class="module-account-copy"><b>Pengaturan akun</b><span>Kelola biometrik wajah dan foto profil keluarga.</span></div><button type="button" data-face hidden>Biometrik wajah &amp; foto profil</button></section><div class="module-footer"><span>UBNB · Desa Perwira</span><button data-exit>Keluar akun</button></div></div>`;
  document.body.append(menu);
  const message = (text) =>
    (menu.querySelector("[data-status]").textContent = text);
  function showModules() {
    document.getElementById("login-wrap").style.display = "none";
    document.getElementById("app").style.display = "none";
    menu.querySelector("[data-name]").textContent =
      access.identity?.name || CU?.nama || "";
    message(faceStatusUnavailable?"Pemeriksaan status biometrik wajah belum berhasil. Anda dapat mencoba kembali atau melanjutkan ke modul.":"");
    menu.hidden = false;
    const shortcut=menu.querySelector("[data-attendance]");
    shortcut.hidden=true;shortcut.parentElement.classList.remove('has-attendance');
    const e=access.storedEntry();
    if(e?.verified&&access.identity)access.rpc("ubaid_attendance_v2",{p_action:"access",p_data:{}},{entry:e.entry}).then(d=>{if((d.pilot||d.ppg)&&!menu.hidden&&access.storedEntry()?.entry===e.entry){shortcut.hidden=false;shortcut.parentElement.classList.add('has-attendance')}}).catch(()=>{});
    document.documentElement.classList.remove("ppg54-lock-page");
    document.body.classList.remove("ppg54-lock-page");
  }

  // Optional attendance biometrics: server resolves the verified account and rollout scope.
  const faceButton=menu.querySelector("[data-face]");
  let faceDialog=null, faceStatusUnavailable=false;
  async function faceRpc(action="status", did=null, query=null, confirm=null){
    const entry=access.storedEntry();
    if(!entry?.entry) throw Error("Sesi Dashboard perlu dimulai kembali.");
    const response=await window.UBNBSecurity.dashboardFaceRequest({action:"dashboard_face",token:access.identity.token,data:{action,entry:entry.entry,did,query,confirm}});
    const data=await response.json();
    if(!response.ok||!data.ok)throw Error(data.error||"Registrasi biometrik wajah belum tersedia.");
    return data;
  }
  async function faceOnboarding({skip=false}={}){
    if(!access.identity||faceDialog)return true;
    const generation=loginGeneration;
    const same=()=>generation===loginGeneration&&!!access.identity;
    let status;
    try{status=await faceRpc()}catch{
      if(!same())return false;
      faceStatusUnavailable=true;faceButton.textContent="Coba periksa biometrik wajah";faceButton.hidden=false;message("Pemeriksaan status biometrik wajah belum berhasil. Silakan coba kembali.");
      if(skip)return true;
      return new Promise(resolve=>{
        const overlay=document.createElement("div");faceDialog=overlay;
        overlay.className="ubnb-module-lock ubaid-face-dialog";overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");overlay.setAttribute("aria-label","Pemeriksaan biometrik wajah dan foto profil");
        overlay.innerHTML='<div class="ubnb-module-card"><h2>Biometrik Wajah & Foto Profil</h2><p>Belum dapat memeriksa status biometrik wajah dan foto profil. Coba kembali, atau lanjutkan tanpa pemeriksaan.</p><div class="ubnb-module-actions"><button type="button" data-retry>Coba kembali</button><button type="button" data-skip>Lanjut pilihan modul</button></div></div>';
        document.body.append(overlay);
        const close=()=>{overlay.remove();faceDialog=null};
        overlay.querySelector("[data-retry]").onclick=async()=>{close();resolve(same()?await faceOnboarding():false)};
        overlay.querySelector("[data-skip]").onclick=()=>{close();resolve(same())};
        overlay.addEventListener("keydown",e=>{if(e.key==="Escape"){close();resolve(same())}});
      });
    }
    if(!same())return false;
    faceStatusUnavailable=false;message("");faceButton.textContent="Biometrik wajah & foto profil";faceButton.hidden=!status.available;
    if(!status.available)return true;
    if(skip)return true;
    return new Promise(resolve=>{
      let closed=false,working=false;
      const overlay=document.createElement("div");faceDialog=overlay;
      overlay.className="ubnb-module-lock ubaid-face-dialog";overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");overlay.setAttribute("aria-label","Registrasi biometrik wajah dan foto profil");
      const card=document.createElement("div");card.className="ubnb-module-card";
      overlay.append(card);document.body.append(overlay);
      const close=(result=true)=>{if(closed)return;closed=true;overlay.remove();faceDialog=null;resolve(result)};
      const title=document.createElement("h2");title.textContent="Biometrik Wajah & Foto Profil";
      const description=document.createElement("p"),details=document.createElement("div"),error=document.createElement("p"),actions=document.createElement("div");
      description.className="ubaid-face-identity";details.className="ubaid-face-details";error.className="ubaid-face-error";error.setAttribute("role","alert");actions.className="ubnb-module-actions";card.append(title,description,details,error,actions);
      function button(label,fn,variant="secondary"){const b=document.createElement("button");b.type="button";b.className="ubaid-face-action-"+variant;b.textContent=label;b.onclick=async()=>{if(working||!same())return;error.textContent="";try{await fn()}catch(e){error.textContent=e.message||"Tidak dapat diproses.";working=false;for(const x of actions.querySelectorAll("button"))x.disabled=false}};actions.append(b);return b}
      async function invite(person,action){
        const label=action==="profile"?"ambil foto profil":action==="replace"?"ubah biometrik wajah":"daftarkan biometrik wajah";
        if(!window.confirm("Lanjut "+label+" untuk "+person.nama+"? Pastikan orang yang bersangkutan bersedia."))return;
        working=true;for(const x of actions.querySelectorAll("button"))x.disabled=true;
        const d=await faceRpc(action,person.did||null,null,"yes");
        if(!same()||closed)return;
        if(!/^[a-f0-9]{64}$/.test(d.invite_token||""))throw Error("Undangan belum tersedia.");
        location.assign("/ubaid-face-enroll.html?from=dashboard#invite="+d.invite_token);
        close(false);
      }
      function renderPerson(person,self=true){
        details.replaceChildren();actions.replaceChildren();error.textContent="";
        description.textContent=person.nama+" · "+(person.kelompok||person.kelompok_nama||"");
        for(const [label,done,positive,negative] of [["Biometrik wajah (wajib)",person.enrolled,"Terdaftar","Belum terdaftar"],["Foto profil (opsional)",person.has_photo,"Tersedia","Belum tersedia"]]){const row=document.createElement("div");row.className="ubaid-face-status";const name=document.createElement("span"),badge=document.createElement("span");name.textContent=label;badge.className="ubaid-face-badge "+(done?"is-ready":"is-pending");badge.textContent=done?positive:negative;row.append(name,badge);details.append(row)}
        const note=document.createElement("p");note.className="ubaid-face-note";note.textContent="Biometrik wajah wajib dilengkapi untuk absensi UBAID, dengan persetujuan peserta. Foto profil opsional. Metode absensi lain tetap tersedia selama uji coba.";details.append(note);
        if(person.can_register!==false){
          if(!person.enrolled)button("Daftar biometrik wajah",()=>invite(person,"register"),"primary");
          else button("Ubah biometrik wajah",()=>invite(person,"replace"));
          button(person.has_photo?"Ubah foto profil":"Ambil foto profil (opsional)",()=>invite(person,"profile"));
        }else{const p=document.createElement("p");p.className="ubaid-face-note";p.textContent="Pendaftaran membutuhkan orang tua atau wali dewasa yang login dan mendampingi.";details.append(p)}
        if(Array.isArray(status.family))button("Kembali ke daftar keluarga",renderFamily);
        else if(self&&status.can_manage)button("Cari jamaah lain",renderSearch);
        else if(!self)button("Kembali ke daftar keluarga",()=>Array.isArray(status.family)?renderFamily():renderPerson(status,true));
        button("Lanjut ke pilihan modul",()=>close(true),"continue");
      }
      function renderFamily(){
        title.textContent="Kelengkapan Data Keluarga";details.replaceChildren();actions.replaceChildren();error.textContent="";
        const family=status.family||[];
        description.textContent=(status.kelompok||"")+" · "+family.filter(p=>p.enrolled).length+" dari "+family.length+" biometrik terdaftar";
        const guide=document.createElement("p");guide.className="ubaid-face-note";guide.textContent="Biometrik wajah wajib · Foto profil opsional. Pilih anggota keluarga untuk melengkapi data.";details.append(guide);
        for(const person of family){
          const b=document.createElement("button");b.type="button";b.className="ubaid-family-member";
          const n=document.createElement("strong");n.textContent=person.nama+(person.is_self?" (Anda)":"");
          const summary=document.createElement("div");summary.className="ubaid-family-badges";
          for(const [done,label] of [[person.enrolled,person.enrolled?"Biometrik: terdaftar":"Biometrik: belum"],[person.has_photo,person.has_photo?"Foto: ada":"Foto: belum"]]){
            const badge=document.createElement("span");badge.className="ubaid-face-badge "+(done?"is-ready":"is-pending");badge.textContent=label;summary.append(badge);
          }
          b.append(n,summary);b.onclick=()=>{title.textContent="Biometrik Wajah & Foto Profil";renderPerson(person,person.is_self)};details.append(b);
        }
        if(status.can_manage)button("Cari jamaah lain (pengurus)",()=>{title.textContent="Cari jamaah";renderSearch()});
        button("Lanjut ke pilihan modul",()=>close(true),"continue");
      }
      function renderSearch(){
        details.replaceChildren();actions.replaceChildren();
        description.textContent="Pilih jamaah dalam lingkup pengurus UBAID Anda. Pastikan peserta bersedia.";
        const input=document.createElement("input");input.type="search";input.placeholder="Ketik minimal 2 huruf nama";input.autocomplete="off";input.setAttribute("aria-label","Nama jamaah");
        const list=document.createElement("div");details.append(input,list);
        button("Cari nama",async()=>{if(input.value.trim().length<2){error.textContent="Ketik minimal 2 huruf.";return}working=true;try{const r=await faceRpc("people",null,input.value.trim());if(!same()||closed)return;list.replaceChildren();for(const p of r.people||[]){const b=document.createElement("button");b.type="button";b.textContent=p.nama+" · "+p.kelompok_nama;b.onclick=()=>renderPerson(p,false);b.style.cssText="display:block;width:100%;padding:9px;margin:6px 0;text-align:left";list.append(b)}if(!list.children.length)list.textContent="Nama tidak ditemukan."}finally{working=false}});
        button("Kembali ke akun saya",()=>renderPerson(status,true));
        button("Lanjut ke pilihan modul",()=>close(true),"continue");
      }
      function render(){
        if(status.verified){if(Array.isArray(status.family))renderFamily();else renderPerson(status);return}
        description.textContent="Verifikasi Kunci Login untuk memeriksa status dan mendaftarkan biometrik wajah serta foto profil. Anda juga dapat langsung melanjutkan tanpa registrasi.";
        details.replaceChildren();actions.replaceChildren();
        button("Verifikasi Kunci Login",async()=>{overlay.remove();faceDialog=null;try{const entry=await access.gate("ppg",{requirePin:true,initial:true});if(!same()||!entry){close(true);return}status=await faceRpc();if(!same()){close(false);return}faceDialog=overlay;document.body.append(overlay);render()}catch(e){if(same()&&!closed){faceDialog=overlay;document.body.append(overlay)}throw e}});
        button("Lanjut ke pilihan modul",()=>close(true),"continue");
      }
      overlay.addEventListener("keydown",e=>{if(e.key==="Escape")close(true)});
      render();
    });
  }
  faceButton.onclick=()=>faceOnboarding().catch(e=>message(e.message));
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
  menu.querySelector("[data-attendance]").onclick=()=>location.assign("/absen-acara.html");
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
  window.keluar = logout;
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
    bar.append(b); const e=access.storedEntry(); if(e?.verified)access.rpc("ubaid_attendance_v2",{p_action:"access",p_data:{}},{entry:e.entry}).then(d=>{if(!d.pilot&&!d.ppg)return;const a=document.createElement("button");a.className="btn";a.textContent="Absen Acara";a.onclick=()=>location.assign("/absen-acara.html");bar.append(a)}).catch(()=>{});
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
        if(await faceOnboarding() && n===loginGeneration) showModules();
      } catch (e) { status.textContent = e.message; }
      finally { submit.disabled = !pick.value; }
    };
    if (new URLSearchParams(location.search).get("modules") === "1")
      try {
        if (await access.resume()) {const skip=new URLSearchParams(location.search).get('face')==='skip';if(await faceOnboarding({skip}))showModules()}
      } catch {
        access.clear();
      }
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
