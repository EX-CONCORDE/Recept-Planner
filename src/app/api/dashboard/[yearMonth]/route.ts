import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { success, error } from "@/lib/api-response";
import { yearMonthSchema } from "@/lib/validations/monthly-plan";
import { dashboardSummary } from "@/lib/dashboard-summary";

type Params = { params: Promise<{ yearMonth: string }> };

export async function GET(_request: NextRequest, { params }: Params) {
  const { yearMonth } = await params;
  const parsed = yearMonthSchema.safeParse(yearMonth);
  if (!parsed.success) return error("YYYY-MM形式で指定してください");

  const [year, month] = yearMonth.split("-").map(Number);
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 1);

  const [plan, transactions, activeSubscriptions] = await Promise.all([
    prisma.monthlyPlan.findUnique({ where: { yearMonth } }),
    prisma.transaction.findMany({
      where: { txDate: { gte: start, lt: end } },
      include: { category: true },
    }),
    prisma.subscription.findMany({
      where: { isActive: true },
      include: { category: true },
      orderBy: { nextBillingDate: "asc" },
    }),
  ]);

  // --- ダッシュボード表示時にサブスク自動処理（軽量） ---
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dueSubscriptions = activeSubscriptions.filter(
    (sub) => sub.nextBillingDate <= today,
  );
  for (const sub of dueSubscriptions) {
    const billingDateStr = sub.nextBillingDate.toISOString().slice(0, 10);
    const billingKey = `${sub.id}:${billingDateStr}`;
    try {
      await prisma.transaction.create({
        data: {
          txType: "expense",
          amount: sub.amount,
          txDate: sub.nextBillingDate,
          categoryId: sub.categoryId,
          merchantName: sub.name,
          memo: "サブスク自動引き落とし",
          source: "subscription",
          subscriptionId: sub.id,
          billingKey,
        },
      });
      const nextDate = new Date(sub.nextBillingDate);
      if (sub.billingCycle === "yearly") {
        nextDate.setFullYear(nextDate.getFullYear() + 1);
      } else {
        nextDate.setMonth(nextDate.getMonth() + 1);
      }
      await prisma.subscription.update({
        where: { id: sub.id },
        data: { nextBillingDate: nextDate },
      });
    } catch {
      // ユニーク制約違反 = 既処理、その他エラーも集計に影響させない
    }
  }

  return success(dashboardSummary(yearMonth, plan, transactions, activeSubscriptions));
}
