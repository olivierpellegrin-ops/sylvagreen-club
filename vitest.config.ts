import { defineConfig } from "vitest/config";

// Tests du moteur de simulation (brique S5, spec §4.2) : le moteur est
// isolé et testable sans base de données. La CI exécute `npm run test`.

export default defineConfig({
  test: {
    environment: "node",
    include: ["lib/engine/**/*.test.ts"],
  },
});
