import { getAuth } from "@clerk/express";
import { env } from "../config/env.js";

export function createRequireUser({ authMode, getAuthFn = getAuth }) {
  return function requireUser(request, response, next) {
    if (authMode === "development") {
      request.authUserId = "local_dev_user";
      return next();
    }

    const auth = getAuthFn(request);
    if (!auth.isAuthenticated || !auth.userId) {
      return response.status(401).json({
        error: { code: "UNAUTHENTICATED", message: "Sign in to access this resource." },
      });
    }

    request.authUserId = auth.userId;
    return next();
  };
}

export const requireUser = createRequireUser({ authMode: env.AUTH_MODE });
