import { type } from "arktype";

const tenantSchema = type({ id: "string", name: "string" });
const tenantsSchema = tenantSchema.array();
const todoSchema = type({
  id: "string",
  tenantId: "string",
  title: "string",
  done: "boolean",
});
const todosSchema = todoSchema.array();

type Tenant = typeof tenantSchema.infer;
type Todo = typeof todoSchema.infer;

export type Transport = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export type ClientView = {
  readonly setTenantOptionsHtml: (html: string) => void;
  readonly setSelectedTenant: (tenantId: string) => void;
  readonly setTodosHtml: (html: string) => void;
  readonly clearNewTenantInput: () => void;
  readonly clearNewTodoInput: () => void;
};

export type TodoClient = {
  readonly loadTenants: () => Promise<void>;
  readonly selectTenant: (tenantId: string) => Promise<void>;
  readonly addTenant: (name: string) => Promise<void>;
  readonly addTodo: (title: string) => Promise<void>;
  readonly toggleTodo: (id: string) => Promise<void>;
  readonly deleteTodo: (id: string) => Promise<void>;
};

type ClientState = {
  currentTenantId: string | undefined;
};

export function createTodoClient(
  transport: Transport,
  view: ClientView,
): TodoClient {
  const state: ClientState = { currentTenantId: undefined };

  return {
    loadTenants: () => loadTenants(state, transport, view),
    selectTenant: (tenantId) => selectTenant(state, transport, view, tenantId),
    addTenant: (name) => addTenant(state, transport, view, name),
    addTodo: (title) => addTodo(state, transport, view, title),
    toggleTodo: (id) => toggleTodo(state, transport, view, id),
    deleteTodo: (id) => deleteTodo(state, transport, view, id),
  };
}

async function addTenant(
  state: ClientState,
  transport: Transport,
  view: ClientView,
  name: string,
): Promise<void> {
  const response = await transport("/api/tenants", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!response.ok) return;
  const tenant = await decodeJson(response, tenantSchema);
  if (tenant === undefined) return;
  view.clearNewTenantInput();
  state.currentTenantId = tenant.id;
  await loadTenants(state, transport, view);
}

async function loadTenants(
  state: ClientState,
  transport: Transport,
  view: ClientView,
): Promise<void> {
  const response = await transport("/api/tenants");
  if (!response.ok) return;
  const tenants = await decodeJson(response, tenantsSchema);
  if (tenants === undefined) return;
  view.setTenantOptionsHtml(renderTenantOptions(tenants));
  if (state.currentTenantId === undefined && tenants.length > 0) {
    state.currentTenantId = tenants[0]?.id;
  }
  if (state.currentTenantId !== undefined) {
    view.setSelectedTenant(state.currentTenantId);
    await loadTodos(state.currentTenantId, transport, view);
  }
}

async function selectTenant(
  state: ClientState,
  transport: Transport,
  view: ClientView,
  tenantId: string,
): Promise<void> {
  state.currentTenantId = tenantId;
  await loadTodos(tenantId, transport, view);
}

async function addTodo(
  state: ClientState,
  transport: Transport,
  view: ClientView,
  title: string,
): Promise<void> {
  if (state.currentTenantId === undefined) return;
  const response = await transport("/api/todos", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tenantId: state.currentTenantId, title }),
  });
  if (!response.ok) return;
  view.clearNewTodoInput();
  await loadTodos(state.currentTenantId, transport, view);
}

async function toggleTodo(
  state: ClientState,
  transport: Transport,
  view: ClientView,
  id: string,
): Promise<void> {
  if (state.currentTenantId === undefined) return;
  const response = await transport(
    `/api/todos/${encodeURIComponent(id)}?tenantId=${encodeURIComponent(state.currentTenantId)}`,
    { method: "PATCH" },
  );
  if (!response.ok) return;
  await loadTodos(state.currentTenantId, transport, view);
}

async function deleteTodo(
  state: ClientState,
  transport: Transport,
  view: ClientView,
  id: string,
): Promise<void> {
  if (state.currentTenantId === undefined) return;
  const response = await transport(
    `/api/todos/${encodeURIComponent(id)}?tenantId=${encodeURIComponent(state.currentTenantId)}`,
    { method: "DELETE" },
  );
  if (!response.ok) return;
  await loadTodos(state.currentTenantId, transport, view);
}

async function loadTodos(
  tenantId: string,
  transport: Transport,
  view: ClientView,
): Promise<void> {
  const response = await transport(
    `/api/todos?tenantId=${encodeURIComponent(tenantId)}`,
  );
  if (!response.ok) return;
  const todos = await decodeJson(response, todosSchema);
  if (todos === undefined) return;
  view.setTodosHtml(renderTodos(todos));
}

async function decodeJson<T>(
  response: Response,
  schema: (data: unknown) => T | type.errors,
): Promise<T | undefined> {
  try {
    const parsed: unknown = await response.json();
    const result = schema(parsed);
    if (result instanceof type.errors) return undefined;
    return result;
  } catch {
    return undefined;
  }
}

function renderTenantOptions(tenants: readonly Tenant[]): string {
  return tenants
    .map(
      (tenant) =>
        `<option value="${escapeHtml(tenant.id)}">${escapeHtml(tenant.name)}</option>`,
    )
    .join("");
}

function renderTodos(todos: readonly Todo[]): string {
  return todos
    .map(
      (todo) =>
        `<div class="todo"><input type="checkbox" data-id="${escapeHtml(todo.id)}" ${todo.done ? "checked" : ""}/><span class="${todo.done ? "done" : ""}">${escapeHtml(todo.title)}</span><button data-delete="${escapeHtml(todo.id)}">x</button></div>`,
    )
    .join("");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
