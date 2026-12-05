"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function DataImport({ onImported }: { onImported?: () => void }) {
  const localBackup = process.env.NEXT_PUBLIC_STANDALONE === "1";
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function importData(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get("backup");
    if (!(file instanceof File) || !file.size || busy) return;
    setBusy(true);
    setMessage("");

    try {
      const response = await fetch("/api/data-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: file,
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setMessage(result.error || "読み込みに失敗しました。");
        return;
      }
      form.reset();
      onImported?.();
      setMessage(`取引 ${result.data.transactions} 件とレシート ${result.data.receipts} 件を含むデータを読み込みました。`);
    } catch {
      setMessage("通信に失敗しました。接続先のサーバーを確認してください。");
    } finally {
      setBusy(false);
    }
  }

  async function exportData() {
    setMessage("");
    try {
      const response = await fetch("/api/local-backup");
      const result = await response.json();
      const android = (window as Window & { ReceptPlanner?: { saveBackup: (data: string) => void } }).ReceptPlanner;
      if (!response.ok || !result.success || !android) throw new Error();
      android.saveBackup(JSON.stringify(result.data));
    } catch {
      setMessage("書き出しを開始できませんでした。");
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">データ移行</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={importData} className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Web 版またはアプリから書き出した JSON を読み込みます。
          </p>
          <Label htmlFor="data-import-file">移行ファイル</Label>
          <Input id="data-import-file" type="file" name="backup" accept=".json,application/json" required disabled={busy} />
          <Button type="submit" disabled={busy}>{busy ? "読み込み中…" : "データを読み込む"}</Button>
          {localBackup && (
            <Button type="button" variant="outline" className="ml-2" disabled={busy} onClick={exportData}>
              データを書き出す
            </Button>
          )}
          {message && <p role="status" className="text-sm">{message}</p>}
        </form>
      </CardContent>
    </Card>
  );
}
