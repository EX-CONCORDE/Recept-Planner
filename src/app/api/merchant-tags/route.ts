import { success } from "@/lib/api-response";
import { merchantTagKey } from "@/lib/merchant-tags";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const merchants = await prisma.transaction.groupBy({
    by: ["merchantName"],
    where: { merchantName: { not: null } },
    _count: { _all: true },
    _max: { txDate: true },
  });

  const tags = new Map<string, { name: string; count: number; lastUsed: number }>();
  for (const merchant of merchants) {
    const name = merchant.merchantName?.trim() ?? "";
    const key = merchantTagKey(name);
    if (!key) continue;

    const lastUsed = merchant._max.txDate?.getTime() ?? 0;
    const existing = tags.get(key);
    if (existing) {
      existing.count += merchant._count._all;
      if (lastUsed > existing.lastUsed ||
          (lastUsed === existing.lastUsed && name < existing.name)) {
        existing.name = name;
        existing.lastUsed = lastUsed;
      }
    } else {
      tags.set(key, { name, count: merchant._count._all, lastUsed });
    }
  }

  return success([...tags.values()]
    .sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed ||
      a.name.localeCompare(b.name, "ja"))
    .map(({ name, count }) => ({ name, count })));
}
