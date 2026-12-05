import { useEffect, useState } from "react";
import { useLocation } from "./navigation";

export function ReceiptImage() {
  const location = useLocation();
  const id = new URLSearchParams(location.split("?")[1]).get("receipt");
  const [receipt, setReceipt] = useState<{ id: string; image?: string; error?: string }>();

  useEffect(() => {
    if (!id || !/^\d+$/.test(id)) return;
    const controller = new AbortController();
    fetch(`/api/local-receipts/${id}`, { signal: controller.signal })
      .then((response) => response.json())
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result.success) {
          setReceipt({ id, error: result.error });
          return;
        }
        const image: string = result.data.image;
        const type = image.startsWith("iVBOR") ? "png" : image.startsWith("UklGR") ? "webp" : "jpeg";
        setReceipt({ id, image: `data:image/${type};base64,${image}` });
      });
    return () => controller.abort();
  }, [id]);

  const current = receipt?.id === id ? receipt : undefined;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">レシート画像</h1>
      {current?.error && <p role="alert" className="text-sm text-destructive">{current.error}</p>}
      {current?.image && <img className="w-full rounded-xl border bg-card" src={current.image} alt="レシート画像" />}
      <a href="#/expenses" className="inline-flex min-h-10 items-center text-primary underline">取引に戻る</a>
    </div>
  );
}
