import { logger } from "../utils/logger.js";
import { HttpError } from "../utils/httpError.js";

export function errorHandler(error, _request, response, _next) {
  if (error instanceof HttpError) {
    return response
      .status(error.status)
      .json({ error: { code: error.code, message: error.message } });
  }
  if (error?.type === "entity.parse.failed") {
    return response
      .status(400)
      .json({ error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
  }
  logger.error({ err: error }, "Unhandled request error");
  response
    .status(500)
    .json({ error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" } });
}
