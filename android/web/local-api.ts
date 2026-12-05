import { z } from "zod/v4";
import { dashboardSummary } from "@/lib/dashboard-summary";
import { merchantTagKey } from "@/lib/merchant-tags";
import { calculateTax, PREFECTURES } from "@/lib/tax-calculator";
import { createCategorySchema, updateCategorySchema } from "@/lib/validations/category";
import { upsertMonthlyPlanSchema } from "@/lib/validations/monthly-plan";
import { createSavingsGoalSchema, updateSavingsGoalSchema } from "@/lib/validations/savings-goal";
import { createSubscriptionSchema, updateSubscriptionSchema } from "@/lib/validations/subscription";
import { createTransactionSchema, updateTransactionSchema } from "@/lib/validations/transaction";
import { transferSchema } from "@/lib/validations/data-transfer";
import { accessData, type PlannerData } from "./storage";

const receiptTransactionSchema = z.object({
  transaction: createTransactionSchema,
  image: z.base64().max(14_000_000).nonempty(),
  ocrText: z.string().max(30000).nullable().default(null),
});
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const taxSchema = z.object({
  grossMonthly: z.number().int().min(0),
  prefecture: z.string().optional(),
  age: z.number().int().min(15).max(75).optional(),
  bonusMonths: z.number().min(0).max(12).optional(),
});

class ApiError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

function nextId(rows: { id: number }[]) {
  return rows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
}

function newRecord<T>(rows: { id: number }[], fields: T) {
  const now = new Date().toISOString();
  return { ...fields, id: nextId(rows), createdAt: now, updatedAt: now };
}

function find<T extends { id: number }>(rows: T[], id: number) {
  const item = rows.find((row) => row.id === id);
  if (!item) throw new ApiError("データが見つかりませんでした", 404);
  return item;
}

function update<T extends { updatedAt: string }>(row: T, fields: Partial<T>) {
  Object.assign(row, fields, { updatedAt: new Date().toISOString() });
  return row;
}

function remove<T extends { id: number }>(rows: T[], id: number) {
  const item = find(rows, id);
  rows.splice(rows.indexOf(item), 1);
  return { deleted: true };
}

function relatedCategory<T extends { categoryId: number | null }>(data: PlannerData, row: T) {
  return { ...row, category: data.categories.find((category) => category.id === row.categoryId) ?? null };
}

function validateCategory(data: PlannerData, id: number | null | undefined) {
  if (id != null) find(data.categories, id);
}

function date(value: string) {
  const day = value.slice(0, 10);
  if (!z.iso.date().safeParse(day).success) throw new ApiError("有効な日付を入力してください");
  return day;
}

function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function billingDate(day: string, months: number) {
  const [year, month, dayOfMonth] = day.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(lastDay, dayOfMonth))).toISOString().slice(0, 10);
}

function processSubscriptions(data: PlannerData) {
  const keys = new Set(data.transactions.map((row) => row.billingKey));
  const currentDate = today();
  for (const subscription of data.subscriptions.filter((row) => row.isActive)) {
    let due = date(subscription.nextBillingDate);
    while (due <= currentDate) {
      const billingKey = `${subscription.id}:${due}`;
      if (!keys.has(billingKey)) {
        data.transactions.push(newRecord(data.transactions, {
          txType: "expense" as const,
          amount: subscription.amount,
          txDate: due,
          categoryId: subscription.categoryId,
          merchantName: subscription.name,
          memo: "サブスク自動引き落とし",
          source: "subscription" as const,
          subscriptionId: subscription.id,
          billingKey,
          receiptId: null,
          directToBalance: false,
        }));
        keys.add(billingKey);
      }
      due = billingDate(due, subscription.billingCycle === "yearly" ? 12 : 1);
      update(subscription, { nextBillingDate: due });
    }
  }
}

function merchantTags(data: PlannerData) {
  const tags = new Map<string, { name: string; count: number; last: string }>();
  for (const row of data.transactions) {
    const name = row.merchantName?.trim() ?? "";
    const key = merchantTagKey(name);
    if (!key) continue;
    const last = date(row.txDate);
    const tag = tags.get(key);
    if (!tag) tags.set(key, { name, count: 1, last });
    else {
      tag.count++;
      if (last > tag.last || (last === tag.last && name < tag.name)) {
        tag.name = name;
        tag.last = last;
      }
    }
  }
  return [...tags.values()]
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last) || a.name.localeCompare(b.name, "ja"))
    .map((tag) => tag.name);
}

function monthlyPlan(data: PlannerData, yearMonth: string) {
  return data.monthlyPlans.find((row) => row.yearMonth === yearMonth) ?? null;
}

function taxForPlan(plan: PlannerData["monthlyPlans"][number] | ReturnType<typeof upsertMonthlyPlanSchema.parse> | null) {
  if (!plan?.autoCalcTax || !plan.grossIncome) return null;
  return calculateTax({
    grossMonthly: plan.grossIncome,
    prefecture: plan.prefecture ?? undefined,
    age: plan.age ?? undefined,
    bonusMonths: plan.bonusMonths ?? undefined,
  });
}

function savingsSummary(data: PlannerData) {
  let cumulativeSaved = 0;
  const amountByMonth = new Map<string, number>();
  for (const tx of data.transactions) {
    const month = tx.txDate.slice(0, 7);
    amountByMonth.set(month, (amountByMonth.get(month) ?? 0) + (tx.txType === "income" ? tx.amount : -tx.amount));
  }
  const monthlyHistory = [...data.monthlyPlans]
    .sort((a, b) => a.yearMonth.localeCompare(b.yearMonth))
    .map((plan) => {
      const saved = plan.monthlyIncome + (amountByMonth.get(plan.yearMonth) ?? 0);
      cumulativeSaved += saved;
      return { yearMonth: plan.yearMonth, savingTarget: plan.savingTargetAmount,
        remaining: saved - plan.savingTargetAmount, saved, cumulativeSaved };
    });
  return { goals: [...data.savingsGoals].reverse(), monthlyHistory, totalSaved: cumulativeSaved };
}

function validateBackup(data: PlannerData) {
  for (const rows of [data.categories, data.transactions, data.receipts, data.monthlyPlans, data.savingsGoals, data.subscriptions]) {
    if (new Set(rows.map((row) => row.id)).size !== rows.length) throw new ApiError("移行ファイルに重複したデータがあります");
  }
  if (new Set(data.categories.map((row) => row.name)).size !== data.categories.length ||
      new Set(data.monthlyPlans.map((row) => row.yearMonth)).size !== data.monthlyPlans.length) {
    throw new ApiError("移行ファイルに重複したデータがあります");
  }
  for (const row of data.subscriptions) {
    date(row.nextBillingDate);
    validateCategory(data, row.categoryId);
  }
  for (const row of data.transactions) {
    date(row.txDate);
    validateCategory(data, row.categoryId);
    if (row.receiptId !== null) find(data.receipts, row.receiptId);
    if (row.subscriptionId !== null) find(data.subscriptions, row.subscriptionId);
  }
}

function createTransaction(data: PlannerData, fields: ReturnType<typeof createTransactionSchema.parse>) {
  validateCategory(data, fields.categoryId);
  if (fields.receiptId !== null) find(data.receipts, fields.receiptId);
  const row = newRecord(data.transactions, {
    ...fields, txDate: date(fields.txDate), subscriptionId: null, billingKey: null,
  });
  data.transactions.push(row);
  return row;
}

function route(data: PlannerData, url: URL, method: string, body: unknown): unknown {
  const [, , resource, key] = url.pathname.split("/");
  const id = Number(key);

  switch (resource) {
    case "dashboard": {
      const yearMonth = monthSchema.parse(key);
      processSubscriptions(data);
      return dashboardSummary(yearMonth, monthlyPlan(data, yearMonth),
        data.transactions.filter((row) => row.txDate.startsWith(yearMonth)).map((row) => relatedCategory(data, row)),
        data.subscriptions.filter((row) => row.isActive)
          .sort((a, b) => date(a.nextBillingDate).localeCompare(date(b.nextBillingDate)))
          .map((row) => relatedCategory(data, row)));
    }
    case "merchant-tags":
      return merchantTags(data);
    case "tax-estimate":
      return method === "GET" ? { prefectures: PREFECTURES } : calculateTax(taxSchema.parse(body));
    case "monthly-plans": {
      const yearMonth = monthSchema.parse(key);
      const current = monthlyPlan(data, yearMonth);
      if (method === "GET") return { ...current, yearMonth, taxBreakdown: taxForPlan(current) };
      const fields = upsertMonthlyPlanSchema.parse({ ...(body as object), yearMonth });
      const taxBreakdown = taxForPlan(fields);
      fields.monthlyIncome = taxBreakdown?.netMonthly ?? fields.monthlyIncome;
      const row = current ? update(current, fields) : newRecord(data.monthlyPlans, fields);
      if (!current) data.monthlyPlans.push(row);
      return { ...row, taxBreakdown };
    }
    case "savings-goals": {
      if (method === "GET") return savingsSummary(data);
      if (method === "DELETE") return remove(data.savingsGoals, id);
      if (key) return update(find(data.savingsGoals, id), updateSavingsGoalSchema.parse(body));
      const row = newRecord(data.savingsGoals, { ...createSavingsGoalSchema.parse(body), isActive: true });
      data.savingsGoals.push(row);
      return row;
    }
    case "categories": {
      if (method === "GET") return data.categories;
      if (method === "DELETE") {
        const deleted = remove(data.categories, id);
        for (const row of [...data.transactions, ...data.subscriptions]) {
          if (row.categoryId === id) update(row, { categoryId: null });
        }
        return deleted;
      }
      const fields = key ? updateCategorySchema.parse(body) : createCategorySchema.parse(body);
      if (data.categories.some((row) => row.id !== id && row.name === fields.name)) {
        throw new ApiError("同じ名前のカテゴリが既に存在します", 409);
      }
      if (key) return Object.assign(find(data.categories, id), fields);
      const row = { ...createCategorySchema.parse(body), id: nextId(data.categories), createdAt: new Date().toISOString() };
      data.categories.push(row);
      return row;
    }
    case "transactions": {
      if (method === "GET") {
        const month = url.searchParams.get("yearMonth") ?? "";
        return data.transactions.filter((row) => row.txDate.startsWith(month))
          .sort((a, b) => date(b.txDate).localeCompare(date(a.txDate)) || b.id - a.id)
          .map((row) => relatedCategory(data, row));
      }
      if (method === "DELETE") return remove(data.transactions, id);
      if (!key) return createTransaction(data, createTransactionSchema.parse(body));
      const fields = updateTransactionSchema.parse(body);
      validateCategory(data, fields.categoryId);
      if (fields.txDate) fields.txDate = date(fields.txDate);
      return update(find(data.transactions, id), fields);
    }
    case "subscriptions": {
      if (method === "GET") return [...data.subscriptions]
        .sort((a, b) => date(a.nextBillingDate).localeCompare(date(b.nextBillingDate)))
        .map((row) => relatedCategory(data, row));
      if (method === "DELETE") {
        const deleted = remove(data.subscriptions, id);
        for (const row of data.transactions) {
          if (row.subscriptionId === id) update(row, { subscriptionId: null, billingKey: null });
        }
        return deleted;
      }
      if (key) {
        const fields = updateSubscriptionSchema.parse(body);
        validateCategory(data, fields.categoryId);
        if (fields.nextBillingDate) fields.nextBillingDate = date(fields.nextBillingDate);
        return update(find(data.subscriptions, id), fields);
      }
      const fields = createSubscriptionSchema.parse(body);
      validateCategory(data, fields.categoryId);
      const row = newRecord(data.subscriptions, { ...fields, nextBillingDate: date(fields.nextBillingDate), isActive: true });
      // Imported historical charges may refer to deleted subscriptions by billing key.
      const historicalId = data.transactions.reduce((max, tx) => Math.max(max, Number(tx.billingKey?.split(":")[0]) || 0), 0);
      row.id = Math.max(row.id, historicalId + 1);
      data.subscriptions.push(row);
      return row;
    }
    case "local-receipts": {
      if (method === "GET") return find(data.receipts, id);
      const { transaction, image, ocrText } = receiptTransactionSchema.parse(body);
      const receipt = newRecord(data.receipts, {
        image, status: "confirmed" as const, ocrRawText: ocrText, aiResultJson: null,
      });
      data.receipts.push(receipt);
      return createTransaction(data, { ...transaction, receiptId: receipt.id, source: "manual" });
    }
    case "data-import": {
      const backup = transferSchema.parse(body);
      validateBackup(backup);
      if (data.transactions.length || data.receipts.length || data.subscriptions.length ||
          data.monthlyPlans.length || data.savingsGoals.length || data.categories.some((row) => !row.isDefault)) {
        throw new ApiError("端末にデータがあるため読み込めません。既存データは保持されています。", 409);
      }
      Object.assign(data, backup);
      return { transactions: data.transactions.length, receipts: data.receipts.length };
    }
    case "local-backup":
      if (data.receipts.some((receipt) => !receipt.image)) throw new ApiError("保存済みレシート画像を取得できませんでした");
      return data;
    default:
      throw new ApiError("機能が見つかりませんでした", 404);
  }
}

export const localFetch: typeof fetch = async (input, init) => {
  try {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) {
      throw new ApiError("外部通信は利用できません", 403);
    }
    const body = request.body ? await request.json() : undefined;
    const write = url.pathname.startsWith("/api/dashboard/") ||
      (request.method !== "GET" && url.pathname !== "/api/tax-estimate");
    const receipt = url.pathname.match(/^\/api\/local-receipts\/(\d+)$/);
    const loadImages = url.pathname === "/api/local-backup" ? "all" : receipt ? Number(receipt[1]) : undefined;
    const saveImages = url.pathname === "/api/data-import" || url.pathname === "/api/local-receipts";
    const data = await accessData({ write, loadImages, saveImages },
      (database) => route(database, url, request.method, body));
    return Response.json({ success: true, data });
  } catch (cause) {
    const status = cause instanceof ApiError ? cause.status : cause instanceof z.ZodError ? 400 : 500;
    const message = cause instanceof ApiError ? cause.message : cause instanceof z.ZodError
      ? "入力内容または移行ファイルの形式を確認してください。"
      : "端末のデータを読み書きできませんでした。";
    return Response.json({ success: false, error: message }, { status });
  }
};
