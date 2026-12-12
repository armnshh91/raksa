// Tukar ralat server kepada teks UI.
import { t, type TextKey } from "../i18n";
import { ApiError } from "../net/api";

const KNOWN = new Set([
  "offline", "bad_login", "not_verified", "bad_email", "weak_password", "bad_username", "username_taken",
  "bad_token", "name_taken", "bad_pet_name", "one_pet_only", "name_locked",
  "bad_password", "pending_approval", "suspended", "registration_closed", "admin_no_play", "not_admin", "cannot_touch_admin",
]);

export function errText(e: unknown): string {
  if (e instanceof ApiError && KNOWN.has(e.code)) return t(`err.${e.code}` as TextKey);
  return t("err.generic", { msg: e instanceof Error ? e.message : String(e) });
}
export const errCode = (e: unknown) => (e instanceof ApiError ? e.code : "");
