// Test-only Node loader: Next/TS bundler resolves extensionless local TS modules,
// while Node's native TS stripping requires a full .ts filename.
// No application or production import resolution is changed.
export async function resolve(specifier, context, nextResolve) {
  if ((context.parentURL || "").endsWith(".ts") &&
      /^\.\.?\//.test(specifier) && !/\.[A-Za-z0-9]+$/.test(specifier)) {
    try {
      return await nextResolve(specifier + ".ts", context);
    } catch (error) {
      if (error?.code !== "ERR_MODULE_NOT_FOUND") throw error;
    }
  }
  return nextResolve(specifier, context);
}
