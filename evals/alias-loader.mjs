import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export async function resolve(specifier, context, nextResolve) {
  if (!specifier.startsWith("@/")) {
    try {
      return await nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith(".") || !context.parentURL) throw error;
      const basePath = new URL(specifier, context.parentURL).pathname.replace(/^\/(?:([A-Za-z]:))/, "$1");
      const candidates = [`${basePath}.ts`, `${basePath}.tsx`, path.join(basePath, "index.ts")];
      const match = candidates.find((candidate) => existsSync(candidate));
      if (!match) throw error;
      return { url: pathToFileURL(match).href, shortCircuit: true };
    }
  }

  const basePath = path.resolve(process.cwd(), "src", specifier.slice(2));
  const candidates = [basePath, `${basePath}.ts`, `${basePath}.tsx`, path.join(basePath, "index.ts")];
  const match = candidates.find((candidate) => existsSync(candidate));
  if (!match) throw new Error(`Could not resolve TypeScript alias ${specifier}`);

  return { url: pathToFileURL(match).href, shortCircuit: true };
}
