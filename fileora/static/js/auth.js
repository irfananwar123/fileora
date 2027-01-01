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

  // Animated password shells: track whether the field has a value so the lock
  // icon and glow can respond to the state.
  document.querySelectorAll("[data-password-input]").forEach(function (input) {
    var shell = input.closest("[data-password-shell]");
    if (!shell) return;
    function syncShell() {
      shell.classList.toggle("has-value", input.value.length > 0);
    }
    input.addEventListener("input", syncShell);
    syncShell();
  });

  // Strength system: animated meter, text labels and requirement checklist.
  document.querySelectorAll("[data-strength]").forEach(function (strength) {
    var targetId = strength.getAttribute("data-strength-for") || "password";
    var password = document.getElementById(targetId);
    var fill = strength.querySelector("[data-strength-fill]");
    var text = strength.querySelector("[data-strength-text]");
    var meta = strength.querySelector("[data-strength-label]");
    var bar = strength.querySelector("[data-strength-bar]");
    var rules = strength.querySelectorAll("[data-rule]");
    if (!password || !fill || !text) return;

    var levels = [
      { width: "0%", color: "#cbd5e1", text: "Password strength", label: "Start typing", level: 0 },
      { width: "20%", color: "#dc2626", text: "Weak", label: "Too easy to guess", level: 1 },
      { width: "40%", color: "#ea580c", text: "Fair", label: "Add more variety", level: 2 },
      { width: "60%", color: "#ca8a04", text: "Good", label: "Almost there", level: 3 },
      { width: "80%", color: "#10b981", text: "Strong", label: "Good to go", level: 4 },
      { width: "100%", color: "#1f6f5c", text: "Very strong", label: "Vault-grade", level: 5 }
    ];

    function update() {
      var value = password.value || "";
      var score = 0;
      var hasLength = value.length >= 8;
      var hasCase = /[a-z]/.test(value) && /[A-Z]/.test(value);
      var hasNumber = /\d/.test(value);
      var hasSymbol = /[^A-Za-z0-9]/.test(value);
      if (hasLength) score += 1;
      if (value.length >= 12) score += 1;
      if (hasCase) score += 1;
      if (hasNumber) score += 1;
      if (hasSymbol) score += 1;
      var level = value ? Math.max(1, Math.min(levels.length - 1, score)) : 0;
      var current = levels[level];
      strength.style.setProperty("--strength-color", current.color);
      strength.setAttribute("data-level", String(current.level));
      fill.style.width = current.width;
      fill.style.backgroundColor = current.color;
      text.textContent = current.text;
      if (meta) meta.textContent = current.label;
      if (bar) bar.setAttribute("aria-valuenow", String(current.level));
      rules.forEach(function (item) {
        var rule = item.getAttribute("data-rule");
        var met = false;
        if (rule === "length") met = hasLength;
        else if (rule === "case") met = hasCase;
        else if (rule === "number") met = hasNumber;
        else if (rule === "symbol") met = hasSymbol;
        item.classList.toggle("is-met", Boolean(value) && met);
      });
    }

    password.addEventListener("input", update);
    update();
  });

  // Live confirmation feedback for repeat-password fields.
  document.querySelectorAll("[data-password-match]").forEach(function (confirm) {
    var target = document.getElementById(confirm.getAttribute("data-password-match"));
    var field = confirm.closest(".auth-field");
    var status = field ? field.querySelector("[data-match-status]") : null;
    var shell = confirm.closest("[data-password-shell]");
    if (!target || !status) return;

    function updateMatch() {
      if (!confirm.value) {
        status.hidden = true;
        status.textContent = "";
        status.className = "auth-match";
        if (shell) shell.classList.remove("is-match", "is-mismatch");
        return;
      }
      status.hidden = false;
      if (confirm.value === target.value) {
        status.textContent = "Passwords match";
        status.className = "auth-match is-match";
        if (shell) {
          shell.classList.add("is-match");
          shell.classList.remove("is-mismatch");
        }
      } else {
        status.textContent = "Passwords don't match yet";
        status.className = "auth-match is-error";
        if (shell) {
          shell.classList.add("is-mismatch");
          shell.classList.remove("is-match");
        }
      }
    }

    confirm.addEventListener("input", updateMatch);
    target.addEventListener("input", updateMatch);
    updateMatch();
  });

  // Segmented, secure-styled OTP entry. Six animated boxes feed the hidden
  // field that the form actually submits.
  function initOtp(root) {
    var digits = Array.prototype.slice.call(root.querySelectorAll("[data-otp-digit]"));
    var hidden = root.querySelector("[data-otp-value]");
    var progress = root.querySelector("[data-otp-progress]");
    var status = root.querySelector("[data-otp-status]");
    var statusText = root.querySelector("[data-otp-status-text]");
    var form = root.closest("form");
    if (!digits.length || !hidden) return;

    function setStatus(message, tone) {
      if (status) status.className = "auth-otp__status" + (tone ? " is-" + tone : "");
      if (statusText) statusText.textContent = message;
    }

    function isComplete() {
      return digits.every(function (box) {
        return box.value.length === 1;
      });
    }

    function sync() {
      var code = "";
      var count = 0;
      digits.forEach(function (box, index) {
        box.value = (box.value || "").replace(/\D/g, "").slice(0, 1);
        code += box.value;
        var filled = box.value !== "";
        if (filled) count += 1;
        box.classList.toggle("is-filled", filled);
        box.setAttribute(
          "aria-label",
          "Digit " + (index + 1) + " of " + digits.length + (filled ? ", entered" : ", empty")
        );
      });
      hidden.value = code;
      var complete = isComplete();
      root.classList.toggle("is-complete", complete);
      if (progress) progress.style.width = (count / digits.length) * 100 + "%";
      if (complete) setStatus("Code complete — ready to verify", "success");
      else if (count > 0) setStatus(count + " of " + digits.length + " digits entered", "active");
      else setStatus("Enter the 6-digit code from your email", "");
      return complete;
    }

    function distribute(text, startIndex) {
      var chars = String(text || "").replace(/\D/g, "").split("");
      if (!chars.length) return;
      var index = startIndex;
      for (var i = 0; i < chars.length && index < digits.length; i += 1) {
        digits[index].value = chars[i];
        index += 1;
      }
      var focusIndex = index < digits.length ? index : digits.length - 1;
      digits[focusIndex].focus();
      if (digits[focusIndex].select) digits[focusIndex].select();
      sync();
    }

    digits.forEach(function (box, index) {
      box.addEventListener("input", function () {
        var raw = box.value.replace(/\D/g, "");
        if (raw.length > 1) {
          distribute(raw, index);
          return;
        }
        box.value = raw;
        sync();
        if (raw && index < digits.length - 1) {
          digits[index + 1].focus();
          if (digits[index + 1].select) digits[index + 1].select();
        }
      });

      box.addEventListener("keydown", function (event) {
        if (event.key === "Backspace") {
          event.preventDefault();
          if (box.value) {
            box.value = "";
            sync();
          } else if (index > 0) {
            digits[index - 1].value = "";
            digits[index - 1].focus();
            sync();
          }
        } else if (event.key === "ArrowLeft") {
          if (index > 0) {
            event.preventDefault();
            digits[index - 1].focus();
            if (digits[index - 1].select) digits[index - 1].select();
          }
        } else if (event.key === "ArrowRight") {
          if (index < digits.length - 1) {
            event.preventDefault();
            digits[index + 1].focus();
            if (digits[index + 1].select) digits[index + 1].select();
          }
        } else if (event.key === "Delete") {
          event.preventDefault();
          box.value = "";
          sync();
        } else if (
          event.key.length === 1 &&
          !/\d/.test(event.key) &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          event.preventDefault();
        }
      });

      box.addEventListener("paste", function (event) {
        var clipboard = event.clipboardData || window.clipboardData;
        var text = clipboard ? clipboard.getData("text") : "";
        var onlyDigits = String(text || "").replace(/\D/g, "");
        if (!onlyDigits) return;
        event.preventDefault();
        distribute(onlyDigits, index);
      });

      box.addEventListener("focus", function () {
        if (box.select) box.select();
      });
    });

    if (form) {
      form.addEventListener(
        "submit",
        function (event) {
          if (sync()) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          setStatus("Enter all " + digits.length + " digits to continue", "error");
          root.classList.remove("is-shaking");
          void root.offsetWidth;
          root.classList.add("is-shaking");
          window.setTimeout(function () {
            root.classList.remove("is-shaking");
          }, 600);
          var firstEmpty = digits.find(function (box) {
            return !box.value;
          });
          (firstEmpty || digits[0]).focus();
        },
        true
      );
    }

    sync();
  }

  document.querySelectorAll("[data-otp]").forEach(initOtp);

  // Resend cooldown mirrors the server-side cooldown so the button never
  // encourages rapid repeated requests. No code is ever printed or logged.
  document.querySelectorAll("[data-resend-form]").forEach(function (form) {
    var button = form.querySelector("[data-resend-button]");
    var label = form.querySelector("[data-resend-label]");
    var status = document.querySelector("[data-resend-status]");
    var cooldown = parseInt(form.getAttribute("data-cooldown") || "0", 10);
    if (!button || !label || !(cooldown > 0)) return;
    var remaining = form.getAttribute("data-start-cooldown") === "true" ? cooldown : 0;
    var timer = null;

    function render() {
      if (remaining > 0) {
        button.disabled = true;
        button.setAttribute("aria-disabled", "true");
        label.textContent = "Send a new code in " + remaining + "s";
        if (status) {
          status.textContent = "New code sent. You can request another in " + remaining + " seconds.";
        }
      } else {
        button.disabled = false;
        button.removeAttribute("aria-disabled");
        label.textContent = "Send a new code";
        if (status) status.textContent = "";
      }
    }

    function tick() {
      remaining -= 1;
      render();
      if (remaining <= 0) {
        window.clearInterval(timer);
        timer = null;
      }
    }

    form.addEventListener("submit", function (event) {
      if (button.disabled) {
        event.preventDefault();
        return;
      }
      remaining = cooldown;
      render();
      if (!timer) timer = window.setInterval(tick, 1000);
    });

    render();
    if (remaining > 0) timer = window.setInterval(tick, 1000);
  });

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
        window.location.assign(result.data.redirect || "/");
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
