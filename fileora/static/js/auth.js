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

  var googleRoot = document.querySelector("[data-google-auth]");
  if (googleRoot) {
    initGoogleSignIn(googleRoot);
  }

  function initGoogleSignIn(root) {
    var mount = root.querySelector("[data-google-button]");
    var status = root.querySelector("[data-google-status]");
    if (!mount || !status) return;

    var clientId = (root.getAttribute("data-google-client-id") || "").trim();
    var nonce = root.getAttribute("data-google-nonce") || "";
    var next = root.getAttribute("data-google-next") || "";
    var rememberDefault = root.getAttribute("data-google-remember-default") === "true";
    var state = {
      ready: false,
      busy: false,
      popupOpen: false,
      credentialReceived: false,
      timer: null
    };
    var loadingTimer = null;

    function setStatus(message, tone) {
      status.textContent = message || "";
      status.hidden = !message;
      status.className = "auth-google__status" + (tone ? " is-" + tone : "");
      status.setAttribute("role", tone === "error" ? "alert" : "status");
    }

    function setUnavailable(message) {
      clearInterval(loadingTimer);
      setStatus(message, "error");
      mount.innerHTML = "";
      var fallback = document.createElement("span");
      fallback.className = "auth-google__unavailable";
      fallback.textContent = "Continue with Google";
      fallback.setAttribute("aria-disabled", "true");
      mount.appendChild(fallback);
    }

    if (!clientId || !nonce) {
      setUnavailable("Google sign-in is unavailable right now. Use email and password instead.");
      return;
    }

    function handleCredential(response) {
      clearTimeout(state.timer);
      state.popupOpen = false;
      if (state.busy) return;
      if (!response || typeof response.credential !== "string" || !response.credential) {
        setStatus("Google did not return a sign-in credential. Please try again.", "error");
        return;
      }
      state.credentialReceived = true;
      state.busy = true;
      setStatus("Signing you in with Google…", "");

      var meta = document.querySelector('meta[name="csrf-token"]');
      var csrf = meta ? meta.getAttribute("content") || "" : "";
      var checkbox = document.querySelector('input[type="checkbox"][name="remember"]');
      var remember = checkbox ? checkbox.checked : rememberDefault;

      fetch("/auth/google", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf
        },
        body: JSON.stringify({
          credential: response.credential,
          next: next,
          remember: remember
        })
      }).then(function (response) {
        return response.json().catch(function () {
          return null;
        }).then(function (data) {
          return { ok: response.ok, data: data };
        });
      }).then(function (result) {
        if (!result.ok || !result.data || !result.data.ok) {
          throw new Error((result.data && result.data.error) || "Google sign-in failed. Please try again.");
        }
        setStatus("Signed in. Redirecting…", "success");
        window.location.assign(result.data.redirect || "/dashboard");
      }).catch(function (error) {
        state.busy = false;
        state.credentialReceived = false;
        setStatus((error && error.message) || "Google sign-in failed. Please try again.", "error");
      });
    }

    function handleGoogleError() {
      state.busy = false;
      state.popupOpen = false;
      state.credentialReceived = false;
      clearTimeout(state.timer);
      setStatus("Google sign-in could not be completed. Please try again.", "error");
    }

    function handleBlur() {
      if (!state.ready || state.busy) return;
      var interacting = true;
      try {
        interacting = root.matches(":hover") || root.contains(document.activeElement);
      } catch (error) {
        interacting = true;
      }
      if (!interacting) return;
      state.popupOpen = true;
      state.credentialReceived = false;
      setStatus("Waiting for Google sign-in…", "");
    }

    function handleFocus() {
      if (!state.popupOpen) return;
      state.popupOpen = false;
      clearTimeout(state.timer);
      state.timer = setTimeout(function () {
        if (!state.credentialReceived && !state.busy) {
          setStatus("Google sign-in was cancelled. You can try again.", "");
        }
      }, 700);
    }

    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);

    function onLibraryReady() {
      if (!(window.google && window.google.accounts && window.google.accounts.id)) {
        setUnavailable("Google sign-in could not load. Check your connection or use email and password.");
        return;
      }
      try {
        if (typeof window.google.accounts.id.disableAutoSelect === "function") {
          window.google.accounts.id.disableAutoSelect();
        }
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: handleCredential,
          nonce: nonce,
          ux_mode: "popup",
          context: "signin",
          auto_select: false,
          cancel_on_tap_outside: true,
          error_callback: handleGoogleError
        });
        mount.innerHTML = "";
        var available = Math.floor(mount.getBoundingClientRect().width || 360);
        var width = Math.max(200, Math.min(400, available));
        window.google.accounts.id.renderButton(mount, {
          type: "standard",
          theme: "outline",
          size: "large",
          text: "continue_with",
          shape: "rectangular",
          logo_alignment: "left",
          width: width
        });
        state.ready = true;
      } catch (error) {
        setUnavailable("Google sign-in could not start. Reload the page and try again.");
      }
    }

    if (window.google && window.google.accounts && window.google.accounts.id) {
      onLibraryReady();
      return;
    }

    var script = document.querySelector('script[src*="accounts.google.com/gsi/client"]');
    var settled = false;
    function readyOnce() {
      if (settled) return;
      settled = true;
      clearInterval(loadingTimer);
      onLibraryReady();
    }
    if (script) {
      script.addEventListener("load", readyOnce, { once: true });
      script.addEventListener("error", function () {
        if (settled) return;
        settled = true;
        clearInterval(loadingTimer);
        setUnavailable("Google sign-in could not load. Check your connection or use email and password.");
      }, { once: true });
    }
    var started = Date.now();
    loadingTimer = setInterval(function () {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        readyOnce();
      } else if (Date.now() - started > 10000 && !settled) {
        settled = true;
        clearInterval(loadingTimer);
        setUnavailable("Google sign-in could not load. Check your connection or use email and password.");
      }
    }, 120);
  }
})();