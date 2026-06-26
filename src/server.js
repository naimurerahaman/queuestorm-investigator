// HTTP layer: Express app exposing GET /health and POST /analyze-ticket.
// Designed to NEVER crash or hang on bad input — every path returns a controlled
// JSON response, and no stack traces / secrets are ever leaked to the client.
import express from "express";
import { pathToFileURL } from "node:url";
import { validateRequest } from "./schema.js";
import { analyzeTicket } from "./analyze.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");

  // Parse JSON with a hard size cap. A parse failure is caught below as 400.
  app.use(express.json({ limit: "1mb" }));

  // Body-parser / malformed-JSON errors surface here → controlled 400.
  app.use((err, req, res, next) => {
    if (err) {
      return res.status(400).json({ error: "Malformed JSON request body." });
    }
    next();
  });

  app.get("/health", (req, res) => {
    res.status(200).json({ status: "ok" });
  });

  app.post("/analyze-ticket", (req, res) => {
    try {
      const result = validateRequest(req.body);
      if (!result.ok) {
        return res.status(result.code).json({ error: result.message });
      }
      const response = analyzeTicket(result.data);
      return res.status(200).json(response);
    } catch (e) {
      // Never expose internals. Log server-side only.
      console.error("analyze-ticket error:", e?.message);
      return res.status(500).json({ error: "Internal error while analyzing the ticket." });
    }
  });

  // 404 for anything else (the harness only calls the two endpoints above).
  app.use((req, res) => {
    res.status(404).json({ error: "Not found." });
  });

  // Final safety net for unexpected errors.
  app.use((err, req, res, next) => {
    console.error("unhandled error:", err?.message);
    if (res.headersSent) return next(err);
    res.status(500).json({ error: "Internal error." });
  });

  return app;
}

// Start the server only when run directly (not when imported by tests).
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const app = createApp();
  const port = parseInt(process.env.PORT, 10) || 8000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`QueueStorm Investigator listening on 0.0.0.0:${port}`);
  });
}
