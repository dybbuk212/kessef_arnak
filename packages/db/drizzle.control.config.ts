import { defineConfig } from "drizzle-kit";
export default defineConfig({
  schema: "./src/control/schema.ts",
  out: "./migrations/control",
  dialect: "sqlite",
});
