const TRUSTED_ORIGIN = "https://resource.rahmanef.com";

/** Restrict post-login redirects to same-origin relative `/admin` paths only.
 *  Rejects protocol-relative URLs (`//`), backslashes, control characters,
 *  path traversal leaving `/admin`, and external origins. */
export function sanitizeAdminNext(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "/admin";
  const value = raw.trim();
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/admin";
  if (value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return "/admin";
  try {
    const parsed = new URL(value, TRUSTED_ORIGIN);
    if (parsed.origin !== TRUSTED_ORIGIN) return "/admin";
    if (parsed.pathname !== "/admin" && !parsed.pathname.startsWith("/admin/")) {
      return "/admin";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/admin";
  }
}
