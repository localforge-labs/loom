import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

function moonshineWorkerBundling(): Plugin {
  return {
    name: "loom-moonshine-worker-bundling",
    enforce: "pre",
    transform(code, id) {
      const normalizedId = id.replaceAll("\\", "/");
      if (normalizedId.endsWith("/@moonshine-ai/moonshine-wasm/dist/stt-worker-host.js")) {
        const packageWorker = "this.worker = spawnModuleWorker(new URL('./stt-worker.js', import.meta.url));";
        if (!code.includes(packageWorker)) {
          this.error("The pinned Moonshine STT worker entry changed; update Loom's worker bundling adapter.");
        }
        return code.replace(
          packageWorker,
          "this.worker = new Worker(new URL('./stt-worker.js', import.meta.url), { type: 'module' });",
        );
      }
      if (normalizedId.endsWith("/@moonshine-ai/moonshine-wasm/dist/stt-worker.js")) {
        const packageWasmLocator = `const moduleOptions = {
        locateFile: (path) => new URL(path, msg.wasmBaseUrl).href,
    };`;
        if (!code.includes(packageWasmLocator)) {
          this.error("The pinned Moonshine STT WASM loader changed; update Loom's asset adapter.");
        }
        return code.replace(packageWasmLocator, "const moduleOptions = {};");
      }
      if (normalizedId.endsWith("/@moonshine-ai/moonshine-wasm/dist/moonshine.mjs")) {
        // This browser build never runs Moonshine's Node-only worker bootstrap.
        const packageNodeBootstrap =
          'if(ENVIRONMENT_IS_NODE){const{createRequire}=await import("module");var require=createRequire(import.meta.url);var worker_threads=require("worker_threads");global.Worker=worker_threads.Worker;ENVIRONMENT_IS_WORKER=!worker_threads.isMainThread;ENVIRONMENT_IS_PTHREAD=ENVIRONMENT_IS_WORKER&&worker_threads["workerData"]=="em-pthread"}';
        if (!code.includes(packageNodeBootstrap)) {
          this.error("The pinned Moonshine browser entry changed; review Loom's browser compatibility adapter.");
        }
        const packagePthreadNodeFlag =
          "if (isNode) isPthread = (await import('worker_threads')).workerData === 'em-pthread';";
        if (!code.includes(packagePthreadNodeFlag)) {
          this.error("The pinned Moonshine worker runtime changed; review Loom's browser compatibility adapter.");
        }
        return code.replace(packageNodeBootstrap, "").replace(packagePthreadNodeFlag, "");
      }
      if (normalizedId.endsWith("/zod/v4/core/regexes.js")) {
        // These upstream documentation comments contain Rollup's pure-annotation marker;
        // remove only the comments that trigger false-positive build warnings.
        return code.replace(
          /\/\*\* Anchors a pattern source\. The interpolation lives here rather than at the call site because[\s\S]*?pinned `date` into every bundle\. \*\/\n/,
          "",
        );
      }
      if (normalizedId.endsWith("/zod/v4/core/util.js")) {
        return code.replace(
          /\/\/ Wrapped in a `@__PURE__` IIFE: esbuild never tree-shakes a top-level initializer that contains a member access on `Number`, so the bare object literal survived into every bundle\.\n/,
          "",
        );
      }
      return null;
    },
  };
}

const megathreadVoiceIsolation: Plugin = {
  name: "loom-megathread-voice-isolation",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const url = new URL(request.url || "/", "http://localhost");
      if (url.searchParams.get("loom-window") === "megathread-pet") {
        response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
        response.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
      }
      next();
    });
  },
};

export default defineConfig({
  plugins: [moonshineWorkerBundling(), react(), tailwindcss(), megathreadVoiceIsolation],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  server: {
    port: 5199,
    strictPort: true,
    clearScreen: false,
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
  worker: { format: "es", plugins: () => [moonshineWorkerBundling()] },
  build: {
    target: "esnext",
    outDir: "dist",
    emptyOutDir: true,
  },
});
