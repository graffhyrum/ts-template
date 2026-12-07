import { expect, test } from "bun:test";
import { createStore, type Store, type Tenant, type Todo } from "./store.ts";

function mustCreateTenant(store: Store, name: string): Tenant {
  const result = store.createTenant(name);
  if (!result.ok) throw new Error(`expected tenant creation to succeed`);
  return result.tenant;
}

function mustCreateTodo(store: Store, tenantId: unknown, title: string): Todo {
  const result = store.createTodo(tenantId, title);
  if (!result.ok) throw new Error(`expected todo creation to succeed`);
  return result.todo;
}

test("creates a tenant with a trimmed name and branded id", () => {
  const store = createStore();
  const result = store.createTenant("  Acme  ");
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.tenant.name).toBe("Acme");
    expect(result.tenant.id.startsWith("tenant-")).toBe(true);
  }
});

test("rejects empty, whitespace, and non-string tenant names", () => {
  const store = createStore();
  expect(store.createTenant("")).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.createTenant("   ")).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.createTenant(42)).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.createTenant(null)).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.createTenant(undefined)).toEqual({
    ok: false,
    reason: "invalid_input",
  });
});

test("lists created tenants", () => {
  const store = createStore();
  expect(store.listTenants()).toEqual([]);
  mustCreateTenant(store, "Acme");
  mustCreateTenant(store, "Globex");
  expect(store.listTenants()).toHaveLength(2);
});

test("creates a todo with trimmed title for an existing tenant", () => {
  const store = createStore();
  const tenant = mustCreateTenant(store, "Acme");
  const result = store.createTodo(tenant.id, "  Buy milk  ");
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.todo.title).toBe("Buy milk");
    expect(result.todo.tenantId).toBe(tenant.id);
    expect(result.todo.id.startsWith("todo-")).toBe(true);
    expect(result.todo.done).toBe(false);
  }
});

test("rejects todo creation with invalid tenant id or title", () => {
  const store = createStore();
  const tenant = mustCreateTenant(store, "Acme");
  expect(store.createTodo("", "Buy milk")).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.createTodo("   ", "Buy milk")).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.createTodo(null, "Buy milk")).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.createTodo(tenant.id, "")).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.createTodo(tenant.id, "   ")).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.createTodo(tenant.id, 123)).toEqual({
    ok: false,
    reason: "invalid_input",
  });
});

test("rejects todo creation for unknown tenant", () => {
  const store = createStore();
  expect(store.createTodo("nope", "Buy milk")).toEqual({
    ok: false,
    reason: "tenant_not_found",
  });
});

test("lists empty todos for existing tenant without todos", () => {
  const store = createStore();
  const tenant = mustCreateTenant(store, "Acme");
  expect(store.listTodos(tenant.id)).toEqual({ ok: true, todos: [] });
});

test("lists todos only for the given tenant", () => {
  const store = createStore();
  const a = mustCreateTenant(store, "A");
  const b = mustCreateTenant(store, "B");
  mustCreateTodo(store, a.id, "A todo");
  mustCreateTodo(store, b.id, "B todo");
  const result = store.listTodos(a.id);
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.todos).toHaveLength(1);
    expect(result.todos[0]?.title).toBe("A todo");
  }
});

test("lists every todo created for the same tenant", () => {
  const store = createStore();
  const tenant = mustCreateTenant(store, "Acme");
  mustCreateTodo(store, tenant.id, "First");
  mustCreateTodo(store, tenant.id, "Second");
  const result = store.listTodos(tenant.id);
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.todos).toHaveLength(2);
    expect(result.todos.map((todo) => todo.title)).toEqual(["First", "Second"]);
  }
});

test("rejects listTodos for invalid or unknown tenant", () => {
  const store = createStore();
  expect(store.listTodos("")).toEqual({ ok: false, reason: "invalid_input" });
  expect(store.listTodos("   ")).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.listTodos(null)).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.listTodos("nope")).toEqual({
    ok: false,
    reason: "tenant_not_found",
  });
});

test("toggles a todo done state", () => {
  const store = createStore();
  const tenant = mustCreateTenant(store, "Acme");
  const todo = mustCreateTodo(store, tenant.id, "Task");
  const first = store.toggleTodo(todo.id, tenant.id);
  expect(first.ok).toBe(true);
  if (first.ok) expect(first.todo.done).toBe(true);
  const second = store.toggleTodo(todo.id, tenant.id);
  expect(second.ok).toBe(true);
  if (second.ok) expect(second.todo.done).toBe(false);
});

test("rejects toggle for invalid input, unknown todo, or wrong tenant", () => {
  const store = createStore();
  const a = mustCreateTenant(store, "A");
  const b = mustCreateTenant(store, "B");
  const todo = mustCreateTodo(store, a.id, "Task");
  expect(store.toggleTodo("", a.id)).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.toggleTodo(todo.id, "")).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.toggleTodo(null, a.id)).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.toggleTodo("nope", a.id)).toEqual({
    ok: false,
    reason: "todo_not_found",
  });
  expect(store.toggleTodo(todo.id, b.id)).toEqual({
    ok: false,
    reason: "todo_not_found",
  });
});

test("deletes a todo and removes it from tenant listing", () => {
  const store = createStore();
  const tenant = mustCreateTenant(store, "Acme");
  const todo = mustCreateTodo(store, tenant.id, "Task");
  expect(store.deleteTodo(todo.id, tenant.id)).toEqual({ ok: true });
  expect(store.listTodos(tenant.id)).toEqual({ ok: true, todos: [] });
});

test("rejects delete for invalid input, unknown todo, or wrong tenant", () => {
  const store = createStore();
  const a = mustCreateTenant(store, "A");
  const b = mustCreateTenant(store, "B");
  const todo = mustCreateTodo(store, a.id, "Task");
  expect(store.deleteTodo("", a.id)).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.deleteTodo(todo.id, "")).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.deleteTodo(undefined, a.id)).toEqual({
    ok: false,
    reason: "invalid_input",
  });
  expect(store.deleteTodo("nope", a.id)).toEqual({
    ok: false,
    reason: "todo_not_found",
  });
  expect(store.deleteTodo(todo.id, b.id)).toEqual({
    ok: false,
    reason: "todo_not_found",
  });
});
