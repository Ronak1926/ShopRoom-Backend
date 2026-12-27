import swaggerUi from "swagger-ui-express";
import type { Express } from "express";
import { openApiSpec } from "./openapi.js";

export function setupSwagger(app: Express): void {
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openApiSpec, {
    customSiteTitle: "CounterCircle API Docs",
    customCss: ".swagger-ui .topbar { display: none }",
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: "none",
      filter: true,
      tagsSorterAlpha: true,
    },
  }));
}
