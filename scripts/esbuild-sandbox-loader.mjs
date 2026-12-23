// ESM resolve hook：仅把 Vite/VitePress 对 `esbuild` 的导入重定向到沙箱友好的替身。
export async function resolve(specifier, context, nextResolve) {
  if (
    specifier === 'esbuild' &&
    typeof context.parentURL === 'string' &&
    (context.parentURL.includes('/node_modules/vite/') ||
      context.parentURL.includes('/node_modules/vitepress/'))
  ) {
    return {
      url: new URL('./esbuild-sandbox-shim.mjs', import.meta.url).href,
      shortCircuit: true,
    };
  }
  return nextResolve(specifier, context);
}
