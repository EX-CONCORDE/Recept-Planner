"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Receipt, ListPlus, RefreshCw, Tag, Settings } from "lucide-react";

const navItems = [
  { href: "/", label: "ホーム", icon: LayoutDashboard },
  { href: "/expenses", label: "取引", icon: ListPlus },
  { href: "/upload", label: "撮影", icon: Receipt },
  { href: "/subscriptions", label: "サブスク", icon: RefreshCw },
  { href: "/categories", label: "分類", icon: Tag },
  { href: "/settings", label: "設定", icon: Settings },
];

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 border-t bg-card/95 shadow-[0_-6px_20px_rgba(21,62,52,0.05)] backdrop-blur">
      <div className="mx-auto flex max-w-lg items-center justify-around gap-0.5 rounded-xl px-2 py-2.5">
        {navItems.filter((item) => process.env.NEXT_PUBLIC_STANDALONE !== "1" || item.href !== "/upload").map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={`flex flex-col items-center gap-0.5 rounded-xl px-2 py-2 text-[10px] sm:text-xs transition-colors ${
                isActive
                  ? "bg-secondary text-primary font-semibold"
                  : "text-muted-foreground"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
