import { defineConfig } from "astro/config";
import vercel from "@astrojs/vercel";
import { testWebProxySecurity } from "./src/lib/api/test-web-proxy-security.js";

export default defineConfig({
  site: "https://vetit.online",
  output: "server",
  adapter: vercel(),
  security: testWebProxySecurity(),
  vite: {
    ssr: {
      noExternal: ["@supabase/ssr", "@supabase/supabase-js"],
    },
  },
});
