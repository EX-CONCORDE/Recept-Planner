import { z } from "zod/v4";

const id = z.number().int().positive();
const date = z.iso.datetime({ offset: true });
const calendarDate = z.union([date, z.iso.date()]);
const amount = z.number().int().min(0).max(2147483647);
const optionalText = (length: number) => z.string().max(length).nullable();
const timestamps = z.object({ createdAt: date, updatedAt: date });
const record = timestamps.extend({ id });
const txType = z.enum(["expense", "income"]);
const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const transferSchema = z.object({
  format: z.literal("recept-planner-transfer"),
  version: z.literal(1),
  categories: z.array(z.object({
    id,
    name: z.string().max(100),
    type: txType,
    isDefault: z.boolean(),
    createdAt: date,
  })),
  receipts: z.array(z.object({
    id,
    ocrRawText: z.string().nullable(),
    aiResultJson: z.json(),
    status: z.enum(["uploaded", "processed", "confirmed", "failed"]),
    createdAt: date,
    image: z.base64().max(14_000_000).nonempty(),
  })),
  monthlyPlans: z.array(record.extend({
    yearMonth,
    monthlyIncome: amount,
    grossIncome: amount.nullable(),
    age: z.number().int().nullable(),
    prefecture: optionalText(10),
    bonusMonths: z.number().nullable(),
    autoCalcTax: z.boolean(),
    savingTargetAmount: amount,
    savingTargetRate: z.number().nullable(),
  })),
  savingsGoals: z.array(record.extend({
    name: z.string().max(200),
    targetAmount: amount,
    currentAmount: amount,
    deadline: yearMonth.nullable(),
    isActive: z.boolean(),
  })),
  subscriptions: z.array(record.extend({
    name: z.string().max(200),
    amount,
    billingCycle: z.enum(["monthly", "yearly"]),
    categoryId: id.nullable(),
    nextBillingDate: calendarDate,
    isActive: z.boolean(),
    presetKey: optionalText(100),
    icon: optionalText(50),
    color: optionalText(20),
    memo: optionalText(500),
  })),
  transactions: z.array(record.extend({
    txType,
    amount,
    txDate: calendarDate,
    categoryId: id.nullable(),
    merchantName: optionalText(300),
    memo: optionalText(500),
    receiptId: id.nullable(),
    source: z.enum(["manual", "ai", "subscription"]),
    directToBalance: z.boolean(),
    subscriptionId: id.nullable(),
    billingKey: optionalText(100),
  })),
});
