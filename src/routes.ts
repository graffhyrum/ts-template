import type { Store } from "./store.ts";

type FailureReason = "invalid_input" | "tenant_not_found" | "todo_not_found";

export function createApiHandler(
  store: Store,
): (request: Request) => Promise<Response> {
  return async (request: Request) => handleRequest(store, request);
}

async function handleRequest(
  store: Store,
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/tenants" && method === "GET") {
    return jsonResponse(200, store.listTenants());
  }
  if (path === "/api/tenants" && method === "POST") {
    return handleCreateTenant(store, request);
  }
  if (path === "/api/todos" && method === "GET") {
    return handleListTodos(store, url);
  }
  if (path === "/api/todos" && method === "POST") {
    return handleCreateTodo(store, request);
  }
  const todoMatch = path.match(/^\/api\/todos\/([^/]+)$/);
  if (todoMatch !== null) {
    const id = todoMatch[1];
    if (method === "PATCH") return handleToggleTodo(store, id, url);
    if (method === "DELETE") return handleDeleteTodo(store, id, url);
  }
  return jsonResponse(404, { error: "not found" });
}

async function handleCreateTenant(
  store: Store,
  request: Request,
): Promise<Response> {
  const body = await readJson(request);
  const result = store.createTenant(body?.name);
  if (!result.ok) return failureResponse(result.reason);
  return jsonResponse(201, result.tenant);
}

function handleListTodos(store: Store, url: URL): Response {
  const result = store.listTodos(url.searchParams.get("tenantId"));
  if (!result.ok) return failureResponse(result.reason);
  return jsonResponse(200, result.todos);
}

async function handleCreateTodo(
  store: Store,
  request: Request,
): Promise<Response> {
  const body = await readJson(request);
  const result = store.createTodo(body?.tenantId, body?.title);
  if (!result.ok) return failureResponse(result.reason);
  return jsonResponse(201, result.todo);
}

function handleToggleTodo(
  store: Store,
  id: string | undefined,
  url: URL,
): Response {
  const result = store.toggleTodo(id, url.searchParams.get("tenantId"));
  if (!result.ok) return failureResponse(result.reason);
  return jsonResponse(200, result.todo);
}

function handleDeleteTodo(
  store: Store,
  id: string | undefined,
  url: URL,
): Response {
  const result = store.deleteTodo(id, url.searchParams.get("tenantId"));
  if (!result.ok) return failureResponse(result.reason);
  return new Response(null, { status: 204 });
}

async function readJson(
  request: Request,
): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null) return undefined;
    return parsed as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function failureResponse(reason: FailureReason): Response {
  if (reason === "invalid_input") {
    return jsonResponse(400, { error: "invalid input" });
  }
  if (reason === "tenant_not_found") {
    return jsonResponse(404, { error: "tenant not found" });
  }
  return jsonResponse(404, { error: "todo not found" });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
