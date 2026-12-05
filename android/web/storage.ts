import { defaultCategories } from "@/lib/default-categories";
import type { transferSchema } from "@/lib/validations/data-transfer";
import type { z } from "zod/v4";

export type PlannerData = z.infer<typeof transferSchema>;

const emptyData: PlannerData = {
  format: "recept-planner-transfer",
  version: 1,
  categories: defaultCategories.map((category, index) => ({
    ...category,
    type: category.type === "income" ? "income" : "expense",
    id: index + 1,
    createdAt: new Date().toISOString(),
  })),
  transactions: [],
  receipts: [],
  monthlyPlans: [],
  savingsGoals: [],
  subscriptions: [],
};

let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("recept-planner", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("data");
      request.result.createObjectStore("receipt-images", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

interface AccessOptions {
  write: boolean;
  loadImages?: number | "all";
  saveImages?: boolean;
}

interface StoredImage {
  id: number;
  image: string;
}

export async function accessData<T>(
  { write, loadImages, saveImages }: AccessOptions,
  operation: (data: PlannerData) => T,
): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const usesImages = loadImages !== undefined || saveImages;
    const transaction = db.transaction(usesImages ? ["data", "receipt-images"] : ["data"], write ? "readwrite" : "readonly");
    const store = transaction.objectStore("data");
    const imageStore = usesImages ? transaction.objectStore("receipt-images") : undefined;
    const request = store.get("planner");
    let result: T;
    let failure: unknown;

    function run(data: PlannerData) {
      try {
        result = operation(data);
        if (!write) return;
        if (saveImages && imageStore) {
          data.receipts = data.receipts.map((receipt) => {
            if (receipt.image) imageStore.put({ id: receipt.id, image: receipt.image });
            return { ...receipt, image: "" };
          });
        }
        store.put(data, "planner");
      } catch (cause) {
        failure = cause;
        transaction.abort();
      }
    }

    request.onsuccess = () => {
      const data: PlannerData = request.result ?? structuredClone(emptyData);
      if (!imageStore || loadImages === undefined) {
        run(data);
        return;
      }

      const imageRequest = loadImages === "all" ? imageStore.getAll() : imageStore.get(loadImages);
      imageRequest.onsuccess = () => {
        const loaded = imageRequest.result as StoredImage | StoredImage[] | undefined;
        const images = Array.isArray(loaded) ? loaded : loaded ? [loaded] : [];
        const byId = new Map(images.map((image) => [image.id, image.image]));
        for (const receipt of data.receipts) receipt.image = byId.get(receipt.id) ?? "";
        run(data);
      };
    };

    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error("保存できませんでした"));
  });
}
