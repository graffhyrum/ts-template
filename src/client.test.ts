import { expect, test } from "bun:test";
import { createTodoClient, type ClientView, type Transport } from "./client.ts";
import { createApiHandler } from "./routes.ts";
import { createStore } from "./store.ts";

type FakeView = ClientView & {
  tenantOptionsHtml: string;
  selectedTenant: string | undefined;
  todosHtml: string;
  clearedTenantInputs: number;
  clearedTodoInputs: number;
};

function createFakeView(): FakeView {
  const view: FakeView = {
    tenantOptionsHtml: "",
    selectedTenant: undefined,
    todosHtml: "",
    clearedTenantInputs: 0,
    clearedTodoInputs: 0,
    setTenantOptionsHtml: (html) => {
      view.tenantOptionsHtml = html;
    },
    setSelectedTenant: (tenantId) => {
      view.selectedTenant = tenantId;
    },
    setTodosHtml: (html) => {
      view.todosHtml = html;
    },
    clearNewTenantInput: () => {
      view.clearedTenantInputs += 1;
    },
    clearNewTodoInput: () => {
      view.clearedTodoInputs += 1;
    },
  };
  return view;
}

function createInProcessTransport(): {
  readonly transport: Transport;
  readonly store: ReturnType<typeof createStore>;
} {
  const store = createStore();
  const handler = createApiHandler(store);
  const transport: Transport = (input, init) =>
    handler(new Request(`http://localhost${input}`, init));
  return { transport, store };
}

test("loadTenants renders empty options when no tenants exist", async () => {
  const { transport } = createInProcessTransport();
  const view = createFakeView();
  const client = createTodoClient(transport, view);

  await client.loadTenants();

  expect(view.tenantOptionsHtml).toBe("");
  expect(view.selectedTenant).toBeUndefined();
  expect(view.todosHtml).toBe("");
});

test("loadTenants selects first tenant, escapes HTML, and loads its todos", async () => {
  const { transport, store } = createInProcessTransport();
  const created = store.createTenant('<b>Acme & "Co"</b>');
  expect(created.ok).toBe(true);
  if (!created.ok) return;
  store.createTodo(created.tenant.id, "Buy <milk>");

  const view = createFakeView();
  const client = createTodoClient(transport, view);

  await client.loadTenants();

  expect(view.tenantOptionsHtml).toContain(
    `<option value="${created.tenant.id}">&lt;b&gt;Acme &amp; &quot;Co&quot;&lt;/b&gt;</option>`,
  );
  expect(view.selectedTenant).toBe(created.tenant.id);
  expect(view.todosHtml).toContain("Buy &lt;milk&gt;");
});

test("addTenant creates tenant, clears input, selects it, and renders option", async () => {
  const { transport } = createInProcessTransport();
  const view = createFakeView();
  const client = createTodoClient(transport, view);

  await client.addTenant("Acme");

  expect(view.clearedTenantInputs).toBe(1);
  expect(view.selectedTenant).toBeDefined();
  expect(view.tenantOptionsHtml).toContain(">Acme</option>");
  expect(view.todosHtml).toBe("");
});

test("addTenant ignores invalid tenant name without clearing input", async () => {
  const { transport } = createInProcessTransport();
  const view = createFakeView();
  const client = createTodoClient(transport, view);

  await client.addTenant("   ");

  expect(view.clearedTenantInputs).toBe(0);
  expect(view.selectedTenant).toBeUndefined();
});

test("addTodo, toggleTodo, and deleteTodo update rendered todos for selected tenant", async () => {
  const { transport, store } = createInProcessTransport();
  const view = createFakeView();
  const client = createTodoClient(transport, view);

  await client.addTenant("Acme");
  const tenant = store.listTenants()[0];
  expect(tenant).toBeDefined();
  if (tenant === undefined) return;

  await client.addTodo("Buy milk");
  expect(view.clearedTodoInputs).toBe(1);
  const listed = store.listTodos(tenant.id);
  expect(listed.ok).toBe(true);
  if (!listed.ok) return;
  const todo = listed.todos[0];
  expect(todo).toBeDefined();
  if (todo === undefined) return;
  expect(view.todosHtml).toContain(`data-id="${todo.id}"`);
  expect(view.todosHtml).toContain("Buy milk");
  expect(view.todosHtml).not.toContain('class="done"');

  await client.toggleTodo(todo.id);
  expect(view.todosHtml).toContain("checked");
  expect(view.todosHtml).toContain('class="done"');

  await client.deleteTodo(todo.id);
  expect(view.todosHtml).toBe("");
});

test("selectTenant switches active tenant and renders only its todos", async () => {
  const { transport, store } = createInProcessTransport();
  const acme = store.createTenant("Acme");
  const beta = store.createTenant("Beta");
  expect(acme.ok).toBe(true);
  expect(beta.ok).toBe(true);
  if (!acme.ok || !beta.ok) return;
  store.createTodo(acme.tenant.id, "Acme task");
  store.createTodo(beta.tenant.id, "Beta task");

  const view = createFakeView();
  const client = createTodoClient(transport, view);

  await client.loadTenants();
  expect(view.todosHtml).toContain("Acme task");
  expect(view.todosHtml).not.toContain("Beta task");

  await client.selectTenant(beta.tenant.id);
  expect(view.todosHtml).toContain("Beta task");
  expect(view.todosHtml).not.toContain("Acme task");
});

test("todo mutations no-op when no tenant is selected", async () => {
  let requests = 0;
  const transport: Transport = async () => {
    requests += 1;
    return new Response("[]", { status: 200 });
  };
  const view = createFakeView();
  const client = createTodoClient(transport, view);

  await client.addTodo("Ignored");
  await client.toggleTodo("todo-1");
  await client.deleteTodo("todo-1");

  expect(requests).toBe(0);
});

test("todo mutations ignore non-ok responses without reloading todos", async () => {
  const { transport } = createInProcessTransport();
  const view = createFakeView();
  let calls = 0;
  const countingTransport: Transport = async (input, init) => {
    calls += 1;
    return transport(input, init);
  };
  const client = createTodoClient(countingTransport, view);

  await client.addTenant("Acme");
  const callsAfterSetup = calls;

  await client.addTodo("   ");
  await client.toggleTodo("missing-id");
  await client.deleteTodo("missing-id");

  expect(view.clearedTodoInputs).toBe(0);
  expect(calls).toBe(callsAfterSetup + 3);
});

test("handles failing and malformed JSON responses cleanly via ArkType", async () => {
  const responses: Response[] = [
    new Response("err", { status: 500 }),
    new Response("{not-json", { status: 200 }),
    new Response(JSON.stringify({ wrong: true }), { status: 200 }),
    new Response(JSON.stringify({ bad: "tenant" }), { status: 201 }),
    new Response(JSON.stringify([{ id: "t1", name: "Acme" }]), { status: 200 }),
    new Response("err", { status: 500 }),
    new Response(JSON.stringify([{ id: "t1", name: "Acme" }]), { status: 200 }),
    new Response(JSON.stringify([{ bad: "todo" }]), { status: 200 }),
  ];
  const transport: Transport = async () =>
    responses.shift() ?? new Response("[]", { status: 200 });
  const view = createFakeView();
  const client = createTodoClient(transport, view);

  await client.loadTenants();
  await client.loadTenants();
  await client.loadTenants();
  await client.addTenant("Acme");
  await client.loadTenants();
  await client.loadTenants();

  expect(view.clearedTenantInputs).toBe(0);
  expect(view.selectedTenant).toBe("t1");
  expect(view.todosHtml).toBe("");
});
