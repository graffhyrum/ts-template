import { expect, test } from "bun:test";
import { startServer } from "./index.ts";
import { createStore } from "./domain/store.ts";

test("startServer responds on /api/tenants", async () => {
  const server = startServer(0);
  try {
    const res = await fetch(`http://localhost:${server.port}/api/tenants`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  } finally {
    void server.stop(true);
  }
});

test("separate startServer instances have isolated stores", async () => {
  const serverA = startServer(0);
  const serverB = startServer(0);
  try {
    const createRes = await fetch(
      `http://localhost:${serverA.port}/api/tenants`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Tenant A" }),
      },
    );
    expect(createRes.status).toBe(201);

    const listA = await fetch(`http://localhost:${serverA.port}/api/tenants`);
    const listB = await fetch(`http://localhost:${serverB.port}/api/tenants`);
    expect(await listA.json()).toHaveLength(1);
    expect(await listB.json()).toEqual([]);
  } finally {
    void serverA.stop(true);
    void serverB.stop(true);
  }
});

test("startServer accepts an injected store", async () => {
  const sharedStore = createStore();
  const serverA = startServer(0, sharedStore);
  const serverB = startServer(0, sharedStore);
  try {
    const createRes = await fetch(
      `http://localhost:${serverA.port}/api/tenants`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Shared Tenant" }),
      },
    );
    expect(createRes.status).toBe(201);

    const listB = await fetch(`http://localhost:${serverB.port}/api/tenants`);
    expect(await listB.json()).toHaveLength(1);
  } finally {
    void serverA.stop(true);
    void serverB.stop(true);
  }
});

test("startServer serves the Multi-tenant Todo page at /", async () => {
  const server = startServer(0);
  try {
    const res = await fetch(`http://localhost:${server.port}/`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<title>Multi-tenant Todo</title>");
    expect(html).toContain("<h1>Multi-tenant Todo</h1>");
    expect(html).toContain('id="tenant"');
    expect(html).toContain('id="todos"');
    expect(html).toContain('type="module"');
  } finally {
    void server.stop(true);
  }
});

test("package.json keeps documented app entrypoints on src/index.ts", async () => {
  const pkg = await Bun.file("package.json").json();
  expect(pkg.module).toBe("src/index.ts");
  expect(pkg.scripts.start).toBe("bun src/index.ts");
  expect(pkg.scripts.dev).toBe("bun --watch src/index.ts");
  expect(pkg.scripts.build).toBe(
    "bun build src/index.ts --target bun --outdir ./dist",
  );
});

test("the entry point starts the server", async () => {
  const proc = Bun.spawn([process.execPath, "src/index.ts"], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, PORT: "0" },
  });
  const reader = proc.stdout.getReader();
  const { value } = await reader.read();
  const text = new TextDecoder().decode(value);
  expect(text).toContain("listening");
  proc.kill();
  await proc.exited;
});
