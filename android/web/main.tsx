import { createRoot } from "react-dom/client";
import Home from "@/app/page";
import Expenses from "@/app/expenses/page";
import Subscriptions from "@/app/subscriptions/page";
import Categories from "@/app/categories/page";
import Settings from "@/app/settings/page";
import { BottomNav } from "@/components/layout/bottom-nav";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { Toaster } from "@/components/ui/sonner";
import { useEffect } from "react";
import { usePathname } from "./navigation";
import { ReceiptImage } from "./receipt-image";
import { SelectedMonthProvider } from "@/components/layout/selected-month";
import { localFetch } from "./local-api";

const pages = {
  "/": Home,
  "/expenses": Expenses,
  "/subscriptions": Subscriptions,
  "/categories": Categories,
  "/settings": Settings,
  "/receipt": ReceiptImage,
};

function App() {
  const pathname = usePathname();
  const Page = pages[pathname as keyof typeof pages] ?? Home;
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  return (
    <>
      <div className="flex min-h-screen">
        <SidebarNav />
        <main className="min-w-0 flex-1 pb-24 md:pb-6">
          <div className="mx-auto max-w-lg px-4 py-4 md:max-w-5xl md:px-8 md:py-6">
            <Page />
          </div>
        </main>
      </div>
      <div className="md:hidden"><BottomNav /></div>
      <Toaster position="top-center" />
    </>
  );
}

window.fetch = localFetch;
createRoot(document.getElementById("root")!).render(<SelectedMonthProvider><App /></SelectedMonthProvider>);
