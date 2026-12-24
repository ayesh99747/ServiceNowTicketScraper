/** `u_affected_user` becomes "Affected user". For when the page shows no label. */
export function humanize(name: string): string {
  const words = name.replace(/^[xu]_/, "").replace(/[._]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
