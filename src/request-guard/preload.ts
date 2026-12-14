/*
 * Loaded by Node before the server (`node --import`), so the request guard
 * sees the server's very first request. See `./guard.ts`.
 */
import { installRequestGuard } from "./guard.ts";

installRequestGuard();
