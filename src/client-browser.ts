import {
  createTodoClient,
  type ClientView,
  type TodoClient,
} from "./client.ts";

type BrowserElements = {
  readonly tenantSelect: HTMLSelectElement | null;
  readonly newTenantInput: HTMLInputElement | null;
  readonly addTenantButton: HTMLButtonElement | null;
  readonly newTodoInput: HTMLInputElement | null;
  readonly addTodoButton: HTMLButtonElement | null;
  readonly todosContainer: HTMLDivElement | null;
};

if (typeof document !== "undefined") {
  mountTodoBrowser();
}

function mountTodoBrowser(): void {
  const elements = queryElements();
  const view = createBrowserView(elements);
  const client = createTodoClient((input, init) => fetch(input, init), view);
  wireEvents(elements, client);
  void client.loadTenants();
}

function queryElements(): BrowserElements {
  return {
    tenantSelect: document.getElementById("tenant") as HTMLSelectElement | null,
    newTenantInput: document.getElementById(
      "new-tenant",
    ) as HTMLInputElement | null,
    addTenantButton: document.getElementById(
      "add-tenant",
    ) as HTMLButtonElement | null,
    newTodoInput: document.getElementById(
      "new-todo",
    ) as HTMLInputElement | null,
    addTodoButton: document.getElementById(
      "add-todo",
    ) as HTMLButtonElement | null,
    todosContainer: document.getElementById("todos") as HTMLDivElement | null,
  };
}

function createBrowserView(elements: BrowserElements): ClientView {
  return {
    setTenantOptionsHtml: (html) => {
      if (elements.tenantSelect !== null) {
        elements.tenantSelect.innerHTML = html;
      }
    },
    setSelectedTenant: (tenantId) => {
      if (elements.tenantSelect !== null) {
        elements.tenantSelect.value = tenantId;
      }
    },
    setTodosHtml: (html) => {
      if (elements.todosContainer !== null) {
        elements.todosContainer.innerHTML = html;
      }
    },
    clearNewTenantInput: () => {
      if (elements.newTenantInput !== null) {
        elements.newTenantInput.value = "";
      }
    },
    clearNewTodoInput: () => {
      if (elements.newTodoInput !== null) {
        elements.newTodoInput.value = "";
      }
    },
  };
}

function wireEvents(elements: BrowserElements, client: TodoClient): void {
  elements.tenantSelect?.addEventListener("change", () => {
    if (elements.tenantSelect !== null) {
      void client.selectTenant(elements.tenantSelect.value);
    }
  });
  elements.addTenantButton?.addEventListener("click", () => {
    void client.addTenant(elements.newTenantInput?.value ?? "");
  });
  elements.addTodoButton?.addEventListener("click", () => {
    void client.addTodo(elements.newTodoInput?.value ?? "");
  });
  elements.todosContainer?.addEventListener("change", (event) => {
    const target = event.target as HTMLInputElement | null;
    if (target?.dataset.id !== undefined) {
      void client.toggleTodo(target.dataset.id);
    }
  });
  elements.todosContainer?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    const id = target?.dataset.delete;
    if (id !== undefined) void client.deleteTodo(id);
  });
}
