import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Prisma } from "@/generated/prisma/client";
import { error, success } from "@/lib/api-response";
import { prisma } from "@/lib/prisma";
import { transferSchema } from "@/lib/validations/data-transfer";

class ImportConflict extends Error {}
class InvalidReference extends Error {}

function remember(ids: Map<number, number>, previous: number, current: number) {
  if (ids.has(previous)) throw new InvalidReference();
  ids.set(previous, current);
}

function resolve(ids: Map<number, number>, previous: number | null) {
  if (previous === null) return null;
  const current = ids.get(previous);
  if (current === undefined) throw new InvalidReference();
  return current;
}

function withoutId<T extends { id: number }>(record: T): Omit<T, "id"> {
  const copy: Omit<T, "id"> & { id?: number } = { ...record };
  delete copy.id;
  return copy;
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") return error("JSON ファイルを送信してください。", 415);

  const payload: unknown = await request.json().catch(() => null);
  const parsed = transferSchema.safeParse(payload);
  if (!parsed.success) return error("レシートプランナーの移行用 JSON を選択してください。");

  const data = parsed.data;
  const categoryIds = new Map<number, number>();
  const receiptIds = new Map<number, number>();
  const subscriptionIds = new Map<number, number>();
  const storage = process.env.RECEIPT_STORAGE_PATH || "./data/receipts";
  const importFolder = join(storage, `import-${randomUUID()}`);

  try {
    await prisma.$transaction(async (db) => {
      await db.$executeRaw`LOCK TABLE categories, monthly_plans, receipts, savings_goals,
        subscriptions, transactions IN SHARE ROW EXCLUSIVE MODE`;

      const occupied = await db.transaction.count() || await db.receipt.count() ||
        await db.monthlyPlan.count() || await db.savingsGoal.count() ||
        await db.subscription.count() || await db.category.count({ where: { isDefault: false } });
      if (occupied) throw new ImportConflict();

      for (const { id, ...category } of data.categories) {
        const saved = await db.category.upsert({
          where: { name: category.name },
          create: category,
          update: { type: category.type, isDefault: category.isDefault },
        });
        remember(categoryIds, id, saved.id);
      }

      if (data.receipts.length > 0) await mkdir(importFolder, { recursive: true });
      for (const { id, image, aiResultJson, ...receipt } of data.receipts) {
        const filePath = join(importFolder, `${id}.image`);
        await writeFile(filePath, Buffer.from(image, "base64"), { flag: "wx" });
        const saved = await db.receipt.create({
          data: { ...receipt, filePath, aiResultJson: aiResultJson ?? Prisma.DbNull },
        });
        remember(receiptIds, id, saved.id);
      }

      for (const { id, categoryId, ...subscription } of data.subscriptions) {
        const saved = await db.subscription.create({
          data: { ...subscription, nextBillingDate: new Date(subscription.nextBillingDate), categoryId: resolve(categoryIds, categoryId) },
        });
        remember(subscriptionIds, id, saved.id);
      }

      await db.monthlyPlan.createMany({
        data: data.monthlyPlans.map(withoutId),
      });
      await db.savingsGoal.createMany({
        data: data.savingsGoals.map(withoutId),
      });
      await db.transaction.createMany({
        data: data.transactions.map((transaction) => {
          const { categoryId, receiptId, subscriptionId, billingKey, ...tx } = withoutId(transaction);
          const currentSubscriptionId = resolve(subscriptionIds, subscriptionId);
          // A deleted subscription leaves historical billing keys behind. Namespace
          // those keys so they cannot collide with new subscriptions on this server.
          const importedKey = billingKey && (currentSubscriptionId === null
            ? `import:${billingKey}`
            : `${currentSubscriptionId}:${billingKey.split(":").at(-1)}`);
          return {
            ...tx,
            txDate: new Date(tx.txDate),
            categoryId: resolve(categoryIds, categoryId),
            receiptId: resolve(receiptIds, receiptId),
            subscriptionId: currentSubscriptionId,
            billingKey: importedKey,
          };
        }),
      });
    }, { timeout: 120_000 });
  } catch (cause) {
    await rm(importFolder, { recursive: true, force: true }).catch(console.error);
    if (cause instanceof ImportConflict) {
      return error("移行先にデータがあるため読み込めません。未使用のデータベースを指定してください。", 409);
    }
    if (cause instanceof InvalidReference) return error("移行ファイルのデータ参照が不正です。");
    console.error("Data import failed", cause);
    return error("読み込みに失敗しました。ファイルとサーバーの保存先を確認してください。", 500);
  }

  return success({ transactions: data.transactions.length, receipts: data.receipts.length });
}
