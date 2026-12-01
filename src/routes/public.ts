import { Router } from "express";
import { contactHandler, newsletterHandler, newsletterUnsubscribeHandler } from "../controllers/publicForms.controller.js";
import { publicStatsHandler } from "../controllers/publicStats.controller.js";
import { contactLimiter, newsletterLimiter, newsletterUnsubscribeLimiter, publicStatsLimiter } from "../middleware/rateLimiters.js";

export const publicRouter = Router();

publicRouter.post("/contact", contactLimiter, contactHandler);
publicRouter.post("/newsletter", newsletterLimiter, newsletterHandler);
publicRouter.post("/newsletter/unsubscribe", newsletterUnsubscribeLimiter, newsletterUnsubscribeHandler);
publicRouter.get("/stats", publicStatsLimiter, publicStatsHandler);
