"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { getCurrentYearMonth } from "@/lib/format";

const SelectedMonth = createContext<readonly [string, (month: string) => void] | null>(null);

export function SelectedMonthProvider({ children }: { children: ReactNode }) {
  const month = useState(getCurrentYearMonth);
  return <SelectedMonth.Provider value={month}>{children}</SelectedMonth.Provider>;
}

export function useSelectedMonth() {
  const shared = useContext(SelectedMonth);
  const own = useState(getCurrentYearMonth);
  return shared ?? own;
}
