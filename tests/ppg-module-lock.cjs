const { JSDOM } = require("jsdom"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const tick = () => new Promise((r) => setImmediate(r));
(async () => {
  const dom = new JSDOM("<body></body>", {
      url: "https://ubnb.pw/ppg-online/",
      runScripts: "outside-only",
    }),
    w = dom.window;
  let enabled = false,
    calls = [];
  w.fetch = async (url, init) => {
    const name = String(url).split("/").pop(),
      a = JSON.parse(init.body);
    calls.push({ name, a });
    let d = { ok: true };
    if (name === "ppg_online_select")
      d = {
        ok: true,
        did: "UAT",
        name: "UAT User",
        token: "selected",
        expires_at: new Date(Date.now() + 3600000).toISOString(),
      };
    if (name === "ppg_online_access") {
      if (!a.p_action)
        d = { ok: true, enabled, method: enabled ? "pin" : null };
      else if (a.p_action === "set" && a.p_pin === a.p_confirm) {
        enabled = true;
        d = {
          ok: true,
          entry_token: "entry",
          pin_token: "private-token",
          verified: true,
          profile: { ok: false },
          expires_at: new Date(Date.now() + 3600000).toISOString(),
        };
      } else if (a.p_action === "verify" && a.p_pin !== "123456")
        d = { ok: false, error: "PIN salah" };
      else
        d = {
          ok: true,
          entry_token: "entry",
          pin_token: enabled ? "private-token" : null,
          verified: enabled,
          expires_at: new Date(Date.now() + 3600000).toISOString(),
        };
    }
    return { ok: true, json: async () => d };
  };
  vm.runInContext(
    fs.readFileSync("assets/js/ubnb-module-access.js", "utf8"),
    dom.getInternalVMContext(),
  );
  const access = w.UBNBModuleAccess;
  access.configure("https://test.invalid", "public");
  await access.select("UAT");
  assert.equal(
    calls.some((x) => x.name === "ppg_online_access"),
    false,
    "Name selection has no PIN stage",
  );
  const buttons = () => [
    ...w.document.querySelectorAll(".ubnb-module-lock button"),
  ];
  const click = (text) =>
    buttons()
      .find((b) => b.textContent === text)
      .click();
  let promise = access.gate("ppg");
  await tick();
  assert(buttons().some((b) => b.textContent === "Set nanti"));
  click("Set nanti");
  assert.equal((await promise).verified, false);
  assert(
    !w.sessionStorage
      .getItem("ubnb_ppg_online_entry_v13")
      .includes("private-token"),
  );
  promise = access.gate("ppg");
  await tick();
  assert(
    buttons().some((b) => b.textContent === "Set sekarang"),
    "Reminder reappears on every entry",
  );
  click("Kembali");
  assert.equal(await promise, null);
  promise = access.gate("ppg", { requirePin: true });
  await tick();
  assert(
    !buttons().some((b) => b.textContent === "Set nanti"),
    "Consultation has no skip",
  );
  click("Set sekarang");
  let inputs = w.document.querySelectorAll(".ubnb-module-lock input");
  inputs[0].value = "123456";
  inputs[1].value = "123456";
  w.document
    .querySelector("form")
    .dispatchEvent(new w.Event("submit", { cancelable: true }));
  assert.equal((await promise).verified, true);
  assert(
    !w.sessionStorage
      .getItem("ubnb_ppg_online_entry_v13")
      .includes("private-token"),
    "PIN token stays in memory",
  );
  assert(
    ![...Array(w.sessionStorage.length)]
      .map((_, i) => w.sessionStorage.getItem(w.sessionStorage.key(i)))
      .join("")
      .includes("123456"),
    "PIN is never stored",
  );
  assert.equal((await access.gate("database")).verified, true, "Verified Dashboard session enters Database without a dialog");
  assert.equal(w.document.querySelector(".ubnb-module-lock"), null);
  promise = access.gate("database", { requirePin: true });
  await tick();
  assert(
    !buttons().some((b) => b.textContent === "Set nanti"),
    "Enabled account PIN is mandatory",
  );
  inputs = w.document.querySelectorAll("input");
  inputs[0].value = "000000";
  w.document
    .querySelector("form")
    .dispatchEvent(new w.Event("submit", { cancelable: true }));
  await tick();
  assert.match(
    w.document.querySelector("[data-error]").textContent,
    /PIN salah/,
  );
  inputs[0].value = "123456";
  w.document
    .querySelector("form")
    .dispatchEvent(new w.Event("submit", { cancelable: true }));
  assert.equal((await promise).verified, true);
  assert.equal((await access.gate("ppg")).verified, true, "Verified session returns to PPG without a dialog");
  promise = access.gate("ppg", { requirePin: true });
  await tick();
  inputs = w.document.querySelectorAll("input");
  inputs[0].value = "123456";
  w.document
    .querySelector("form")
    .dispatchEvent(new w.Event("submit", { cancelable: true }));
  assert.equal((await promise).verified, true, "Same PIN enters PPG");
  promise = access.gate("ppg", { requirePin: true });
  await tick();
  access.clear();
  assert.equal(await promise, null);
  assert.equal(w.document.querySelector(".ubnb-module-lock"), null);
  assert.equal(w.sessionStorage.length, 0);
  console.log(
    "PASS: PIN starts after module selection, repeated setup reminder, Set later, mandatory consultation PIN, same existing account PIN, wrong PIN, cancellation and secret cleanup",
  );
  dom.window.close();
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
