import { Router } from "express";
import { scriptsController } from "../controllers/scriptsController.js";

export const scriptsRouter = Router();

scriptsRouter.post("/generate", scriptsController.generate);
scriptsRouter.get("/project/:projectId", scriptsController.listProject);
scriptsRouter.get("/:id", scriptsController.get);
scriptsRouter.patch("/:id", scriptsController.update);
scriptsRouter.post("/:id/regenerate", scriptsController.regenerate);
scriptsRouter.post("/:id/approve", scriptsController.approve);
