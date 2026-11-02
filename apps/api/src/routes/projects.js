import { Router } from "express";
import { getProjects, postProject } from "../controllers/projectsController.js";

export const projectRouter = Router();

projectRouter.get("/", getProjects);
projectRouter.post("/", postProject);
