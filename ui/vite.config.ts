import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

function moonshineWorkerBundling(): Plugin {
  return {
    name: "crewbot-moonshine-worker-bundling",
    enforce: "pre",
    transform(code, id) {
      const normalizedId = id.replaceAll("\\", "/");
      if (normalizedId.endsWith("/@moonshine-ai/moonshine-wasm/dist/stt-worker-host.js")) {
        const packageWorker = "this.worker = spawnModuleWorker(new URL('./stt-worker.js', import.meta.url));";
        if (!code.includes(packageWorker)) {
          this.error("The pinned Moonshine STT worker entry changed; update CrewBot's worker bundling adapter.");
        }
        const packageError = "const error = new Error(event.message || 'STT worker failed');";
        if (!code.includes(packageError)) {
          this.error("The pinned Moonshine worker error handler changed; update CrewBot's diagnostics adapter.");
        }
        return code.replace(
          packageWorker,
          "this.worker = new Worker(new URL('./stt-worker.js', import.meta.url), { type: 'module' });",
        ).replace(
          packageError,
          "const details = [event.filename, event.lineno && `line ${event.lineno}`, event.colno && `column ${event.colno}`].filter(Boolean).join(': ');\n            const error = new Error(event.message || `STT worker failed${details ? ` (${details})` : ''}`);\n            if (event.error instanceof Error) error.cause = event.error;",
        );
      }
      if (normalizedId.endsWith("/@moonshine-ai/moonshine-wasm/dist/stt-worker.js")) {
        const packageErrorFormatter = "const message = err instanceof Error ? err.message : String(err);";
        if (!code.includes(packageErrorFormatter)) {
          this.error("The pinned Moonshine STT worker error formatter changed; update CrewBot's diagnostics adapter.");
        }
        const packageWasmLocator = `const moduleOptions = {
        locateFile: (path) => new URL(path, msg.wasmBaseUrl).href,
    };`;
        if (!code.includes(packageWasmLocator)) {
          this.error("The pinned Moonshine STT WASM loader changed; update CrewBot's asset adapter.");
        }
        const packageLoadTranscriber = "async function loadTranscriber(msg) {";
        if (!code.includes(packageLoadTranscriber)) {
          this.error("The pinned Moonshine transcriber loader changed; update CrewBot's diagnostics adapter.");
        }
        const packageStoreTranscriber = "transcribers.set(msg.transcriberId, next);";
        if (!code.includes(packageStoreTranscriber)) {
          this.error("The pinned Moonshine transcriber setup changed; update CrewBot's diagnostics adapter.");
        }
        const diagnosticFormatter = [
          "const nativeLoadDiagnostics = [];",
          "const runtimeConsoleError = console.error.bind(console);",
          "console.error = (...args) => {",
          "    const line = args.map((value) => typeof value === 'string' ? value : String(value)).join(' ');",
          "    if (nativeLoadDiagnostics.length < 4 && /error|failed|failure|exception|out of memory|invalid|unsupported/i.test(line)) nativeLoadDiagnostics.push(line.slice(0, 300));",
          "    runtimeConsoleError(...args);",
          "};",
          "function describeError(err) {",
          "    let message;",
          "    if (err instanceof Error) {",
          "        const code = err && typeof err === 'object' && typeof err.code === 'number' ? ' (code ' + err.code + ')' : '';",
          "        message = (err.name || 'Error') + code + ': ' + err.message;",
          "    } else {",
          "        message = String(err);",
          "    }",
          "    const diagnostics = nativeLoadDiagnostics.splice(0, 4);",
          "    return message + (diagnostics.length ? ' | Loader details: ' + diagnostics.join(' | ') : '');",
          "}",
          "",
        ].join("\n");
        return `import moonshineWasmUrl from '@moonshine-ai/moonshine-wasm/moonshine.wasm?url';\n${diagnosticFormatter}${code
          .replace(packageWasmLocator, "const moduleOptions = { locateFile: () => moonshineWasmUrl };")
          .replace(packageLoadTranscriber, `${packageLoadTranscriber}\n    nativeLoadDiagnostics.length = 0;\n    if (globalThis.crossOriginIsolated === false || typeof SharedArrayBuffer === 'undefined') {\n        throw new Error('The speech worker is missing the isolation support required for local recognition. Restart CrewBot after updating.');\n    }`)
          .replace(packageStoreTranscriber, `${packageStoreTranscriber}\n    nativeLoadDiagnostics.length = 0;`)
          .replaceAll(packageErrorFormatter, "const message = describeError(err);")}`;
      }
      if (normalizedId.endsWith("/@moonshine-ai/moonshine-wasm/dist/moonshine.mjs")) {
        // This browser build never runs Moonshine's Node-only worker bootstrap.
        const packageNodeBootstrap =
          'if(ENVIRONMENT_IS_NODE){const{createRequire}=await import("module");var require=createRequire(import.meta.url);var worker_threads=require("worker_threads");global.Worker=worker_threads.Worker;ENVIRONMENT_IS_WORKER=!worker_threads.isMainThread;ENVIRONMENT_IS_PTHREAD=ENVIRONMENT_IS_WORKER&&worker_threads["workerData"]=="em-pthread"}';
        if (!code.includes(packageNodeBootstrap)) {
          this.error("The pinned Moonshine browser entry changed; review CrewBot's browser compatibility adapter.");
        }
        const packagePthreadNodeFlag =
          "if (isNode) isPthread = (await import('worker_threads')).workerData === 'em-pthread';";
        if (!code.includes(packagePthreadNodeFlag)) {
          this.error("The pinned Moonshine worker runtime changed; review CrewBot's browser compatibility adapter.");
        }
        const packageThreadPool = "var pthreadPoolSize=navigator.hardwareConcurrency;";
        if (!code.includes(packageThreadPool)) {
          this.error("The pinned Moonshine pthread pool changed; review CrewBot's worker resource cap.");
        }
        return code
          .replace(packageNodeBootstrap, "")
          .replace(packagePthreadNodeFlag, "")
          // A native webview can report every host thread, creating a large
          // pool of WASM workers before the first transcription. Four workers
          // are enough for the tiny streaming model and keep startup bounded.
          .replace(packageThreadPool, "var pthreadPoolSize=Math.max(2,Math.min(navigator.hardwareConcurrency||2,4));");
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
  name: "crewbot-megathread-voice-isolation",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const url = new URL(request.url || "/", "http://localhost");
      if (url.searchParams.get("crewbot-window") === "megathread-pet") {
        response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
        response.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
      }
      if (
        url.searchParams.has("worker_file") ||
        /\.(?:js|mjs|wasm)$/.test(url.pathname)
      ) {
        response.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
      }
      next();
    });
  },
};

export default defineConfig({
  plugins: [moonshineWorkerBundling(), react(), tailwindcss(), megathreadVoiceIsolation],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  optimizeDeps: { exclude: ["@moonshine-ai/moonshine-wasm"] },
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
