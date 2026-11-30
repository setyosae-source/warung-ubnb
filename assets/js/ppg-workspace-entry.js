(function () {
  "use strict";
  const access = window.UBNBModuleAccess;
  access.configure(SURL, SKEY);
  const hidePortal = () => {
    const p = document?.getElementById("ppg-portal");
    if (p?.classList.contains("show")) p.classList.remove("show");
  };
  window.ppgShowPortal = hidePortal;
  window.ppgChooseDatabase = () =>
    parent.postMessage({ type: "ubnb-ppg-modules" }, location.origin);
  window.ppgBackPortal = () =>
    parent.postMessage({ type: "ubnb-ppg-back" }, location.origin);
  window.keluar = () =>
    parent.postMessage({ type: "ubnb-ppg-logout" }, location.origin);
  async function start() {
    try {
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
      const observer = new MutationObserver(hidePortal);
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
      document.getElementById("login-wrap")?.remove();
      const msg = document.createElement("p");
      msg.textContent = e.message;
      msg.style.cssText = "padding:24px;font:16px system-ui";
      document.body.append(msg);
    }
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
