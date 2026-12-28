import express from "express";
import { handleWebhook } from "./webhook.js";
const app = express();
app.post("/api/stripe/webhook", express.raw({ type: "*/*" }),
  handleWebhook);
app.use(express.json());
app.post("/api/notes", (req, res) => res.json({ saved: req.body.text }));
