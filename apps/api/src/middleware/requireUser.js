import { getAuth } from "@clerk/express";
import { env } from "../config/env.js";

export function requireUser(request, response, next) {
  if (env.AUTH_MODE === "development") {
    request.authUserId = "local_dev_user";
    return next();
  }

  const auth = getAuth(request);
  if (!auth.isAuthenticated || !auth.userId) {
    return response.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "Sign in to access this resource." },
    });
  }

  request.authUserId = auth.userId;
  return next();
}
