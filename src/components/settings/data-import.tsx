"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function DataImport() {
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
      setMessage(`取引 ${result.data.transactions} 件とレシート ${result.data.receipts} 件を含むデータを読み込みました。`);
    } catch {
      setMessage("通信に失敗しました。接続先のサーバーを確認してください。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">データ移行</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={importData} className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Web 版から書き出した JSON ファイルを、未使用の移行先サーバーに読み込みます。
          </p>
          <Label htmlFor="data-import-file">移行ファイル</Label>
          <Input id="data-import-file" type="file" name="backup" accept=".json,application/json" required disabled={busy} />
          <Button type="submit" disabled={busy}>{busy ? "読み込み中…" : "データを読み込む"}</Button>
          {message && <p role="status" className="text-sm">{message}</p>}
        </form>
      </CardContent>
    </Card>
  );
}
