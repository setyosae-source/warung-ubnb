/* Shared account identity and module-entry lock. Never stores a PIN or private PIN token. */
(function (global) {
  "use strict";
  const SELECTED = "ubnb_module_identity_v13",
    ENTRY = "ubnb_ppg_online_entry_v13";
  let apiURL = "",
    apiKey = "",
    selected = null,
    epoch = 0,
    pending = null,
    dialog = null;
  function configure(url, key) {
    apiURL = url;
    apiKey = key;
  }
  async function rpc(name, args = {}, auth = {}) {
    const token = auth.selected || selected?.token || "";
    const response = await fetch(apiURL + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        apikey: apiKey,
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "x-ubnb-ppg-session": token,
        "x-ubnb-ppg-entry": auth.entry || "",
        "x-ubnb-ppg-pin": auth.pin || "",
      },
      body: JSON.stringify(args),
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok || !data.ok)
      throw Error(data.error || data.message || "Permintaan gagal");
    return data;
  }
  async function select(did) {
    const e = ++epoch;
    const data = await rpc("ppg_online_select", { p_did: did });
    if (e !== epoch) return null;
    selected = data;
    sessionStorage.setItem(SELECTED, JSON.stringify(data));
    sessionStorage.removeItem(ENTRY);
    return data;
  }
  async function resume() {
    let cached;
    try {
      cached = JSON.parse(sessionStorage.getItem(SELECTED) || "null");
    } catch {}
    if (!cached?.token || Date.parse(cached.expires_at) <= Date.now()) {
      clear();
      return null;
    }
    const e = epoch,
      data = await rpc("ppg_online_selected", {}, { selected: cached.token });
    if (e !== epoch) return null;
    selected = { ...cached, ...data };
    return selected;
  }
  function clear() {
    ++epoch;
    selected = null;
    sessionStorage.removeItem(SELECTED);
    sessionStorage.removeItem(ENTRY);
    for (const k of ["dashboard_kelompok_editor_session", "dk_attendance_token", "ubnb_umum_jamaah", "ubnb_login_lock_grant_v89"])
      sessionStorage.removeItem(k);
    for (const k of Object.keys(sessionStorage))
      if (k.startsWith("dk_attendance_unlock_grant_")) sessionStorage.removeItem(k);
    localStorage.removeItem("ubnb_dashboard_last_login_v70");
    if (pending) pending(null);
    pending = null;
    dialog?.remove();
    dialog = null;
  }
  function storedEntry() {
    try {
      return JSON.parse(sessionStorage.getItem(ENTRY) || "null");
    } catch {
      return null;
    }
  }
  function saveEntry(result) {
    if (result && selected)
      sessionStorage.setItem(
        ENTRY,
        JSON.stringify({
          selected: selected.token,
          verified: result.verified === true,
          entry: result.entry_token,
          expires_at: result.expires_at,
          profile: result.profile,
          grant: result.grant_token,
        }),
      );
  }
  function gate(module, { requirePin = false, initial = false, deferSetup = false, purpose = "" } = {}) {
    if (pending)
      return Promise.reject(
        Error("Selesaikan pemeriksaan kunci yang sedang terbuka."),
      );
    return new Promise(async (resolve, reject) => {
      const e = epoch,
        account = selected?.token;
      let finished = false;
      const finish = (result) => {
        if (finished) return;
        finished = true;
        pending = null;
        dialog?.remove();
        dialog = null;
        resolve(result);
      };
      pending = finish;
      try {
        if (!account)
          throw Error("Pilih nama di Dashboard Kelompok terlebih dahulu.");
        const entry = storedEntry();
        if (!requirePin && entry?.entry && entry.verified !== false && entry.selected === account && Date.parse(entry.expires_at) > Date.now()) {
          try {
            const reused = await rpc("ppg_online_access", { p_module: module, p_action: "reuse" }, { entry: entry.entry });
            if (e !== epoch || account !== selected?.token) return finish(null);
            if (module === "ppg") saveEntry(reused);
            return finish(reused);
          } catch {
            if (e !== epoch || account !== selected?.token) return finish(null);
          }
        }
        const st = await rpc("ppg_online_access", { p_module: module });
        if (e !== epoch) {
          finish(null);
          return;
        }
        // Existing server-side skip path is allowed only for an account with no configured lock.
        // Protected actions continue to require verified entry.
        if (!st.enabled && !requirePin && deferSetup) {
          const result = await rpc("ppg_online_access", { p_module: module, p_action: "skip" });
          if (e !== epoch || account !== selected?.token) return finish(null);
          if (module === "ppg") saveEntry(result);
          return finish(result);
        }
        dialog = document.createElement("div");
        dialog.className = "ubnb-module-lock";
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-modal", "true");
        dialog.setAttribute("aria-labelledby", "module-lock-title");
        dialog.innerHTML =
          '<form class="ubnb-module-card"><h2 id="module-lock-title"></h2><p data-description></p><div data-fields></div><p data-error role="alert"></p><div class="ubnb-module-actions"></div></form>';
        document.body.append(dialog);
        const form = dialog.querySelector("form"),
          title = dialog.querySelector("h2"),
          description = dialog.querySelector("[data-description]"),
          fields = dialog.querySelector("[data-fields]"),
          actions = dialog.querySelector(".ubnb-module-actions"),
          error = dialog.querySelector("[data-error]");
        const moduleName = initial ? "Dashboard Kelompok" : module === "ppg" ? "PPG Online" : "Database";
        let setup = false;
        function button(text, action, type = "button") {
          const b = document.createElement("button");
          b.type = type;
          b.textContent = text;
          if (action) b.onclick = action;
          actions.append(b);
          return b;
        }
        const pin = document.createElement("input"),
          confirmation = document.createElement("input");
        for (const input of [pin, confirmation]) {
          input.type = "password";
          input.inputMode = "numeric";
          input.maxLength = 6;
          input.pattern = "[0-9]{6}";
          input.required = true;
        }
        pin.autocomplete = "current-password";
        pin.setAttribute("aria-label", "PIN Kunci Login 6 angka");
        confirmation.autocomplete = "new-password";
        confirmation.setAttribute("aria-label", "Konfirmasi PIN Kunci Login");
        function recoveryForm() {
          setup=false; form.onsubmit=ev=>ev.preventDefault();
          title.textContent="Lupa PIN";
          description.textContent="Ajukan permintaan kepada administrator UBNB. Setelah identitas Anda diverifikasi, administrator memberikan kode reset yang berlaku 15 menit.";
          fields.replaceChildren();actions.replaceChildren();error.textContent="";
          const code=document.createElement("input");code.type="text";code.autocomplete="off";code.maxLength=16;code.placeholder="Kode reset (16 karakter)";code.setAttribute("aria-label","Kode reset");const resetLink=new URLSearchParams(location.hash.slice(1)).get("reset");if(/^[a-f0-9]{16}$/i.test(resetLink||""))code.value=resetLink;
          pin.value=confirmation.value="";pin.placeholder="PIN baru 6 angka";pin.autocomplete="new-password";confirmation.placeholder="Ulangi PIN baru";
          const note=document.createElement("p");note.className="ubnb-recovery-note";note.textContent="Sudah mendapat kode dari administrator? Masukkan kode dan PIN baru di bawah.";
          const wa=document.createElement("a");wa.className="ubnb-recovery-wa";wa.hidden=true;wa.target="_blank";wa.rel="noopener noreferrer";wa.textContent="Kirim permintaan lewat WhatsApp";fields.append(note,wa,code,pin,confirmation);
          const run=async(action)=>{error.textContent="";for(const b of actions.querySelectorAll("button"))b.disabled=true;try{
            if(action==="redeem"&&(!/^[a-f0-9]{16}$/i.test(code.value.trim())||!/^[0-9]{6}$/.test(pin.value)||pin.value!==confirmation.value)){error.textContent="Isi kode reset, PIN baru 6 angka, dan konfirmasi yang sama.";return}
            const result=await rpc("ubnb_pin_recovery",{p_action:action,...(action==="redeem"?{p_code:code.value.trim(),p_pin:pin.value,p_confirm:confirmation.value}:{})});
            if(e!==epoch||account!==selected?.token)return finish(null);
            if(action==="request"){
              if(!/^[a-f0-9]{32}$/.test(result.request_ref||"")||!/^62[0-9]{8,15}$/.test(result.wa||""))throw Error("Tautan WhatsApp belum tersedia.");
              const approval="https://ubnb.pw/dashboard-kelompok.html?pin-approval="+result.request_ref;
              wa.href="https://wa.me/"+result.wa+"?text="+encodeURIComponent("Assalamu'alaikum Pak Tiyo, saya "+selected.name+" ("+selected.group+"). Mohon persetujuan reset PIN Dashboard Kelompok.\n"+approval);
              wa.hidden=false;note.textContent="Permintaan tercatat. Ketuk tombol WhatsApp di bawah dan kirim pesan kepada Pak Tiyo untuk meminta persetujuan.";return
            }
            code.value=pin.value=confirmation.value="";alert("PIN berhasil diperbarui. Silakan masuk kembali dengan PIN baru.");
            finish(null);clear();const u=new URL(location.href);u.searchParams.delete("pin-reset");u.hash="";location.replace(u.href);
          }catch(err){error.textContent=err.message||"Belum dapat diproses."}finally{for(const b of actions.querySelectorAll("button"))b.disabled=false}};
          button("Ajukan permintaan reset",()=>run("request"));
          button("Simpan PIN baru",()=>run("redeem"));
          button("Kembali ke login",()=>{finish(null)});
        }
        function setupForm() {
          setup = true;
          title.textContent = purpose === "face" ? "Buat PIN untuk Registrasi Biometrik" : "Buat PIN Kunci Login";
          description.textContent = purpose === "face"
            ? "Buat PIN 6 angka untuk melindungi registrasi biometrik wajah dan foto profil keluarga. PIN ini juga menjadi Kunci Login akun Anda."
            : "Buat PIN 6 angka untuk melindungi akun " + selected.name + ". PIN yang sama dipakai untuk Database dan PPG Online.";
          fields.replaceChildren(pin, confirmation);
          pin.placeholder = "PIN 6 angka";
          pin.autocomplete = "new-password";
          confirmation.placeholder = "Ulangi PIN";
          actions.replaceChildren();
          button("Simpan PIN", null, "submit");
          button("Batal", () => finish(null));
          pin.focus();
        }
        async function send(action, extra = {}) {
          error.textContent = "";
          for (const b of actions.querySelectorAll("button")) b.disabled = true;
          try {
            const result = await rpc("ppg_online_access", {
              p_module: module,
              p_action: action,
              ...extra,
            });
            if (e !== epoch || account !== selected?.token) {
              finish(null);
              return;
            }
            pin.value = confirmation.value = "";
            if (module === "ppg") saveEntry(result);
            finish(result);
          } catch (err) {
            error.textContent = err.message;
            pin.value = confirmation.value = "";
            for (const b of actions.querySelectorAll("button"))
              b.disabled = false;
          }
        }
        form.onsubmit = (ev) => {
          ev.preventDefault();
          if (!setup && !st.enabled) return;
          if (st.method === "webauthn" && !setup) return;
          send(setup ? "set" : "verify", {
            p_pin: pin.value,
            p_confirm: setup ? confirmation.value : null,
          });
        };
        if (st.enabled) {
          title.textContent = purpose === "face" ? "Verifikasi PIN Registrasi Biometrik" : "Masuk " + moduleName;
          description.textContent = purpose === "face" ? "Masukkan PIN Kunci Login untuk melindungi data biometrik wajah dan foto profil keluarga." : "Akun " + selected.name + " sudah memiliki Kunci Login. Verifikasi untuk melanjutkan.";
          if (st.method === "webauthn") {
            button("Verifikasi biometrik", async () => {
              try {
                const grant = await biometric(selected.did);
                await send("biometric", { p_grant: grant });
              } catch (err) {
                error.textContent = err.message;
              }
            });
          } else {
            pin.placeholder = "PIN 6 angka";
            fields.append(pin);
            button("Masuk", null, "submit");
            button("Lupa PIN", recoveryForm);
            pin.focus();
          }
          button("Batal", () => finish(null));
          if(st.method==="pin"&&new URLSearchParams(location.search).get("pin-reset")==="1"&&/^[a-f0-9]{16}$/i.test(new URLSearchParams(location.hash.slice(1)).get("reset")||""))recoveryForm();
        } else if (purpose === "face" && requirePin) {
          setupForm();
        } else {
          title.textContent = "Lindungi akun sebelum masuk " + moduleName;
          description.textContent = requirePin
            ? "Konsultasi/komunikasi wajib dilindungi PIN agar pembahasan hanya dapat diakses keluarga dan peserta yang berwenang. Buat PIN terlebih dahulu."
            : "Akun " +
              selected.name +
              " belum memiliki Kunci Login. Tanpa PIN, orang lain dapat memilih nama Anda dan mengakses akun ini. Pengingat ini muncul setiap kali masuk modul sampai Anda membuat PIN.";
          button("Set sekarang", setupForm);
          if (!requirePin) button("Set nanti", () => send("skip"));
          button("Kembali", () => finish(null));
        }
        form.addEventListener("keydown", (ev) => {
          if (ev.key === "Escape") finish(null);
        });
      } catch (err) {
        if (!finished) {
          pending = null;
          dialog?.remove();
          dialog = null;
          reject(err);
        }
      }
    });
  }
  async function biometric(did) {
    const edge = async (action, response) => {
      const r = await fetch(apiURL + "/functions/v1/ubnb-login-lock-webauthn", {
        method: "POST",
        headers: {
          apikey: apiKey,
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action,
          did,
          ...(response ? { response } : {}),
        }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw Error(d.error || "Verifikasi biometrik gagal");
      return d;
    };
    const decode = (s) =>
      Uint8Array.from(
        atob(
          s.replace(/-/g, "+").replace(/_/g, "/") +
            "=".repeat((4 - (s.length % 4)) % 4),
        ),
        (c) => c.charCodeAt(0),
      );
    const encode = (b) =>
      btoa(String.fromCharCode(...new Uint8Array(b)))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
    const start = await edge("auth_options"),
      options = start.options;
    options.challenge = decode(options.challenge);
    if (options.allowCredentials)
      options.allowCredentials = options.allowCredentials.map((x) => ({
        ...x,
        id: decode(x.id),
      }));
    const c = await navigator.credentials.get({ publicKey: options });
    if (!c) throw Error("Verifikasi biometrik dibatalkan");
    const result = await edge("auth_verify", {
      id: c.id,
      rawId: encode(c.rawId),
      type: c.type,
      response: {
        clientDataJSON: encode(c.response.clientDataJSON),
        authenticatorData: encode(c.response.authenticatorData),
        signature: encode(c.response.signature),
        userHandle: c.response.userHandle
          ? encode(c.response.userHandle)
          : null,
      },
      clientExtensionResults: c.getClientExtensionResults?.() || {},
    });
    return result.grant_token;
  }
  global.UBNBModuleAccess = {
    configure,
    rpc,
    select,
    resume,
    clear,
    gate,
    storedEntry,
    get identity() {
      return selected;
    },
  };
})(window);
