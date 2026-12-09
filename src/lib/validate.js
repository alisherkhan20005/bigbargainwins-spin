/**
 * Input validation and normalisation.
 */
import { HttpError } from "./http.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normaliseEmail(value) {
  const email = String(value ?? "").trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

/** Canadian/US mobile numbers → E.164 (+1XXXXXXXXXX), or null. */
export function normalisePhone(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(ten) ? `+1${ten}` : null;
}

/** Trimmed string, required unless allowEmpty, max length enforced. */
export function str(value, field, { max = 200, allowEmpty = false } = {}) {
  if (typeof value !== "string") throw new HttpError(400, "invalid_field", `${field} must be text.`, { field });
  const s = value.trim();
  if (!allowEmpty && !s) throw new HttpError(400, "invalid_field", `${field} is required.`, { field });
  if (s.length > max) throw new HttpError(400, "invalid_field", `${field} must be ${max} characters or less.`, { field });
  return s;
}

export function num(value, field, { min = -Infinity, max = Infinity, integer = false, nullable = false } = {}) {
  if (nullable && (value === null || value === "" || value === undefined)) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) {
    throw new HttpError(400, "invalid_field", `${field} must be a${integer ? " whole" : ""} number between ${min} and ${max}.`, { field });
  }
  return n;
}

export function bool(value) {
  return value === true || value === 1 || value === "1" || value === "true";
}

export function isoDate(value, field) {
  if (value === undefined || value === null || value === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new HttpError(400, "invalid_field", `${field} must be YYYY-MM-DD.`, { field });
  return value;
}
