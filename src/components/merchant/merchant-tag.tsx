import { Tag } from "lucide-react";
import { merchantTagKey } from "@/lib/merchant-tags";

const colors = [
  "bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200",
  "bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200",
  "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200",
  "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
];

export function MerchantTag({ name }: { name: string }) {
  let hash = 0;
  for (const character of merchantTagKey(name)) {
    hash = (Math.imul(hash, 31) + character.codePointAt(0)!) >>> 0;
  }

  return (
    <span className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${colors[hash % colors.length]}`}>
      <Tag aria-hidden className="size-3 shrink-0" />
      <span className="truncate" title={name}>{name}</span>
    </span>
  );
}
