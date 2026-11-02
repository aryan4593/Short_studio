import { Router } from "express";
import { getGenerationJob } from "../controllers/projectsController.js";

export const generationJobRouter = Router();

generationJobRouter.get("/:jobId", getGenerationJob);
