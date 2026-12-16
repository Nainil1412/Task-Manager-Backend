import { Router } from "express";
import { createTaskController } from "../controllers/taskController.js";

export function createTaskRouter(service) {
  const router = Router();
  const controller = createTaskController(service);
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (["POST", "PUT", "PATCH"].includes(req.method) && !req.is("application/json")) {
      return res
        .status(415)
        .json({ error: "Content-Type must be application/json." });
    }
    next();
  });

  router.get("/", controller.list);
  router.get("/:id", controller.get);
  router.post("/", controller.create);
  router.put("/:id", controller.updateStatus);
  router.patch("/:id", controller.update);
  router.delete("/:id", controller.remove);
  return router;
}
