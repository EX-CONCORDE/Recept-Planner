"use client";

import { useEffect, useId, useState } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MerchantTag } from "./merchant-tag";
import { merchantTagKey } from "@/lib/merchant-tags";

export function MerchantField({ value, onChange }: {
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [options, setOptions] = useState<string[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [chosen, setChosen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/merchant-tags", { signal: controller.signal });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error();
        setOptions(result.data);
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  const search = merchantTagKey(value);
  const matches = chosen
    ? options
    : options.filter((name) => merchantTagKey(name).includes(search));
  const visible = expanded ? matches : matches.slice(0, 6);

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>店舗・請求元</Label>
      <div className="flex items-center gap-1">
        <Input
          id={id}
          value={value}
          maxLength={300}
          placeholder="店舗名を入力"
          autoComplete="off"
          onChange={(event) => {
            setChosen(false);
            onChange(event.target.value);
          }}
        />
        {value && (
          <button type="button" aria-label="店舗名をクリア" className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
            onClick={() => {
              setChosen(false);
              onChange("");
            }}>
            <X className="size-4" />
          </button>
        )}
      </div>
      {loadFailed && <p role="status" className="text-xs text-muted-foreground">店舗候補を取得できませんでした</p>}
      {visible.length > 0 && (
        <div className="rounded-xl bg-muted/70 px-3 py-2">
          <p className="text-xs font-medium text-muted-foreground">よく使う店舗</p>
          <div className="mt-1 flex max-h-40 flex-wrap gap-x-2 overflow-y-auto">
            {visible.map((name) => (
              <button key={name} type="button" aria-pressed={search === merchantTagKey(name)}
                className="min-h-10 max-w-full rounded-full aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-primary"
                onClick={() => {
                  setChosen(true);
                  setExpanded(false);
                  onChange(name);
                }}>
                <MerchantTag name={name} />
              </button>
            ))}
          </div>
          {matches.length > 6 && (
            <button type="button" aria-expanded={expanded} className="min-h-9 text-xs font-medium text-primary"
              onClick={() => setExpanded(!expanded)}>
              {expanded ? "候補を閉じる" : "すべての候補を表示"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
