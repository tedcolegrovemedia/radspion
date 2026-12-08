/**
 * Secure transmission modal — progress animation + outcome panel.
 *
 * Usage (step 3+): RadspionTransmission.transmit({
 *   preset: RadspionTransmission.PRESET.CLEARANCE_CODE,
 *   request: () => fetch(...).then(r => r.json()),
 *   renderOutcome: (data, outcomeEl) => { ... },
 * });
 *
 * Field-data file uploads add `upload: { name, run(onProgress) -> Promise,
 * failure }`. The modal first shows an "Uploading" bar driven by `run`'s
 * progress (0-100), then "Processing" steps while `request(uploadResult)`
 * runs, then the outcome. If `run` rejects, `failure` is shown as the outcome.
 */
(function (global) {
  "use strict";

  const PRESET = {
    CLEARANCE_CODE: "clearanceCode",
    COMPLETION_DATA: "completionData",
  };

  const PRESETS = {
    [PRESET.CLEARANCE_CODE]: {
      title: "Requesting clearance",
      introText: "Initializing secure channel…",
      dataLabel: "clearance code",
    },
    [PRESET.COMPLETION_DATA]: {
      title: "Transmitting field data",
      introText: "Compressing and Encrypting data",
      dataLabel: "field data",
    },
  };

  /** Target ~3s; each delay is jittered independently. */
  const TIMING = {
    introHoldMs: 800,
    stepMs: 500,
    tailMs: 400,
    finalizeMs: 220,
    jitterSpread: 0.18,
  };

  const STEP_WIDTHS = [22, 48, 72, 90];

  /** Hold the upload bar at least this long so a small file doesn't flash. */
  const UPLOAD_MIN_MS = 900;

  /** "Processing" the uploaded file, in place of the plain data steps. */
  function buildUploadSteps() {
    return [
      { text: "Verifying file integrity…", width: STEP_WIDTHS[0] },
      { text: "Decrypting contents…", width: STEP_WIDTHS[1] },
      { text: "Extracting field data…", width: STEP_WIDTHS[2] },
      { text: "Checking agency records…", width: STEP_WIDTHS[3] },
    ];
  }

  /** Forms that submit clearance / data behind the modal. */
  const SUBMIT_FORM_SELECTOR =
    ".clearance-form, .clearance-confirm-form, .recovered-data-form";

  function prefersReducedMotion() {
    return global.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function jitter(ms) {
    const spread = TIMING.jitterSpread;
    const delta = ms * spread * (Math.random() * 2 - 1);
    return Math.max(0, Math.round(ms + delta));
  }

  function delay(ms) {
    return new Promise(function (resolve) {
      global.setTimeout(resolve, ms);
    });
  }

  function buildSteps(dataLabel) {
    return [
      { text: "Initiating secure connection…", width: STEP_WIDTHS[0] },
      { text: "Establishing agent identity…", width: STEP_WIDTHS[1] },
      { text: "Transferring " + dataLabel + "…", width: STEP_WIDTHS[2] },
      { text: "Checking agency records…", width: STEP_WIDTHS[3] },
    ];
  }

  function TransmissionModal(root) {
    this.root = root;
    this.progress = root.querySelector("[data-transmission-progress]");
    this.outcome = root.querySelector("[data-transmission-outcome]");
    this.heading = root.querySelector("[data-transmission-heading]");
    this.stepEl = root.querySelector("[data-transmission-step]");
    this.barEl = root.querySelector("[data-transmission-bar-fill]");
    this._busy = false;
    this._boundOk = this._onOkClick.bind(this);
    this._boundKeydown = this._onKeydown.bind(this);
    root.addEventListener("click", this._boundOk);
  }

  TransmissionModal.prototype._setPageFormsDisabled = function (disabled) {
    const forms = global.document.querySelectorAll(SUBMIT_FORM_SELECTOR);
    forms.forEach(function (form) {
      const controls = form.querySelectorAll("input, button, select, textarea");
      controls.forEach(function (el) {
        if (disabled) {
          if (!el.disabled) {
            el.disabled = true;
            el.setAttribute("data-transmission-modal-disabled", "");
          }
        } else if (el.hasAttribute("data-transmission-modal-disabled")) {
          el.disabled = false;
          el.removeAttribute("data-transmission-modal-disabled");
        }
      });
    });
  };

  TransmissionModal.prototype._onKeydown = function (event) {
    if (!this._busy || this.root.hidden || event.key !== "Enter") {
      return;
    }
    if (!this.outcome.hidden) {
      const ok = this.outcome.querySelector(".transmission-modal__ok");
      if (ok) {
        event.preventDefault();
        event.stopPropagation();
        ok.click();
      }
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  TransmissionModal.prototype._onOkClick = function (event) {
    if (!event.target.closest(".transmission-modal__ok")) {
      return;
    }
    this.close();
  };

  TransmissionModal.prototype._requireElements = function () {
    return Boolean(
      this.progress && this.outcome && this.heading && this.stepEl && this.barEl,
    );
  };

  TransmissionModal.prototype.open = function (introText) {
    if (!this._requireElements()) {
      return;
    }
    this._busy = true;
    this._setPageFormsDisabled(true);
    global.document.addEventListener("keydown", this._boundKeydown, true);
    this.root.hidden = false;
    global.document.body.classList.add("has-transmission-modal");
    this.progress.hidden = false;
    this.outcome.hidden = true;
    this.outcome.replaceChildren();
    this.barEl.style.width = "0%";
    if (introText) {
      this.stepEl.textContent = introText;
    }
  };

  TransmissionModal.prototype.close = function () {
    this.root.hidden = true;
    global.document.body.classList.remove("has-transmission-modal");
    global.document.removeEventListener("keydown", this._boundKeydown, true);
    this._setPageFormsDisabled(false);
    this._busy = false;
  };

  TransmissionModal.prototype._applyPreset = function (presetKey) {
    const preset = PRESETS[presetKey];
    if (!preset) {
      throw new Error("Unknown transmission preset: " + presetKey);
    }
    this.heading.textContent = preset.title;
    return preset;
  };

  TransmissionModal.prototype._showOutcome = function (renderOutcome, result) {
    this.progress.hidden = true;
    this.outcome.hidden = false;
    renderOutcome(result, this.outcome);
    const ok = this.outcome.querySelector(".transmission-modal__ok");
    if (ok) {
      ok.focus();
    }
  };

  TransmissionModal.prototype._runDataPrepPhase = function () {
    const self = this;
    const prepText = PRESETS[PRESET.COMPLETION_DATA].introText;

    return new Promise(function (resolve) {
      self.stepEl.textContent = prepText;
      self.barEl.style.transition = "width 0.6s ease";
      self.barEl.style.width = "0%";

      global.setTimeout(function () {
        self.barEl.style.width = "100%";
        global.setTimeout(function () {
          self.barEl.style.transition = "none";
          self.barEl.style.width = "0%";
          global.setTimeout(resolve, 150);
        }, 600);
      }, 400);
    });
  };

  TransmissionModal.prototype._runProgressSteps = function (steps) {
    const self = this;

    return (async function () {
      await delay(jitter(TIMING.introHoldMs));

      for (let i = 0; i < steps.length; i += 1) {
        const step = steps[i];
        self.stepEl.textContent = step.text;
        self.barEl.style.width = step.width + "%";
        await delay(jitter(TIMING.stepMs));
      }

      await delay(jitter(TIMING.tailMs));
      self.barEl.style.width = "100%";
      await delay(TIMING.finalizeMs);
    })();
  };

  TransmissionModal.prototype.runProgress = function (presetKey, options) {
    options = options || {};
    const self = this;
    const preset = this._applyPreset(presetKey);
    const steps = options.steps || buildSteps(preset.dataLabel);
    if (options.title) {
      this.heading.textContent = options.title;
    }
    if (options.introText) {
      this.stepEl.textContent = options.introText;
    }

    return new Promise(function (resolve) {
      if (!self._requireElements()) {
        resolve();
        return;
      }

      if (prefersReducedMotion()) {
        resolve();
        return;
      }

      (async function () {
        if (presetKey === PRESET.COMPLETION_DATA && !options.skipPrep) {
          await self._runDataPrepPhase();
        }

        self.barEl.style.transition = "";
        await self._runProgressSteps(steps);
        resolve();
      })();
    });
  };

  /**
   * Upload phase: the bar follows `upload.run`'s progress, ramped over
   * UPLOAD_MIN_MS (never ahead of the real figure) so it reads as an upload.
   * Resolves with run's result; rejects if run does.
   */
  TransmissionModal.prototype._runUpload = function (upload, reduced) {
    const self = this;
    const name = upload.name || "file";
    this.heading.textContent = "Uploading field data";
    this.barEl.style.transition = "none";

    let real = 0;
    let shown = -1;
    const started = global.performance.now();

    function update() {
      const ramp = reduced ? 1 : (global.performance.now() - started) / UPLOAD_MIN_MS;
      const percent = Math.min(real, Math.floor(Math.min(1, ramp) * 100));
      if (percent !== shown) {
        shown = percent;
        self.stepEl.textContent = "Uploading " + name + "… " + percent + "%";
        self.barEl.style.width = percent + "%";
      }
    }

    update();
    const ticker = global.setInterval(update, 30);

    return Promise.resolve()
      .then(function () {
        return upload.run(function (percent) {
          real = Math.max(real, Math.min(100, percent));
        });
      })
      .then(async function (result) {
        real = 100;
        while (shown < 100) {
          await delay(30);
        }
        global.clearInterval(ticker);
        await delay(reduced ? 0 : jitter(TIMING.tailMs));
        // Reset for the processing bar.
        self.barEl.style.width = "0%";
        await delay(30);
        self.barEl.style.transition = "";
        return result;
      })
      .catch(function (error) {
        global.clearInterval(ticker);
        self.barEl.style.transition = "";
        throw error;
      });
  };

  /**
   * Run request and progress in parallel; reveal outcome only after both finish,
   * and never before the progress animation completes (unless reduced motion).
   */
  TransmissionModal.prototype.transmit = function (options) {
    const presetKey = options.preset;
    const requestFn = options.request;
    const renderOutcome = options.renderOutcome;

    if (!requestFn || !renderOutcome) {
      return Promise.reject(new Error("transmit requires request and renderOutcome"));
    }

    if (this._busy) {
      return Promise.resolve();
    }

    const preset = this._applyPreset(presetKey);
    const upload = options.upload;
    this.open(upload ? "Uploading " + (upload.name || "file") + "… 0%" : preset.introText);

    const self = this;
    const reduced = prefersReducedMotion();

    function sendAndProcess(uploadResult) {
      if (upload) {
        // Label the phase even when reduced motion skips its animation.
        self.heading.textContent = "Processing field data";
        self.stepEl.textContent = "Processing " + (upload.name || "file") + "…";
      }
      const requestPromise = Promise.resolve(uploadResult).then(requestFn);
      const progressPromise = reduced
        ? Promise.resolve()
        : self.runProgress(
            presetKey,
            upload
              ? {
                steps: buildUploadSteps(),
                title: "Processing field data",
                introText: "Processing " + (upload.name || "file") + "…",
                skipPrep: true,
              }
              : undefined,
          );
      return Promise.all([requestPromise, progressPromise]).then(function (results) {
        return results[0];
      });
    }

    const resultPromise = upload
      ? this._runUpload(upload, reduced).then(sendAndProcess, function () {
          return upload.failure || { outcome: "invalid" };
        })
      : sendAndProcess(undefined);

    return resultPromise.then(function (result) {
      self._showOutcome(renderOutcome, result);
      return result;
    });
  };

  let instance = null;

  function getModal(root) {
    const el =
      root || global.document.querySelector("[data-transmission-modal]");
    if (!el) {
      return null;
    }
    if (!instance || instance.root !== el) {
      instance = new TransmissionModal(el);
    }
    return instance;
  }

  function transmit(options) {
    const modal = getModal();
    if (!modal) {
      return Promise.reject(new Error("Transmission modal markup not found"));
    }
    return modal.transmit(options);
  }

  global.RadspionTransmission = {
    PRESET: PRESET,
    PRESETS: PRESETS,
    getModal: getModal,
    transmit: transmit,
  };
})(typeof window !== "undefined" ? window : globalThis);
