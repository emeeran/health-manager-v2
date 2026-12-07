import { apiRequest } from "../api-client";
import type { Credentials, User } from "../types/auth";

export function register(credentials: Credentials): Promise<User> {
  return apiRequest<User>("/auth/register", {
    method: "POST",
    body: credentials,
  });
}

/** Sign in; sets the auth cookies. */
export function login(credentials: Credentials): Promise<User> {
  return apiRequest<User>("/auth/login", {
    method: "POST",
    body: credentials,
  });
}

/** The signed-in user. */
export function getMe(): Promise<User> {
  return apiRequest<User>("/auth/me");
}

/** Rotate auth cookies. */
export function refresh(): Promise<void> {
  return apiRequest<void>("/auth/refresh", { method: "POST" });
}

export function logout(): Promise<void> {
  return apiRequest<void>("/auth/logout", { method: "POST" });
}
