/**
 * Deep check Nov 29 S31: a Content-Disposition header for any file name. HTTP headers carry only Latin-1, so a Hebrew or
 * Yiddish name in the plain filename= part made the download answer a server error. The plain part is ASCII only (other
 * letters become "_"), and the real name goes in filename*= (UTF-8, percent-encoded), which every current browser uses.
 */
export function contentDisposition(kind: "inline" | "attachment", name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_").trim() || "file";
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name.replace(/[\r\n]/g, " "))}`;
}
