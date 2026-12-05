import { readFile } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { error } from "@/lib/api-response";

export async function GET() {
  try {
    const [categories, transactions, receipts, monthlyPlans, savingsGoals, subscriptions] =
      await prisma.$transaction([
        prisma.category.findMany(),
        prisma.transaction.findMany(),
        prisma.receipt.findMany(),
        prisma.monthlyPlan.findMany(),
        prisma.savingsGoal.findMany(),
        prisma.subscription.findMany(),
      ], { isolationLevel: "RepeatableRead" });

    const images = [];
    for (const { filePath, ...receipt } of receipts) {
      const image = await readFile(filePath);
      images.push({ ...receipt, image: image.toString("base64") });
    }

    const date = new Date().toISOString().slice(0, 10);
    return Response.json({
      format: "recept-planner-transfer",
      version: 1,
      categories,
      transactions,
      receipts: images,
      monthlyPlans,
      savingsGoals,
      subscriptions,
    }, {
      headers: {
        "Content-Disposition": `attachment; filename="recept-planner-${date}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (cause) {
    console.error("Data export failed", cause);
    return error("書き出しに失敗しました。レシート画像の保存先を確認してください。", 500);
  }
}
