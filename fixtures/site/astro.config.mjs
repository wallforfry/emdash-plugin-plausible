import process from "node:process";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import emdash, { local } from "emdash/astro";
import { sqlite } from "emdash/db";
import { plausiblePlugin } from "emdash-plugin-plausible";

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  server: { allowedHosts: ["fixture.localhost"] },
  integrations: [
    react(),
    emdash({
      database: sqlite({ url: process.env.DATABASE_URL ?? "file:./data/fixture.db" }),
      storage: local({ directory: "./data/uploads", baseUrl: "/_emdash/api/media/file" }),
      plugins: [plausiblePlugin()],
      trustedProxyHeaders: ["x-forwarded-for"],
    }),
  ],
  devToolbar: { enabled: false },
});
