import { Router } from "express";
import { videosController as controller } from "../controllers/videosController.js";

export const videosRouter = Router({ mergeParams: true });

videosRouter.post("/render", controller.render);
videosRouter.get("/", controller.list);
videosRouter.get("/:videoId/content", controller.getContent);
