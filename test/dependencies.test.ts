import { test } from "node:test";
import assert from "node:assert/strict";
import { DefinitionError, LifecycleError, MemoryConfigStore, PluginRegistry, createFramework, definePlugin, orderPlugins, validatePlugin, type Plugin } from "../src";

function named(name: string, dependsOn?: string[]): Plugin {
  return definePlugin({ name, dependsOn });
}

const names = (plugins: readonly Plugin[]) => plugins.map((p) => p.name);

test("plugins are ordered after their dependencies, and listed order is kept otherwise", () => {
  const plain = [named("a"), named("b"), named("c")];
  assert.deepEqual(names(orderPlugins(plain).ordered), ["a", "b", "c"]);

  const db = named("db");
  const economy = named("economy", ["db"]);
  const shop = named("shop", ["economy", "db"]);
  const logs = named("logs");
  const r = new PluginRegistry([shop, logs, economy, db]);
  assert.deepEqual(names(r.plugins), ["db", "economy", "shop", "logs"]);
  assert.deepEqual(r.dependencies("shop"), ["economy", "db"]);
  assert.deepEqual(r.dependents("db").sort(), ["economy", "shop"]);
  assert.deepEqual(r.dependents("logs"), []);
});

test("missing dependencies, self-dependencies and cycles are definition errors", () => {
  assert.throws(() => new PluginRegistry([named("shop", ["economy"])]), /plugin shop > dependsOn: needs plugin "economy", which is not in the plugin list/);
  assert.match(
    validatePlugin(named("loop", ["loop"])).map((i) => i.message).join("\n"),
    /can't depend on itself/,
  );
  assert.match(validatePlugin(definePlugin({ name: "bad", dependsOn: ["Not A Name"] })).map((i) => i.message).join("\n"), /list of plugin names/);

  assert.throws(
    () => new PluginRegistry([named("a", ["b"]), named("b", ["c"]), named("c", ["a"])]),
    (err: unknown) => {
      assert.ok(err instanceof DefinitionError);
      assert.equal(err.issues.length, 1, "a cycle is reported once");
      assert.match(err.message, /dependency cycle: a -> b -> c -> a/);
      return true;
    },
  );
});

test("onLoad runs dependencies first and skips plugins whose dependency failed", async () => {
  const order: string[] = [];
  const db = definePlugin({ name: "db", onLoad: () => Promise.reject(new Error("no connection")) });
  const economy = definePlugin({ name: "economy", dependsOn: ["db"], onLoad: () => void order.push("economy") });
  const shop = definePlugin({ name: "shop", dependsOn: ["economy"], onLoad: () => void order.push("shop") });
  const logs = definePlugin({ name: "logs", onLoad: () => void order.push("logs") });
  const fw = createFramework({ branding: { name: "T" }, store: new MemoryConfigStore(), plugins: [shop, logs, economy, db] });
  await assert.rejects(fw.load(), (err: unknown) => {
    assert.ok(err instanceof LifecycleError);
    assert.deepEqual(err.failures.map((f) => f.plugin), ["db", "economy", "shop"]);
    assert.match(err.message, /economy: .*skipped because plugin db failed onLoad/);
    assert.match(err.message, /shop: .*skipped because plugin economy failed onLoad/);
    return true;
  });
  assert.deepEqual(order, ["logs"], "plugins that don't need db still load");
});

test("onUnload runs dependents before the plugins they need, and every hook runs", async () => {
  const order: string[] = [];
  const db = definePlugin({ name: "db", onUnload: () => void order.push("db") });
  const economy = definePlugin({
    name: "economy",
    dependsOn: ["db"],
    onUnload: () => {
      order.push("economy");
      throw new Error("flush failed");
    },
  });
  const fw = createFramework({ branding: { name: "T" }, store: new MemoryConfigStore(), plugins: [economy, db] });
  await assert.rejects(fw.unload(), /economy: flush failed/);
  assert.deepEqual(order, ["economy", "db"]);
});
