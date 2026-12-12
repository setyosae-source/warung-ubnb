(function () {
  "use strict";
  const access = window.UBNBModuleAccess;
  const hidePortal = () => {
    const p = document?.getElementById("ppg-portal");
    if (p?.classList.contains("show")) p.classList.remove("show");
  };
  window.ppgShowPortal = hidePortal;
  window.ppgChooseDatabase = () =>
    location.assign("/dashboard-kelompok.html?modules=1");
  const modesPage = "/ppg-online/?view=modes";
  window.ppgBackPortal = () => location.assign(modesPage);
  window.ppgScopeCancel34 = window.ppgBackPortal;
  window.keluar = () => {
    const selected = access.identity;
    if (selected) sessionStorage.setItem("ubnb_ppg_workspace_logout", selected.token);
    location.replace("/ppg-online/?view=logout");
  };
  async function start() {
    const loading = document.getElementById("ppg-workspace-status");
    try {
      access.configure(SURL, SKEY);
      const selected = await access.resume(),
        entry = access.storedEntry();
      if (!selected || !entry || entry.selected !== selected.token)
        throw Error("Masuk melalui PPG Online terlebih dahulu.");
      const d = await access.rpc(
        "ppg_online_workspace",
        {},
        { entry: entry.entry },
      );
      if (!d.profile?.ok) throw Error("Profil pengelolaan PPG tidak tersedia.");
      CU = profileToDashboardCU(d.profile);
      if (entry.grant)
        sessionStorage.setItem(
          "dk_attendance_unlock_grant_" + CU.did,
          entry.grant,
        );
      // Preserve the existing state sync, menus, role/scope gates, history and curriculum.
      try {
        await dkAttendanceAuthenticate();
      } catch {}
      await init();
      hidePortal();
      window.ppgChoosePPG();
      loading.remove();
      const request = (name, args) => access.rpc(name, args, { entry: entry.entry });
      const permission = await request("ppg_monthly_report_access", {}).catch(() => ({ scopes: [] }));
      const reportScopes = (permission.scopes || []).filter(s => /^PW[1-4]$/.test(s));
      function installOnlineMenu() {
        hidePortal();
        if (!d.profile?.ok) return;
        const menu = document.getElementById("nav39-menu");
        if (!menu || document.getElementById("online-menu")) return;
        const details = document.createElement("details"), title = document.createElement("summary"), b = document.createElement("button");
        details.id = "online-menu";
        title.textContent = "PPG Online";
        b.type = "button";
        b.textContent = "Raport Keluarga & Pribadi";
        b.onclick = () => location.assign("/ppg-online/?view=monthly");
        const chat = document.createElement("button");
        chat.type = "button";
        chat.textContent = "Chat Konsultasi";
        chat.onclick = () => location.assign("/ppg-online/?view=chat");
        details.append(title);
        if (reportScopes.length) details.append(b);
        details.append(chat);
        menu.append(details);
      }
      const faceScript=document.createElement('script');faceScript.src='/assets/js/ubaid-ppg-shared.js?v=3';faceScript.onload=()=>enhance();document.head.append(faceScript);
      function enhance() {
        const faceHost=document.getElementById('ppg-page-dashboard');
        if(faceHost)window.UBAIDPPGShared?.install(faceHost);
        installOnlineMenu();
        const page = document.getElementById("ppg-page-laporan");
        window.UBNBMonthlyRecap?.install(page, reportScopes, request);
      }
      enhance();
      const observer = new MutationObserver(enhance);
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class"],
      });
      window.addEventListener("pagehide", () => observer.disconnect(), {
        once: true,
      });
    } catch (e) {
      if (!loading.isConnected) return;
      loading.querySelector('[role="status"]').textContent =
        e.message || "Ruang kerja PPG Perwira belum dapat dibuka.";
      loading.querySelector("a").hidden = false;
    }
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
