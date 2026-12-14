import { Router } from "express";
import { mediaController as controller } from "../controllers/mediaController.js";

export const mediaRouter = Router({ mergeParams: true });

mediaRouter.post("/prepare", controller.prepare);
mediaRouter.get("/", controller.list);
mediaRouter.get("/assets/:assetId/content", controller.getContent);
