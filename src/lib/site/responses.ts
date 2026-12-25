/** Text for agents. `*`: a browser-based agent may fetch it from anywhere. */
export function textResponse(
  body: string,
  type: "text/markdown" | "text/plain",
  headers?: Record<string, string>,
  status = 200,
): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": `${type}; charset=utf-8`,
      "Access-Control-Allow-Origin": "*",
      ...headers,
    },
  });
}

export function jsonResponse(
  body: unknown,
  type = "application/json",
): Response {
  return new Response(JSON.stringify(body, null, 2), {
    headers: { "Content-Type": type, "Access-Control-Allow-Origin": "*" },
  });
}
