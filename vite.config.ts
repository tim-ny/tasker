import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import ui from "@nuxt/ui/vite";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  // The API runs on wrangler dev (npm run dev:api); proxy /api so the SPA
  // talks to it same-origin in development, exactly like in production.
  // The CSRF guard compares the Origin host with the request host; through
  // the proxy those differ (localhost:5173 vs 127.0.0.1:8787), so point both
  // at the API host — production is untouched (same origin).
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => {
            proxyReq.setHeader("Origin", "http://127.0.0.1:8787");
          });
        },
      },
    },
  },
  plugins: [
    vue(),
    ui({
      // Bundle every discovered `i-tabler-*` icon from the local
      // `@iconify-json/tabler` package. Keep production strict-CSP: no
      // runtime requests to Iconify APIs, no third-party scripts.
      icon: {
        clientBundle: {
          scan: true,
        },
      },
      ui: {
        colors: {
          primary: "blue",
          secondary: "sky",
          neutral: "slate",
        },
        icons: {
          arrowDown: "i-tabler-arrow-down",
          arrowLeft: "i-tabler-arrow-left",
          arrowRight: "i-tabler-arrow-right",
          arrowUp: "i-tabler-arrow-up",
          caution: "i-tabler-alert-square-rounded",
          check: "i-tabler-check",
          chevronDoubleLeft: "i-tabler-chevrons-left",
          chevronDoubleRight: "i-tabler-chevrons-right",
          chevronDown: "i-tabler-chevron-down",
          chevronLeft: "i-tabler-chevron-left",
          chevronRight: "i-tabler-chevron-right",
          chevronUp: "i-tabler-chevron-up",
          close: "i-tabler-x",
          copy: "i-tabler-copy",
          copyCheck: "i-tabler-copy-check",
          dark: "i-tabler-moon",
          drag: "i-tabler-grip-vertical",
          edit: "i-tabler-pencil",
          ellipsis: "i-tabler-dots",
          error: "i-tabler-square-rounded-x",
          external: "i-tabler-external-link",
          eye: "i-tabler-eye",
          eyeOff: "i-tabler-eye-off",
          file: "i-tabler-file",
          folder: "i-tabler-folder",
          folderOpen: "i-tabler-folder-open",
          hash: "i-tabler-hash",
          info: "i-tabler-info-square-rounded",
          light: "i-tabler-sun",
          loading: "i-tabler-loader-2",
          menu: "i-tabler-menu",
          minus: "i-tabler-minus",
          panelClose: "i-tabler-layout-sidebar-left-collapse",
          panelOpen: "i-tabler-layout-sidebar-left-expand",
          plus: "i-tabler-plus",
          reload: "i-tabler-reload",
          search: "i-tabler-search",
          stop: "i-tabler-player-stop",
          star: "i-tabler-star",
          success: "i-tabler-square-rounded-check",
          system: "i-tabler-device-desktop",
          tip: "i-tabler-bulb",
          trash: "i-tabler-trash",
          upload: "i-tabler-upload",
          warning: "i-tabler-alert-triangle",
        },
        input: {
          defaultVariants: {
            variant: "subtle",
          },
        },
        select: {
          defaultVariants: {
            variant: "subtle",
          },
        },
        textarea: {
          defaultVariants: {
            variant: "subtle",
          },
        },
        selectMenu: {
          defaultVariants: {
            variant: "subtle",
          },
        },
        inputMenu: {
          defaultVariants: {
            variant: "subtle",
          },
        },
        inputNumber: {
          defaultVariants: {
            variant: "subtle",
          },
        },
        inputTags: {
          defaultVariants: {
            variant: "subtle",
          },
        },
        inputDate: {
          defaultVariants: {
            variant: "subtle",
          },
        },
        inputTime: {
          defaultVariants: {
            variant: "subtle",
          },
        },
        pinInput: {
          defaultVariants: {
            variant: "subtle",
          },
        },
      },
    }),
  ],
});
