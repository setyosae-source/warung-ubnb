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
  const approvalParam=new URLSearchParams(location.search).get("pin-approval");
  let pendingApproval=/^[a-f0-9]{32}$/.test(approvalParam||"")?approvalParam:null;
  const menu = document.createElement("section");
  menu.id = "ubnb-module-menu";
  menu.hidden = true;
  menu.innerHTML = `<div class="ubnb-module-menu-card"><div class="module-welcome"><div><h1>Selamat Datang</h1><p>Pilih modul yang akan digunakan</p></div><p data-name></p></div><section class="module-account-tools" aria-label="Pengaturan akun"><button type="button" data-face hidden><i aria-hidden="true">⚙</i><span><b>Pengaturan Akun</b><small>Biometrik wajah &amp; foto profil</small></span><strong aria-hidden="true">›</strong></button><button type="button" data-pin-admin hidden>Kelola permintaan reset PIN <span aria-hidden="true">›</span></button></section><p data-status role="status"></p><div class="ubnb-module-options"><button type="button" data-database><i aria-hidden="true">🗂️</i><b>Database Perwira</b><span>Jamaah, sensus &amp; administrasi</span><strong>Masuk <span aria-hidden="true">›</span></strong></button><button type="button" data-ppg><i aria-hidden="true">📚</i><b>PPG Online</b><span>KBM, raport &amp; kehadiran</span><strong>Masuk <span aria-hidden="true">›</span></strong></button><button type="button" data-attendance hidden><i aria-hidden="true">📷</i><b>Absen Acara</b><span>Sesi absensi &amp; rekap UBAID</span><strong>Masuk <span aria-hidden="true">›</span></strong></button></div><div class="module-footer"><span>UBNB · Desa Perwira</span><button data-exit>Keluar akun</button></div></div>`;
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
    const pinAdmin=menu.querySelector("[data-pin-admin]");pinAdmin.hidden=true;
    if(e?.verified&&access.identity)access.rpc("ubnb_pin_recovery",{p_action:"admin_status"},{entry:e.entry}).then(d=>{if(!menu.hidden&&access.storedEntry()?.entry===e.entry){if(d.admin){pinAdmin.hidden=false;if(pendingApproval)pinAdmin.click()}else if(pendingApproval){message("Tautan persetujuan hanya dapat dibuka oleh administrator UBNB.")}}}).catch(()=>{});
    document.documentElement.classList.remove("ppg54-lock-page");
    document.body.classList.remove("ppg54-lock-page");
  }

  menu.querySelector("[data-pin-admin]").onclick=async()=>{
    const entry=access.storedEntry();if(!entry?.verified)return;
    const focusRef=pendingApproval;pendingApproval=null;
    if(focusRef){const u=new URL(location.href);u.searchParams.delete("pin-approval");history.replaceState(history.state,"",u.href)}
    const overlay=document.createElement("div");overlay.className="ubnb-module-lock ubaid-face-dialog";overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");overlay.setAttribute("aria-label","Permintaan reset PIN");
    const panel=document.createElement("div");panel.className="ubnb-module-card ubnb-recovery-admin";overlay.append(panel);document.body.append(overlay);
    const title=document.createElement("h2");title.textContent="Permintaan Reset PIN";
    const note=document.createElement("p");note.textContent="Verifikasi identitas jamaah terlebih dahulu. Berikan kode hanya kepada pemilik akun.";
    const list=document.createElement("div"),error=document.createElement("p"),footer=document.createElement("div");error.setAttribute("role","alert");error.className="ubaid-face-error";footer.className="ubnb-module-actions";panel.append(title,note,list,error,footer);
    let active=true,busy=false;const close=()=>{active=false;overlay.remove()};
    function btn(label,fn,host=footer){const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=async()=>{if(busy||!active)return;try{busy=true;error.textContent="";await fn()}catch(e){error.textContent=e.message||"Belum dapat diproses."}finally{busy=false}};host.append(b);return b}
    const call=(action,did=null)=>access.rpc("ubnb_pin_recovery",{p_action:action,p_did:did},{entry:entry.entry});
    async function refresh(){const r=await call("list",focusRef);if(!active)return;list.replaceChildren();for(const q of r.requests||[]){const row=document.createElement("div");row.className="ubnb-recovery-row";const name=document.createElement("strong"),meta=document.createElement("p"),actions=document.createElement("div");name.textContent=q.nama;meta.textContent=q.kelompok_nama+" · "+(q.status==="issued"?"Kode sudah diterbitkan":"Menunggu verifikasi");actions.className="ubnb-module-actions";row.append(name,meta,actions);list.append(row);if(q.status==="pending"){btn("Terbitkan kode",async()=>{if(!confirm("Identitas "+q.nama+" sudah diperiksa dan disetujui?"))return;const d=await call("issue",q.request_ref);if(!active)return;row.replaceChildren(name,meta);meta.textContent="Kode satu kali pakai · berlaku 15 menit";const code=document.createElement("p");code.className="ubnb-reset-code";const resetLink="https://ubnb.pw/dashboard-kelompok.html?pin-reset=1#reset="+encodeURIComponent(d.code);code.textContent=resetLink;row.append(code);const tip=document.createElement("p");tip.textContent="Salin tautan sekarang dan kirim melalui WhatsApp pribadi kepada jamaah. Tautan tidak dapat ditampilkan ulang.";row.append(tip);btn("Salin link reset PIN",async()=>{await navigator.clipboard.writeText(resetLink);tip.textContent="Tautan disalin. Kirim kepada jamaah melalui WhatsApp."},row)},actions);btn("Tolak",async()=>{if(confirm("Tolak permintaan "+q.nama+"?")){await call("reject",q.request_ref);await refresh()}},actions)}}if(!list.children.length){const p=document.createElement("p");p.textContent="Belum ada permintaan reset PIN.";list.append(p)}}
    btn("Perbarui daftar",refresh);btn("Tutup",close);overlay.addEventListener("keydown",e=>{if(e.key==="Escape")close()});
    try{busy=true;await refresh()}catch(e){error.textContent=e.message||"Belum dapat memeriksa permintaan."}finally{busy=false}
  };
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
      faceStatusUnavailable=true;faceButton.querySelector("small").textContent="Coba periksa biometrik wajah";faceButton.hidden=false;message("Pemeriksaan status biometrik wajah belum berhasil. Silakan coba kembali.");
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
    faceStatusUnavailable=false;message("");faceButton.querySelector("small").textContent="Biometrik wajah & foto profil";faceButton.hidden=!status.available;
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
      function button(label,fn,variant="secondary"){const b=document.createElement("button");b.type="button";b.className="ubaid-face-action-"+variant;b.textContent=label;b.onclick=async()=>{if(working||!same())return;error.textContent="";try{await fn()}catch(e){error.textContent=e.message||"Tidak dapat diproses.";working=false;for(const x of card.querySelectorAll("button"))x.disabled=false}};actions.append(b);return b}
      async function invite(person,action){
        const label=action==="profile"?"ambil foto profil":action==="replace"?"ubah biometrik wajah":"daftarkan biometrik wajah";
        if(!window.confirm("Lanjut "+label+" untuk "+person.nama+"? Pastikan orang yang bersangkutan bersedia."))return;
        working=true;for(const x of card.querySelectorAll("button"))x.disabled=true;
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
        const note=document.createElement("p");note.className="ubaid-face-note";note.textContent="Biometrik wajah wajib dilengkapi untuk absensi UBAID, dengan persetujuan peserta. Foto profil opsional. Metode absensi lain tetap tersedia selama uji coba.";details.append(note);if(person.needs_update){const update=document.createElement("p");update.className="ubaid-face-note";update.style.color="#8c5a09";update.textContent="Untuk meningkatkan akurasi pembacaan biometrik, perlu dilakukan update pengambilan biometrik terbaru.";details.append(update)}
        if(person.can_register!==false){
          if(!person.enrolled)button("Daftar biometrik wajah",()=>invite(person,"register"),"primary");
          else button(person.needs_update?"Perbarui biometrik wajah (Gen2)":"Ubah biometrik wajah",()=>invite(person,"replace"),person.needs_update?"primary":undefined);
          if(person.can_profile!==false)button(person.has_photo?"Ubah foto profil":"Ambil foto profil (opsional)",()=>invite(person,"profile"));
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
        const guide=document.createElement("p");guide.className="ubaid-face-note";guide.textContent="Biometrik wajah wajib · Foto profil opsional. Ketuk kolom untuk menambah atau mengubah data.";details.append(guide);if(family.some(p=>p.needs_update)){const notice=document.createElement("p");notice.className="ubaid-face-note";notice.style.color="#8c5a09";notice.textContent="Untuk meningkatkan akurasi pembacaan biometrik, perlu dilakukan update pengambilan biometrik terbaru.";details.append(notice)}
        const table=document.createElement("table");table.className="ubaid-family-table";
        const head=document.createElement("thead"),hr=document.createElement("tr");
        for(const label of ["No.","Nama","Biometrik","Foto profil"]){const th=document.createElement("th");th.scope="col";th.textContent=label;hr.append(th)}
        head.append(hr);table.append(head);
        const body=document.createElement("tbody");
        function cellAction(person,kind){
          const cell=document.createElement("td"),done=kind==="face"?person.enrolled:person.has_photo;
          const needsUpdate=kind==="face"&&person.needs_update===true;const b=document.createElement("button");b.type="button";b.className="ubaid-family-action "+(done&&!needsUpdate?"is-ready":"is-pending");
          const state=document.createElement("span");state.textContent=needsUpdate?"Gen1":done?(kind==="face"?(person.gen2_ready?"Gen2":"Terdaftar"):"Ada"):"Belum";
          const action=document.createElement("strong");action.textContent=needsUpdate?"Perbarui":done?"Ubah":"Tambah";
          b.append(state,action);
          b.setAttribute("aria-label",(done?"Ubah ":"Tambahkan ")+(kind==="face"?"biometrik wajah":"foto profil")+" "+person.nama);
          b.onclick=async()=>{if(working||!same())return;error.textContent="";if(person.can_register===false){error.textContent="Pendaftaran "+person.nama+" membutuhkan orang tua atau wali dewasa yang login dan mendampingi.";return}try{await invite(person,kind==="face"?(done?"replace":"register"):"profile")}catch(e){error.textContent=e.message||"Belum dapat diproses.";working=false;for(const x of card.querySelectorAll("button"))x.disabled=false}};
          cell.append(b);return cell;
        }
        family.forEach((person,index)=>{
          const tr=document.createElement("tr"),no=document.createElement("td"),name=document.createElement("td");
          no.textContent=String(index+1);
          const n=document.createElement("b");n.textContent=person.nama+(person.is_self?" (Anda)":"");name.append(n);
          const tags=[person.family_role,person.status_sambung==="Pindah Sementara"?"Sementara":null].filter(Boolean);
          if(tags.length){const sm=document.createElement("small");sm.textContent=tags.join(" · ");name.append(sm)}
          tr.append(no,name,cellAction(person,"face"),cellAction(person,"profile"));body.append(tr);
        });
        table.append(body);details.append(table);
        if(!family.length){const p=document.createElement("p");p.className="ubaid-face-note";p.textContent="Belum ada anggota keluarga yang tersedia.";details.append(p)}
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
        description.textContent="Untuk mengelola biometrik wajah dan foto profil keluarga, buat PIN Kunci Login jika belum memiliki, atau verifikasi PIN yang sudah ada.";
        details.replaceChildren();actions.replaceChildren();
        button("Buat / verifikasi PIN",async()=>{overlay.remove();faceDialog=null;try{const entry=await access.gate("ppg",{requirePin:true,initial:true,purpose:"face"});if(!same()||!entry){close(true);return}status=await faceRpc();if(!same()){close(false);return}faceDialog=overlay;document.body.append(overlay);render()}catch(e){if(same()&&!closed){faceDialog=overlay;document.body.append(overlay)}throw e}});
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
      const result = await access.gate("database",{deferSetup:true});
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
    const explicitFaceRequest=new URLSearchParams(location.search).get('face')==='register';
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
        const entry = await access.gate("ppg", { initial: true, deferSetup:true });
        if (n !== loginGeneration || !entry) return;
        if(await faceOnboarding({skip:(!entry.verified&&!explicitFaceRequest)||!!pendingApproval}) && n===loginGeneration) showModules();
      } catch (e) { status.textContent = e.message; }
      finally { submit.disabled = !pick.value; }
    };
    if (new URLSearchParams(location.search).get("modules") === "1")
      try {
        if (await access.resume()) {const skip=new URLSearchParams(location.search).get('face')==='skip'||!!pendingApproval||(!access.storedEntry()?.verified&&!explicitFaceRequest);if(await faceOnboarding({skip}))showModules()}
      } catch {
        access.clear();
      }
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
