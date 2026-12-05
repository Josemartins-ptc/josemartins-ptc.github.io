// "A tour": tabs switch the screenshot and its note. Without scripts, all of them show stacked.
(() => {
  const tabs = [...document.querySelectorAll("#tour-tabs [data-shot]")];
  if (!tabs.length) return;
  const shots = [...document.querySelectorAll(".tour-frame .shot")];
  const notes = [...document.querySelectorAll(".tour-notes .note")];

  const show = (name) => {
    tabs.forEach((t) => t.setAttribute("aria-selected", String(t.dataset.shot === name)));
    shots.forEach((s) => s.classList.toggle("on", s.dataset.shot === name));
    notes.forEach((n) => n.classList.toggle("on", n.dataset.shot === name));
  };

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => show(tab.dataset.shot));
    tab.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      const next = tabs[(i + step + tabs.length) % tabs.length];
      next.focus();
      show(next.dataset.shot);
    });
  });

  show(tabs[0].dataset.shot);
})();
