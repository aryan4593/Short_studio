import { Router } from "express";
import { getProjects, postProject } from "../controllers/projectsController.js";
import { generateShort } from "../controllers/shortsController.js";

export const projectRouter = Router();

projectRouter.get("/", getProjects);
projectRouter.post("/", postProject);
projectRouter.post("/generate", generateShort);
