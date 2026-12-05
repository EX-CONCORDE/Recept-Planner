export function merchantTagKey(name: string) {
  return name.normalize("NFKC").trim().toLowerCase();
}
