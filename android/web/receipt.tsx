import { useEffect, useRef, useState, type FormEvent } from "react";
import { Camera, FileImage, ReceiptText, ScanText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MerchantField } from "@/components/merchant/merchant-field";
import { useLocation } from "./navigation";

function localDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function fileData(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

interface Recognition {
  id: string;
  text: string | null;
}

async function scaledImage(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error();
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
  } finally {
    bitmap.close();
  }
}

function recognizedFields(text: string) {
  const normalized = text.normalize("NFKC");
  const rawDate = normalized.match(/(20\d{2})[年/.-]\s*(\d{1,2})[月/.-]\s*(\d{1,2})/);
  const date = rawDate ? [rawDate[1], rawDate[2].padStart(2, "0"), rawDate[3].padStart(2, "0")].join("-") : undefined;
  const lines = normalized.split("\n").map((line) => line.trim());
  const amounts = new Set<number>();
  for (const [index, line] of lines.entries()) {
    if (!/^(?:お支払(?:い)?金額|総合計|合\s*計)/.test(line.replace(/^\s+/, ""))) continue;
    const yen = line.match(/(?:[¥￥]\s*)?([0-9][0-9,]*)\s*円?\s*$/) ??
      lines[index + 1]?.match(/^(?:[¥￥]\s*)?([0-9][0-9,]*)\s*円?$/);
    const amount = Number(yen?.[1].replaceAll(",", ""));
    if (Number.isSafeInteger(amount) && amount > 0 && amount <= 2147483647) amounts.add(amount);
  }
  return { date, amount: amounts.size === 1 ? [...amounts][0] : undefined };
}

export function LocalReceipt() {
  const location = useLocation();
  const receiptId = new URLSearchParams(location.split("?")[1]).get("receipt");
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [categories, setCategories] = useState<{ id: number; name: string; type: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("");
  const [txDate, setTxDate] = useState(localDate);
  const [ocrText, setOcrText] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [scanStatus, setScanStatus] = useState("");
  const pendingScan = useRef<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  useEffect(() => {
    if (!receiptId) return;
    let cancelled = false;
    fetch(`/api/local-receipts/${encodeURIComponent(receiptId)}`).then((response) => response.json()).then((result) => {
      if (cancelled) return;
      if (result.success) {
        const image: string = result.data.image;
        const type = image.startsWith("iVBOR") ? "png" : image.startsWith("UklGR") ? "webp" : "jpeg";
        setPreview(`data:image/${type};base64,${image}`);
      }
      else setError(result.error);
    });
    return () => { cancelled = true; };
  }, [receiptId]);

  useEffect(() => {
    fetch("/api/categories").then((response) => response.json()).then((result) => {
      if (result.success) setCategories(result.data);
    });
  }, []);

  useEffect(() => {
    function onRecognition(event: Event) {
      const result = (event as CustomEvent<Recognition>).detail;
      if (result.id !== pendingScan.current) return;
      pendingScan.current = null;
      setReading(false);
      if (!result.text?.trim()) {
        setScanStatus("文字を読み取れませんでした。手入力できます。");
        return;
      }
      const fields = recognizedFields(result.text);
      setOcrText(result.text.slice(0, 30000));
      if (fields.amount !== undefined) setAmount((current) => current || String(fields.amount));
      if (fields.date) setTxDate((current) => current === localDate() ? fields.date! : current);
      setScanStatus("読み取った内容を確認してください。");
    }
    window.addEventListener("receipt-recognized", onRecognition);
    return () => window.removeEventListener("receipt-recognized", onRecognition);
  }, []);

  async function recognize() {
    const android = (window as Window & { ReceptPlanner?: { recognizeReceipt: (id: string, image: string) => void } }).ReceptPlanner;
    if (!file || !android || reading) return;
    const id = crypto.randomUUID();
    pendingScan.current = id;
    setReading(true);
    setScanStatus("");
    try {
      const image = await scaledImage(file);
      if (pendingScan.current === id) android.recognizeReceipt(id, image);
    } catch {
      if (pendingScan.current === id) {
        pendingScan.current = null;
        setReading(false);
        setScanStatus("文字を読み取れませんでした。手入力できます。");
      }
    }
  }

  function choose(image?: File) {
    if (!image) return;
    if (!image.type.startsWith("image/") || image.size > 10 * 1024 * 1024) {
      setError("10 MB 以下の画像を選択してください。");
      return;
    }
    setError("");
    pendingScan.current = null;
    setReading(false);
    setOcrText(null);
    setScanStatus("");
    setFile(image);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    setError("");
    const values = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/local-receipts", {
        method: "POST",
        body: JSON.stringify({
          image: await fileData(file),
          ocrText,
          transaction: {
            txType: "expense",
            amount: Number(values.get("amount")),
            txDate: values.get("date"),
            categoryId: Number(values.get("category")) || null,
            merchantName: merchantName.trim() || null,
            memo: String(values.get("memo")).trim() || null,
          },
        }),
      });
      const result = await response.json();
      if (!result.success) {
        setError(result.error);
        return;
      }
      toast.success("レシート付きの取引を登録しました");
      window.location.hash = "/expenses";
    } catch {
      setError("レシートを保存できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">{receiptId ? "レシート画像" : "レシートを記録"}</h1>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {(file || receiptId) && preview && (
        <img className="mx-auto max-h-[48dvh] w-full rounded-xl border bg-card object-contain" src={preview} alt="レシート画像" />
      )}
      {receiptId ? <a href="#/expenses" className="inline-flex min-h-10 items-center text-primary underline">取引に戻る</a> : (
        <>
          <input ref={camera} type="file" accept="image/jpeg" capture="environment" hidden
            onChange={(event) => { choose(event.target.files?.[0]); event.target.value = ""; }} />
          <input ref={picker} type="file" accept="image/*" hidden
            onChange={(event) => { choose(event.target.files?.[0]); event.target.value = ""; }} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => camera.current?.click()}><Camera /> カメラで撮影</Button>
            <Button type="button" variant="outline" onClick={() => picker.current?.click()}><FileImage /> 画像を選択</Button>
          </div>
          {file && (
            <Card><CardContent>
              <form onSubmit={save} className="space-y-3">
                <Button type="button" variant="outline" disabled={reading || busy} onClick={recognize}>
                  <ScanText /> {reading ? "読み取り中…" : "端末で文字を読み取る"}
                </Button>
                {scanStatus && <p role="status" className="text-sm text-muted-foreground">{scanStatus}</p>}
                {ocrText && <details className="rounded-lg bg-muted p-2 text-sm">
                  <summary>読み取った文字</summary>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap">{ocrText}</pre>
                </details>}
                <MerchantField value={merchantName} onChange={setMerchantName} />
                <Label htmlFor="receipt-amount">金額</Label>
                <Input id="receipt-amount" name="amount" type="number" min="1" max="2147483647" required inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} />
                <Label htmlFor="receipt-date">日付</Label>
                <Input id="receipt-date" name="date" type="date" value={txDate} onChange={(event) => setTxDate(event.target.value)} required />
                <Label htmlFor="receipt-category">カテゴリ</Label>
                <select id="receipt-category" name="category" className="w-full rounded-lg border px-3 py-2">
                  <option value="">未分類</option>
                  {categories.filter((category) => category.type === "expense").map((category) =>
                    <option key={category.id} value={category.id}>{category.name}</option>
                  )}
                </select>
                <Label htmlFor="receipt-memo">メモ</Label>
                <Input id="receipt-memo" name="memo" maxLength={500} />
                <Button type="submit" disabled={busy} className="w-full"><ReceiptText /> {busy ? "保存中…" : "取引を登録"}</Button>
              </form>
            </CardContent></Card>
          )}
        </>
      )}
    </div>
  );
}
