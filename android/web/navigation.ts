import { useSyncExternalStore } from "react";

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

export function useLocation() {
  return useSyncExternalStore(subscribe, location);
}

function location() {
  return window.location.hash.slice(1) || "/";
}

export function usePathname() {
  return useLocation().split("?")[0];
}
