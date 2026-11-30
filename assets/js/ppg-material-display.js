(function () {
  "use strict";
  const classAliases = new Map([
    ["Kelas A", "Cabe Rawit Tahap A"],
    ["Kelas B", "Cabe Rawit Tahap B"],
    ["Kelas C", "Cabe Rawit Tahap C"],
    ["Remaja", "Remaja & Usia Nikah"],
    ["Dewasa", "Remaja & Usia Nikah"],
    ["Usia Nikah", "Remaja & Usia Nikah"],
    ["Remaja & Dewasa", "Remaja & Usia Nikah"],
  ]);

  function classKey(value) {
    const name = typeof value === "string" ? value.trim() : "";
    return classAliases.get(name) || name;
  }

  function materialText(value) {
    if (Array.isArray(value)) return value.map(materialText).filter(Boolean).join("\n");
    const text = value && typeof value === "object" ? value.text : value;
    if (typeof text === "string") return text.trim() ? text : "";
    return typeof text === "number" ? String(text) : "";
  }

  function generalForClass(session, className) {
    const key = classKey(className);
    const lessons = (session.classLearning || []).filter(lesson =>
      key && classKey(lesson.className) === key,
    );
    return materialText(lessons.flatMap(lesson => lesson.generalMaterials || [])) ||
      materialText(session.generalMaterials);
  }

  function byClass(lessons) {
    return (lessons || []).map(lesson => {
      const material = materialText(lesson.generalMaterials);
      const note = materialText(lesson.generalNote);
      if (!material && !note) return "";
      return [lesson.className, material, note && "Catatan umum: " + note]
        .filter(Boolean).join("\n");
    }).filter(Boolean).join("\n\n");
  }

  window.UBNBPPGMaterialDisplay = { classKey, materialText, generalForClass, byClass };
})();
