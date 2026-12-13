import { env } from "cloudflare:workers";
import { room } from "./service.js";

export async function POST(request: Request) {
  try {
    if (!env.DB) throw Error("Missing room database");
    return await room(request, env.DB);
  } catch (error) {
    console.error("Room service", error instanceof Error ? error.message : "Request failed");
    return Response.json({ error: "Room service temporarily unavailable" }, { status: 503 });
  }
}
