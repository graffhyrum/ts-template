import { type } from "arktype";

const NonEmptyTrimmedString = type("string.trim").to("string > 0");
const TenantId = type("string.trim").to("string > 0").brand("TenantId");
const TodoId = type("string.trim").to("string > 0").brand("TodoId");

export type TenantId = typeof TenantId.infer;
export type TodoId = typeof TodoId.infer;

export type Tenant = {
  readonly id: TenantId;
  readonly name: string;
};

export type Todo = {
  readonly id: TodoId;
  readonly tenantId: TenantId;
  readonly title: string;
  readonly done: boolean;
  readonly createdAt: number;
};

export type CreateTenantResult =
  | { readonly ok: true; readonly tenant: Tenant }
  | { readonly ok: false; readonly reason: "invalid_input" };

export type CreateTodoResult =
  | { readonly ok: true; readonly todo: Todo }
  | {
      readonly ok: false;
      readonly reason: "invalid_input" | "tenant_not_found";
    };

export type ListTodosResult =
  | { readonly ok: true; readonly todos: readonly Todo[] }
  | {
      readonly ok: false;
      readonly reason: "invalid_input" | "tenant_not_found";
    };

export type ToggleTodoResult =
  | { readonly ok: true; readonly todo: Todo }
  | { readonly ok: false; readonly reason: "invalid_input" | "todo_not_found" };

export type DeleteTodoResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "invalid_input" | "todo_not_found" };

export type Store = {
  readonly createTenant: (name: unknown) => CreateTenantResult;
  readonly listTenants: () => readonly Tenant[];
  readonly createTodo: (tenantId: unknown, title: unknown) => CreateTodoResult;
  readonly listTodos: (tenantId: unknown) => ListTodosResult;
  readonly toggleTodo: (id: unknown, tenantId: unknown) => ToggleTodoResult;
  readonly deleteTodo: (id: unknown, tenantId: unknown) => DeleteTodoResult;
};

export function createStore(): Store {
  const tenants = new Map<TenantId, Tenant>();
  const todos = new Map<TodoId, Todo>();
  const tenantTodos = new Map<TenantId, Set<TodoId>>();

  return {
    createTenant: (rawName) => {
      const name = parseTrimmedString(rawName);
      if (name === undefined) return { ok: false, reason: "invalid_input" };
      const tenant: Tenant = { id: newTenantId(), name };
      tenants.set(tenant.id, tenant);
      return { ok: true, tenant };
    },
    listTenants: () => [...tenants.values()],
    createTodo: (rawTenantId, rawTitle) => {
      const tenantId = parseTenantId(rawTenantId);
      const title = parseTrimmedString(rawTitle);
      if (tenantId === undefined || title === undefined) {
        return { ok: false, reason: "invalid_input" };
      }
      if (!tenants.has(tenantId)) {
        return { ok: false, reason: "tenant_not_found" };
      }
      const todo: Todo = {
        id: newTodoId(),
        tenantId,
        title,
        done: false,
        createdAt: Date.now(),
      };
      todos.set(todo.id, todo);
      const ids = tenantTodos.get(tenantId);
      if (ids) ids.add(todo.id);
      else tenantTodos.set(tenantId, new Set([todo.id]));
      return { ok: true, todo };
    },
    listTodos: (rawTenantId) => {
      const tenantId = parseTenantId(rawTenantId);
      if (tenantId === undefined) return { ok: false, reason: "invalid_input" };
      if (!tenants.has(tenantId)) {
        return { ok: false, reason: "tenant_not_found" };
      }
      const listedTodos: Todo[] = [];
      const ids = tenantTodos.get(tenantId);
      if (ids) {
        for (const id of ids) {
          const todo = todos.get(id);
          if (todo) listedTodos.push(todo);
        }
      }
      return { ok: true, todos: listedTodos };
    },
    toggleTodo: (rawId, rawTenantId) => {
      const id = parseTodoId(rawId);
      const tenantId = parseTenantId(rawTenantId);
      if (id === undefined || tenantId === undefined) {
        return { ok: false, reason: "invalid_input" };
      }
      const existing = todos.get(id);
      if (existing?.tenantId !== tenantId) {
        return { ok: false, reason: "todo_not_found" };
      }
      const updated: Todo = { ...existing, done: !existing.done };
      todos.set(id, updated);
      return { ok: true, todo: updated };
    },
    deleteTodo: (rawId, rawTenantId) => {
      const id = parseTodoId(rawId);
      const tenantId = parseTenantId(rawTenantId);
      if (id === undefined || tenantId === undefined) {
        return { ok: false, reason: "invalid_input" };
      }
      const existing = todos.get(id);
      if (existing?.tenantId !== tenantId) {
        return { ok: false, reason: "todo_not_found" };
      }
      todos.delete(id);
      tenantTodos.get(tenantId)?.delete(id);
      return { ok: true };
    },
  };
}

function parseTenantId(value: unknown): TenantId | undefined {
  const result = TenantId(value);
  if (result instanceof type.errors) return undefined;
  return result;
}

function parseTodoId(value: unknown): TodoId | undefined {
  const result = TodoId(value);
  if (result instanceof type.errors) return undefined;
  return result;
}

function parseTrimmedString(value: unknown): string | undefined {
  const result = NonEmptyTrimmedString(value);
  if (result instanceof type.errors) return undefined;
  return result;
}

function newTenantId(): TenantId {
  return `tenant-${crypto.randomUUID()}` as TenantId;
}

function newTodoId(): TodoId {
  return `todo-${crypto.randomUUID()}` as TodoId;
}
