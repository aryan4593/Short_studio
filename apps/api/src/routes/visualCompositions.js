import { Router } from "express";
import { visualCompositionsController as controller } from "../controllers/visualCompositionsController.js";

export const visualCompositionsRouter = Router({ mergeParams: true });

visualCompositionsRouter.get("/templates", controller.templates);
visualCompositionsRouter.post("/generate", controller.generate);
visualCompositionsRouter.get("/", controller.list);
visualCompositionsRouter.get("/scenes/:sceneId", controller.getScene);
visualCompositionsRouter.post("/scenes/:sceneId/regenerate", controller.regenerateScene);
visualCompositionsRouter.post("/scenes/:sceneId/validate", controller.validateScene);
visualCompositionsRouter.patch("/scenes/:sceneId", controller.updateScene);
