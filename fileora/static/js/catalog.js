/* Searchable, filterable tool catalogue (homepage + /tools). */
(() => {
  "use strict";

  const toolbar = document.querySelector("[data-catalog-toolbar]");
  const root = document.querySelector("[data-catalog]");
  if (!toolbar || !root) return;

  const search = document.querySelector("[data-catalog-search]", toolbar);
  const chips = Array.from(document.querySelectorAll("[data-catalog-filter]", toolbar));
  const count = document.querySelector("[data-catalog-count]", toolbar);
  const cards = Array.from(document.querySelectorAll("[data-tool-card]", root));
  const groups = Array.from(document.querySelectorAll("[data-catalog-group]", root));
  const empty = document.querySelector("[data-catalog-empty]", root);

  const initial = new URLSearchParams(window.location.search).get("category");
  let category = chips.some((chip) => chip.dataset.catalogFilter === initial) ? initial : "all";
  let query = "";

  const apply = () => {
    let visible = 0;
    cards.forEach((card) => {
      const matchesCategory = category === "all" || card.dataset.toolCategory === category;
      const haystack = `${card.dataset.toolName || ""} ${card.dataset.toolDesc || ""}`;
      const matchesQuery = !query || haystack.includes(query);
      const show = matchesCategory && matchesQuery;
      card.hidden = !show;
      if (show) visible += 1;
    });
    groups.forEach((group) => {
      const any = Array.from(group.querySelectorAll("[data-tool-card]")).some((card) => !card.hidden);
      group.hidden = !any;
    });
    if (count) count.textContent = `${visible} tool${visible === 1 ? "" : "s"}`;
    if (empty) empty.hidden = visible !== 0;
  };

  const setCategory = (value) => {
    category = value;
    chips.forEach((chip) => {
      const active = chip.dataset.catalogFilter === value;
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", String(active));
    });
    const url = new URL(window.location.href);
    if (value === "all") url.searchParams.delete("category");
    else url.searchParams.set("category", value);
    window.history.replaceState({}, "", url);
    apply();
  };

  chips.forEach((chip) => chip.addEventListener("click", () => setCategory(chip.dataset.catalogFilter)));
  search?.addEventListener("input", () => {
    query = search.value.trim().toLowerCase();
    apply();
  });

  setCategory(category);
})();
