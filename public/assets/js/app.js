/**
 * Daily Spin & Win — page controller ("spin first, claim after", like Temu).
 *
 * Flow: Spin → server draws the prize → wheel animates (sound + sparkling
 * lights) → result card with "Claim my prize" → visitor enters email + phone
 * → server attaches them and reveals the reward code → countdown to the next
 * Toronto midnight.
 *
 * The device is remembered by an HttpOnly cookie, so reloading the page shows
 * today's result again (claimed or not).
 */
import { getConfig, getStatus, spin, claim, ApiError } from "./api.js";
import { Wheel } from "./wheel.js";
import { burst } from "./confetti.js";
import { msUntilMidnight, formatCountdown } from "./time.js";
import { SpinSound } from "./sound.js";
import { GameAudio } from "./sfx.js";

const CONTACT_KEY = "bbb.contact.v1"; // only used to pre-fill the claim form next time
const AUTO_OPEN_CLAIM_MS = 1400;      // let the confetti play, then ask to claim
const NUMBER_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen", "Twenty"];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const dom = {
  spinBtn: $("#spin-btn"),
  spinLabel: $("#spin-label"),
  status: $("#status"),
  playPanel: $("#play-panel"),
  resultPanel: $("#result-panel"),
  resultTitle: $("#result-title"),
  resultDesc: $("#result-desc"),
  resultCode: $("#result-code"),
  resultValid: $("#result-valid"),
  resultEmailed: $("#result-emailed"),
  claimBox: $("#claim-box"),
  claimedBox: $("#claimed-box"),
  nextSpinBtn: $("#next-spin-btn"),
  prizeList: $("#prize-list"),
  conditions: $("#conditions-list"),
  modal: $("#signup-modal"),
  modalPrize: $("#claim-prize"),
  form: $("#signup-form"),
  formError: $("#form-error"),
  confetti: $("#confetti"),
  wheel: $("#wheel"),
};

const state = {
  config: null,
  wheel: null,
  sound: null,
  audio: null,        // music + effects (sfx.js)
  todaysSpin: null,   // { prizeId, prizeName, claimed, code }
  spinning: false,
  claiming: false,
  emailing: false,
  closed: false,
  countdownTimer: null,
  autoOpenTimer: null,
  lastFocus: null,
};

init().catch((err) => {
  console.error(err);
  setStatus(err instanceof ApiError ? err.message : "Something went wrong. Please refresh the page.");
  dom.spinBtn.disabled = true;
});

async function init() {
  state.config = await getConfig();
  applyText(state.config.site, state.config.prizes.length);
  renderPrizeList(state.config.prizes);
  renderConditions(state.config.site.conditions);

  state.wheel = new Wheel($("#wheel-rotor"), $("#wheel-pointer"));
  state.wheel.render(state.config.prizes);
  state.sound = new SpinSound("assets/audio/spin.mp3");
  const soundOn = state.config.campaign.soundEnabled !== false;
  // Music + effects. The 🔊 button mutes everything, including the spin sound.
  state.audio = new GameAudio(
    { enabled: soundOn, music: state.config.campaign.musicEnabled !== false },
    (muted) => { state.sound.enabled = soundOn && !muted; if (muted) state.sound.stop(); },
  );
  state.sound.enabled = soundOn && !state.audio.muted;
  dom.wheel.setAttribute("aria-label", `Prize wheel with ${state.config.prizes.length} prizes`);

  bindEvents();

  if (!state.config.campaign.active) return showClosed(state.config.campaign.closedMessage);

  // Same device already spun today → show that result (claimed or not).
  const today = await getStatus().catch(() => null);
  if (today) {
    state.todaysSpin = today;
    state.wheel.showPrize(today.prizeId);
    showResult(today, { animate: false });
  }
}

/* ---- rendering ---------------------------------------------------------- */

function applyText(site, count) {
  const vars = { count: NUMBER_WORDS[count] ?? String(count) };
  const get = (key) => key.split(".").reduce((o, k) => o?.[k], site);
  const fill = (str) => String(str).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");

  $$("[data-text]").forEach((node) => {
    const value = get(node.dataset.text);
    if (typeof value === "string") node.textContent = fill(value);
  });
  $$("[data-placeholder]").forEach((node) => {
    const value = get(node.dataset.placeholder);
    if (typeof value === "string") node.placeholder = value;
  });
  $$("[data-href]").forEach((node) => {
    const value = get(node.dataset.href);
    if (typeof value === "string") node.href = value;
  });
}

function renderPrizeList(prizes) {
  dom.prizeList.replaceChildren(
    ...prizes.map((p, i) => {
      const li = document.createElement("li");
      li.className = "prize-list__item";
      li.dataset.prizeId = p.id;
      const num = document.createElement("span");
      num.className = `prize-list__num t-${p.color}`;
      num.textContent = i + 1;
      num.setAttribute("aria-hidden", "true");
      const name = document.createElement("span");
      name.textContent = p.name;
      li.append(num, name);
      return li;
    }),
  );
}

function renderConditions(list = []) {
  dom.conditions.replaceChildren(...list.map((text) => Object.assign(document.createElement("li"), { textContent: text })));
}

const setStatus = (text) => { dom.status.textContent = text; };
const setSpinLabel = (text) => { dom.spinLabel.textContent = text; };

/* ---- events ------------------------------------------------------------- */

function bindEvents() {
  dom.spinBtn.addEventListener("click", onSpinClick);
  dom.form.addEventListener("submit", onClaimSubmit);
  dom.form.addEventListener("input", (e) => clearFieldError(e.target));

  document.addEventListener("click", (e) => {
    const action = e.target.closest("[data-action]")?.dataset.action;
    if (action === "open-claim") openClaim();
    if (action === "close-claim") closeClaim();
    if (action === "close-result") closeResult();
    if (action === "header-claim") onHeaderClaim();
  });

  document.addEventListener("keydown", (e) => {
    if (dom.modal.hidden) return;
    if (e.key === "Escape") closeClaim();
    if (e.key === "Tab") trapFocus(e);
  });

  // Back on the tab after midnight → unlock the wheel.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.todaysSpin) refreshCountdown();
  });
}

/** Header button: claim if there's an unclaimed prize, otherwise point at the wheel. */
function onHeaderClaim() {
  const s = state.todaysSpin;
  if (s && !s.claimed) return openClaim();
  if (s) return dom.resultPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  dom.spinBtn.scrollIntoView({ behavior: "smooth", block: "nearest" });
  dom.spinBtn.classList.remove("is-nudge");
  void dom.spinBtn.offsetWidth; // restart animation
  dom.spinBtn.classList.add("is-nudge");
  dom.spinBtn.focus({ preventScroll: true });
}

function onSpinClick() {
  if (state.spinning || state.todaysSpin || state.closed) return;
  runSpin();
}

/* ---- spin --------------------------------------------------------------- */

async function runSpin() {
  const { site } = state.config;
  state.spinning = true;
  dom.spinBtn.disabled = true;
  dom.spinBtn.classList.add("is-busy");
  setSpinLabel(site.spinningButton);
  clearWinnerRow();

  state.audio.play("click");
  try {
    const result = await spin();
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Wheel spins exactly as long as the sound, so both stop together.
    state.sound.play();
    state.audio.duck(reduce ? 900 : state.sound.durationMs);
    state.wheel.setMode("spinning");
    await state.wheel.spinTo(result.prizeId, reduce ? { duration: 900, turns: 1 } : { duration: state.sound.durationMs, turns: 5 });
    if (reduce) state.sound.stop();
    state.todaysSpin = result;
    state.audio.play("win");
    showResult(result, { animate: true });
  } catch (err) {
    state.wheel.setMode("idle");
    handleSpinError(err);
  } finally {
    state.spinning = false;
    dom.spinBtn.classList.remove("is-busy");
  }
}

function handleSpinError(err) {
  const code = err instanceof ApiError ? err.code : "unknown";
  if (code === "already_spun" && err.spin) {
    state.todaysSpin = err.spin;
    state.wheel.showPrize(err.spin.prizeId);
    showResult(err.spin, { animate: false });
    return;
  }
  if (code === "campaign_closed" || code === "no_prizes") return showClosed(err.message);
  if (code === "unknown") console.error(err);
  setStatus(err instanceof ApiError ? err.message : "We couldn't complete your spin. Please try again.");
  resetSpinButton();
}

function resetSpinButton() {
  dom.spinBtn.disabled = false;
  setSpinLabel(state.config.site.spinButton);
}

/** Promotion paused (or no prizes left today): lock the wheel with a message. */
function showClosed(message) {
  state.closed = true;
  clearInterval(state.countdownTimer);
  dom.resultPanel.hidden = true;
  dom.playPanel.hidden = false;
  dom.spinBtn.disabled = true;
  setSpinLabel(state.config.site.spinButton);
  state.wheel.setMode("idle");
  setStatus(message);
}

/* ---- result ------------------------------------------------------------- */

function prizeFor(spinResult) {
  return state.config.prizes.find((p) => p.id === spinResult.prizeId)
    ?? { id: spinResult.prizeId, name: spinResult.prizeName || "Your prize", description: "" };
}

function showResult(result, { animate }) {
  const prize = prizeFor(result);
  dom.resultTitle.textContent = prize.name;
  dom.resultDesc.textContent = prize.description;
  paintClaimState(result);

  dom.playPanel.hidden = true;
  dom.resultPanel.hidden = false;
  markWinnerRow(prize.id);
  startCountdown();

  if (animate) {
    state.wheel.setMode("won");
    const r = dom.wheel.getBoundingClientRect();
    burst(dom.confetti, {
      originX: (r.left + r.width / 2) / innerWidth,
      originY: Math.max(0.15, (r.top + r.height * 0.15) / innerHeight),
    });
    dom.resultTitle.focus({ preventScroll: true });
    if (innerWidth <= 900) dom.resultPanel.scrollIntoView({ behavior: "smooth", block: "center" });
    // Temu-style: after the celebration, ask for contact details to claim.
    if (!result.claimed) state.autoOpenTimer = setTimeout(openClaim, AUTO_OPEN_CLAIM_MS);
  } else {
    state.wheel.setMode("idle");
  }
}

/** Unclaimed → "Claim my prize" button. Claimed → reward code + Visit store. */
function paintClaimState(result) {
  const claimed = Boolean(result.claimed && result.code);
  dom.claimBox.hidden = claimed;
  dom.claimedBox.hidden = !claimed;
  dom.resultCode.textContent = claimed ? result.code : "";
  dom.resultPanel.classList.toggle("is-claimed", claimed);

  const valid = claimed && result.expiresDay;
  dom.resultValid.hidden = !valid;
  if (valid) dom.resultValid.textContent = `⏰ ${(state.config.site.validUntil || "Valid until {date}").replace("{date}", formatDayLong(result.expiresDay))}`;
  dom.resultEmailed.hidden = !(claimed && (state.emailing || result.emailed));
}

function closeResult() {
  dom.resultPanel.hidden = true;
  dom.playPanel.hidden = false;
  const s = state.todaysSpin;
  setStatus(s && !s.claimed
    ? `${state.config.site.claimPrompt} (${prizeFor(s).name})`
    : state.config.site.statusDone);
  dom.spinBtn.focus();
}

function markWinnerRow(id) {
  clearWinnerRow();
  $(`.prize-list__item[data-prize-id="${id}"]`)?.classList.add("is-winner");
}

function clearWinnerRow() {
  $$(".prize-list__item.is-winner").forEach((n) => n.classList.remove("is-winner"));
}

/* ---- daily countdown ---------------------------------------------------- */

function startCountdown() {
  clearInterval(state.countdownTimer);
  refreshCountdown();
  state.countdownTimer = setInterval(refreshCountdown, 1000);
}

function refreshCountdown() {
  const { site } = state.config;
  const left = msUntilMidnight(site.timezone);
  if (left <= 1000) return unlockNextDay();
  const label = site.nextSpinButton.replace("{time}", formatCountdown(left));
  dom.nextSpinBtn.textContent = label;
  setSpinLabel(label);
  dom.spinBtn.disabled = true;
}

function unlockNextDay() {
  clearInterval(state.countdownTimer);
  state.todaysSpin = null;
  closeClaim();
  dom.resultPanel.hidden = true;
  dom.playPanel.hidden = false;
  clearWinnerRow();
  state.wheel.setMode("idle");
  setStatus(state.config.site.statusReady);
  resetSpinButton();
}

/* ---- claim popup -------------------------------------------------------- */

function openClaim() {
  clearTimeout(state.autoOpenTimer);
  const s = state.todaysSpin;
  if (!s || s.claimed || state.closed || !dom.modal.hidden) return;
  state.lastFocus = document.activeElement;

  dom.modalPrize.textContent = prizeFor(s).name;
  const saved = loadContact();
  if (saved && !dom.form.email.value) {
    dom.form.email.value = saved.email || "";
    dom.form.phone.value = saved.phoneDisplay || "";
  }
  dom.formError.hidden = true;
  dom.modal.hidden = false;
  document.body.classList.add("is-locked");
  (dom.form.email.value ? dom.form.querySelector("[type=submit]") : dom.form.email).focus();
}

function closeClaim() {
  if (dom.modal.hidden) return;
  dom.modal.hidden = true;
  document.body.classList.remove("is-locked");
  dom.formError.hidden = true;
  state.lastFocus?.focus?.();
}

async function onClaimSubmit(e) {
  e.preventDefault();
  if (state.claiming) return;
  const data = validateForm();
  if (!data) return;

  const btn = dom.form.querySelector("[type=submit]");
  state.claiming = true;
  btn.disabled = true;
  dom.formError.hidden = true;

  try {
    const { spin: claimed, emailing } = await claim(data);
    state.emailing = emailing;
    saveContact(data);
    state.todaysSpin = claimed;
    state.audio.play("claim");
    closeClaim();
    paintClaimState(claimed);
    dom.resultPanel.hidden = false;
    dom.playPanel.hidden = true;
    dom.resultCode.closest(".result-card__code")?.classList.add("is-new");
    dom.resultPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    handleClaimError(err);
  } finally {
    state.claiming = false;
    btn.disabled = false;
  }
}

function handleClaimError(err) {
  if (!(err instanceof ApiError)) {
    console.error(err);
    return showFormError("We couldn't claim your prize. Please try again.");
  }
  if (err.field && dom.form.elements.namedItem(err.field)) {
    return showFieldError(dom.form.elements.namedItem(err.field), err.message);
  }
  if (err.code === "no_spin") {
    closeClaim();
    state.todaysSpin = null;
    return setStatus(err.message);
  }
  showFormError(err.message);
}

function showFormError(message) {
  dom.formError.textContent = message;
  dom.formError.hidden = false;
}

function trapFocus(e) {
  const focusable = $$("button, input, a[href]", dom.modal).filter((n) => !n.disabled && n.offsetParent !== null);
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

/* ---- validation --------------------------------------------------------- */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Canadian/US numbers: 10 digits, optional leading 1. Returns E.164 or null. */
function normalisePhone(raw) {
  const digits = raw.replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(ten) ? `+1${ten}` : null;
}

function showFieldError(input, message) {
  const error = $(`#${input.id}-error`);
  input.setAttribute("aria-invalid", "true");
  if (error) {
    error.textContent = message;
    error.hidden = false;
    input.setAttribute("aria-describedby", error.id);
  }
  input.focus();
}

function validateForm() {
  const email = dom.form.email.value.trim();
  const phoneRaw = dom.form.phone.value.trim();
  const phone = normalisePhone(phoneRaw);
  const consent = dom.form.consent.checked;
  let firstInvalid = null;

  const check = (input, ok, message) => {
    const error = $(`#${input.id}-error`);
    input.setAttribute("aria-invalid", String(!ok));
    if (ok) { error.hidden = true; input.removeAttribute("aria-describedby"); return; }
    error.textContent = message;
    error.hidden = false;
    input.setAttribute("aria-describedby", error.id);
    firstInvalid ??= input;
  };

  check(dom.form.email, EMAIL_RE.test(email), "Please enter a valid email address.");
  check(dom.form.phone, Boolean(phone), "Please enter a valid 10-digit mobile number.");
  check(dom.form.consent, consent, "Please accept the terms to claim your prize.");

  if (firstInvalid) { firstInvalid.focus(); return null; }
  return { email: email.toLowerCase(), phone, phoneDisplay: phoneRaw };
}

function clearFieldError(input) {
  if (input?.getAttribute("aria-invalid") !== "true") return;
  input.setAttribute("aria-invalid", "false");
  const error = $(`#${input.id}-error`);
  if (error) error.hidden = true;
}

/** "2026-11-06" → "Friday, November 6" (the store's calendar day). */
function formatDayLong(key) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" })
    .format(new Date(`${key}T12:00:00Z`));
}

/* ---- remembered contact (pre-fill only) --------------------------------- */

function loadContact() {
  try { return JSON.parse(localStorage.getItem(CONTACT_KEY)); } catch { return null; }
}

function saveContact({ email, phoneDisplay }) {
  try { localStorage.setItem(CONTACT_KEY, JSON.stringify({ email, phoneDisplay })); } catch { /* ignore */ }
}
