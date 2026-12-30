(function () {
  "use strict";

  document.querySelectorAll("[data-toggle-password]").forEach(function (button) {
    var input = document.getElementById(button.getAttribute("data-toggle-password"));
    if (!input) return;
    button.addEventListener("click", function () {
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      button.classList.toggle("is-active", show);
      button.setAttribute("aria-pressed", show ? "true" : "false");
      button.setAttribute("aria-label", show ? "Hide password" : "Show password");
      input.focus({ preventScroll: true });
    });
  });

  document.querySelectorAll("[data-caps]").forEach(function (input) {
    var field = input.closest(".auth-field");
    var warning = field ? field.querySelector("[data-caps-warning]") : null;
    if (!warning) return;
    function update() {
      var on = typeof input.getModifierState === "function" && input.getModifierState("CapsLock");
      warning.hidden = !on;
    }
    input.addEventListener("input", update);
    input.addEventListener("keyup", update);
    input.addEventListener("keydown", update);
  });

  var strength = document.querySelector("[data-strength]");
  if (strength) {
    var fill = strength.querySelector("[data-strength-fill]");
    var label = strength.querySelector("[data-strength-text]");
    var password = document.getElementById("password");
    if (fill && label && password) {
      var levels = [
        { width: "0%", color: "#e9ebef", text: "Password strength" },
        { width: "22%", color: "#c2413b", text: "Weak — use 8+ characters" },
        { width: "45%", color: "#d97706", text: "Fair — add numbers or symbols" },
        { width: "68%", color: "#b7791f", text: "Good" },
        { width: "86%", color: "#1f6f5c", text: "Strong" },
        { width: "100%", color: "#16655a", text: "Very strong" }
      ];

      function update() {
        var value = password.value;
        var score = 0;
        if (value.length >= 8) score += 1;
        if (value.length >= 12) score += 1;
        if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
        if (/\d/.test(value)) score += 1;
        if (/[^A-Za-z0-9]/.test(value)) score += 1;
        var level = value ? Math.min(levels.length - 1, score) : 0;
        fill.style.width = levels[level].width;
        fill.style.backgroundColor = levels[level].color;
        label.textContent = levels[level].text;
      }

      password.addEventListener("input", update);
      update();
    }
  }

  document.querySelectorAll("form[data-loading-on-submit]").forEach(function (form) {
    form.addEventListener("submit", function () {
      if (form.getAttribute("data-loading") === "1") return;
      form.setAttribute("data-loading", "1");
      var button = form.querySelector("button[type=submit]");
      var label = button ? button.querySelector("[data-submit-label]") : null;
      if (!button || !label) return;
      button.disabled = true;
      label.textContent = label.textContent.trim() + "…";
    });
  });
})();