import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../../", import.meta.url));
const source = join(root, "src/app/globals.css");
const output = join(root, "android/app/build/local-web");
await mkdir(output, { recursive: true });

await Promise.all([
  build({
    absWorkingDir: root,
    entryPoints: ["android/web/main.tsx"],
    outfile: join(output, "main.js"),
    bundle: true,
    minify: true,
    target: "chrome120",
    jsx: "automatic",
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
      "process.env.NEXT_PUBLIC_STANDALONE": JSON.stringify("1"),
    },
    alias: {
      "next/link": "./android/web/link.tsx",
      "next/navigation": "./android/web/navigation.ts",
    },
  }),
  postcss([tailwind({ base: root, optimize: true })])
    .process(await readFile(source, "utf8"), { from: source })
    .then((result) => writeFile(join(output, "main.css"), result.css)),
  copyFile(join(root, "android/web/index.html"), join(output, "index.html")),
]);
