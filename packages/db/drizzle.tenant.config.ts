import { defineConfig } from "drizzle-kit";
export default defineConfig({
  schema: "./src/tenant/schema.ts",
  out: "./migrations/tenant",
  dialect: "sqlite",
});
