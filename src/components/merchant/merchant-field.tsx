"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Circle, Plus, X } from "lucide-react";
import { Dialog } from "@base-ui/react/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MerchantTag } from "./merchant-tag";
import { merchantTagKey } from "@/lib/merchant-tags";

interface MerchantOption {
  name: string;
  count: number;
}

export function MerchantField({ value, onChange }: {
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const [options, setOptions] = useState<MerchantOption[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    function cancelOnBack(event: Event) {
      event.preventDefault();
      setOpen(false);
    }
    window.addEventListener("planner-back", cancelOnBack);
    async function load() {
      try {
        const response = await fetch("/api/merchant-tags", { signal: controller.signal });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error();
        if (!controller.signal.aborted) {
          setOptions(result.data);
          setLoadFailed(false);
        }
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true);
      }
    }
    void load();
    return () => {
      controller.abort();
      window.removeEventListener("planner-back", cancelOnBack);
    };
  }, [open]);

  const search = merchantTagKey(query);
  const selectedKey = merchantTagKey(draft);
  const exact = options.find(({ name }) => merchantTagKey(name) === search);
  const matches = options.filter(({ name }) => merchantTagKey(name).includes(search));
  const pending = search ? exact?.name ?? query.trim() : "";

  function select(name: string) {
    setDraft(name);
    setQuery("");
    input.current?.focus();
  }

  function changeOpen(next: boolean) {
    if (next) {
      setDraft(value);
      setQuery("");
      composing.current = false;
    }
    setOpen(next);
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>店舗・請求元</Label>
      <Dialog.Root open={open} onOpenChange={changeOpen}>
        <Dialog.Trigger id={id} aria-label={value ? `店舗・請求元: ${value}` : "店舗を選択・入力"} className="flex min-h-11 w-full items-center rounded-lg border bg-card px-3 text-left text-sm hover:bg-muted">
          {value ? <MerchantTag name={value} /> : <span className="text-muted-foreground">店舗を選択・入力</span>}
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-[60] bg-black/35" />
          <Dialog.Popup initialFocus={input}
            className="fixed inset-x-0 bottom-0 z-[61] mx-auto flex h-[min(80dvh,38rem)] max-w-lg flex-col gap-3 rounded-t-3xl border bg-popover px-5 pb-4 pt-5 text-popover-foreground shadow-xl outline-none sm:bottom-4 sm:rounded-3xl">
            <div className="flex items-center justify-between gap-3">
              <Dialog.Title className="text-xl font-semibold tracking-tight">店舗を選ぶ</Dialog.Title>
              <Button type="button" className="min-h-11 px-4" onClick={() => {
                onChange(pending || draft);
                setOpen(false);
              }}>
                完了（{draft ? 1 : 0}件）
              </Button>
            </div>
            <Dialog.Description className="text-sm text-muted-foreground">
              店舗名を入力して確定するか、候補をタップしてください。
            </Dialog.Description>
            {draft && (
              <div className="flex items-center gap-2">
                <MerchantTag name={draft} />
                <button type="button" aria-label="選択した店舗を外す" className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
                  onClick={() => { setDraft(""); input.current?.focus(); }}>
                  <X className="size-4" />
                </button>
              </div>
            )}
            <form onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!composing.current && pending) select(pending);
            }}>
              <Input ref={input} aria-label="店舗名を検索・入力" placeholder="例：コンビニ"
                maxLength={300} autoComplete="off" enterKeyHint="done"
                className="h-12 bg-muted text-base"
                value={query} onChange={(event) => setQuery(event.target.value)}
                onCompositionStart={() => { composing.current = true; }}
                onCompositionEnd={() => { composing.current = false; }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.nativeEvent.isComposing ||
                      event.nativeEvent.keyCode === 229 || composing.current) return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (pending) select(pending);
                }} />
            </form>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <h3 className="mb-1 text-sm font-medium text-muted-foreground">
                {search && matches.length > 0 ? "検索結果" : "よく使う店舗"}
              </h3>
              {loadFailed && <p role="status" className="py-2 text-sm text-muted-foreground">店舗候補を取得できませんでした</p>}
              {pending && !exact && (
                <Button type="button" variant="secondary" className="mb-1 h-auto min-h-12 w-full justify-start whitespace-normal break-all"
                  onClick={() => select(pending)}>
                  <Plus className="shrink-0" /> 「{pending}」を作成
                </Button>
              )}
              {matches.map(({ name, count }) => {
                const isSelected = selectedKey === merchantTagKey(name);
                return (
                  <button key={name} type="button" aria-pressed={isSelected}
                    className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg px-2 text-left hover:bg-muted"
                    onClick={() => select(isSelected ? "" : name)}>
                    <MerchantTag name={name} />
                    <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
                      {count}回
                      {isSelected ? <Check aria-hidden className="size-4 text-primary" /> : <Circle aria-hidden className="size-4" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
