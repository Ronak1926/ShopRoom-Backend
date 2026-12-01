/**
 * controllers/publicStats.controller.ts — The landing page's headline numbers.
 * Reachable without signing in, so it takes no input and is rate limited and cacheable.
 */

import type { Request, Response } from "express";
import { getPublicStats } from "../services/publicStats.service.js";

// GET /api/public/stats
export async function publicStatsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const stats = await getPublicStats();
    res.set("Cache-Control", "public, max-age=300");
    res.json({ data: stats });
  } catch (err) {
    console.error("Public stats failed:", (err as Error)?.message);
    res.status(500).json({ message: "Could not load the numbers right now." });
  }
}
