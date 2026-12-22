"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PluginHost = void 0;
/**
 * The plugin side of a Framework: which plugins are registered, their
 * lifecycle status, their listeners and scoped resources, and the operations
 * that change them (load, ready, unload, enable, disable, and the hot ones:
 * loadPlugin, unloadPlugin, reloadPlugin). Lifecycle operations run one at a
 * time, so two of them can never interleave; a hook that calls another
 * operation (onLoad turning a plugin off, say) runs it straight away.
 */
const node_async_hooks_1 = require("node:async_hooks");
const errors_1 = require("../errors");
const diagnostics_1 = require("../diagnostics");
const dependencies_1 = require("../dependencies");
const events_1 = require("../events");
const registry_1 = require("../registry");
const registration_1 = require("../registration");
const types_1 = require("../types");
const contexts_1 = require("./contexts");
const lifecycle_1 = require("./lifecycle");
const scope_1 = require("./scope");
class PluginHost {
    rt;
    registry;
    disabled;
    scopes;
    eventBus = new events_1.PluginEventBus();
    lifecycleFailures = [];
    client = null;
    attached = false;
    readyClient = null;
    loadCalled = false;
    status = new Map();
    services = new Map();
    queue = Promise.resolve();
    inside = new node_async_hooks_1.AsyncLocalStorage();
    constructor(rt, plugins, disabled, report) {
        this.rt = rt;
        this.registry = new registry_1.PluginRegistry(plugins, { reservedCommands: rt.options.reservedCommands });
        this.disabled = new Set(disabled);
        this.scopes = new scope_1.Scopes({ report });
        for (const p of this.registry.plugins)
            this.status.set(p.name, "registered");
    }
    statusOf(name) {
        return this.status.get(name) ?? "registered";
    }
    /** Service exposed by `name` via provides(), or undefined when not loaded, disabled or unset. */
    serviceOf(name) {
        if (this.disabled.has(name) || this.statusOf(name) !== "loaded")
            return undefined;
        return this.services.get(name);
    }
    /** Whether a plugin's listeners belong on the client now. */
    isActive(name) {
        return this.attached && !this.disabled.has(name) && this.statusOf(name) !== "failed";
    }
    /** Whether a plugin's inter-plugin event subscriptions should receive events. */
    canReceiveEvents(name) {
        return !this.disabled.has(name) && this.statusOf(name) !== "failed" && this.statusOf(name) !== "unloaded";
    }
    /** Runs lifecycle operations one at a time; an operation started from inside one runs at once. */
    exclusive(fn) {
        if (this.inside.getStore())
            return fn();
        const run = this.queue.catch(() => undefined).then(() => this.inside.run(true, fn));
        this.queue = run.catch(() => undefined);
        return run;
    }
    attachAll(client) {
        this.attached = true;
        this.client = client;
        for (const p of this.registry.plugins)
            this.attachOne(p);
    }
    attachOne(plugin) {
        const client = this.client;
        if (!client || !this.isActive(plugin.name))
            return;
        this.scopes.attach(plugin, client, () => (0, contexts_1.eventContext)(this.rt, plugin, client));
    }
    detachOne(name) {
        this.scopes.detach((p) => p === name);
    }
    async load() {
        this.loadCalled = true;
        await this.exclusive(() => this.tracked("onLoad", () => this.loadStage(this.registry.plugins.filter((p) => this.statusOf(p.name) !== "loaded"))));
    }
    async ready(client) {
        await this.exclusive(async () => {
            this.readyClient = client;
            if (!this.attached)
                this.client = client;
            await this.tracked("onReady", () => this.readyStage(this.registry.plugins));
        });
    }
    async unload() {
        await this.exclusive(async () => {
            this.scopes.detach(() => true);
            this.attached = false;
            this.readyClient = null;
            await this.drain();
            await this.tracked("onUnload", () => this.unloadStage([...this.registry.plugins]));
        });
    }
    async disable(plugin) {
        return this.exclusive(async () => {
            if (this.disabled.has(plugin.name))
                return false;
            const users = this.registry.dependents(plugin.name).filter((d) => !this.disabled.has(d));
            if (users.length)
                throw new errors_1.FrameworkError("plugin_in_use", `Plugin ${plugin.name} can't be turned off while ${users.join(", ")} depend${users.length === 1 ? "s" : ""} on it`);
            this.disabled.add(plugin.name);
            this.detachOne(plugin.name);
            await (0, lifecycle_1.runStage)([plugin], "onDisable", (p) => p.definition.onDisable?.((0, contexts_1.lifecycleContext)(this.rt, p)), { skipDependents: false });
            return true;
        });
    }
    async enable(plugin) {
        return this.exclusive(async () => {
            if (!this.disabled.has(plugin.name))
                return false;
            const off = this.registry.dependencies(plugin.name).filter((d) => this.disabled.has(d));
            if (off.length)
                throw new errors_1.FrameworkError("dependency_disabled", `Plugin ${plugin.name} needs ${off.join(", ")}, which ${off.length === 1 ? "is" : "are"} turned off`);
            this.disabled.delete(plugin.name);
            this.attachOne(plugin);
            await (0, lifecycle_1.runStage)([plugin], "onEnable", (p) => p.definition.onEnable?.((0, contexts_1.lifecycleContext)(this.rt, p)), { skipDependents: false });
            return true;
        });
    }
    /** Adds a plugin while the bot runs: it loads (and gets ready) if the framework already did, and its listeners go on. */
    async add(plugin) {
        return this.exclusive(async () => {
            const name = (0, types_1.isPlugin)(plugin) ? plugin.name : "";
            if (name && this.registry.get(name))
                throw new errors_1.FrameworkError("plugin_exists", `A plugin named ${name} is already loaded; use reloadPlugin() to replace it`);
            const before = this.payloadHash();
            const next = new registry_1.PluginRegistry([...this.registry.plugins, plugin], { reservedCommands: this.rt.options.reservedCommands });
            const added = next.get(name);
            const off = next.dependencies(name).filter((d) => this.disabled.has(d));
            if (off.length)
                throw new errors_1.FrameworkError("dependency_disabled", `Plugin ${name} needs ${off.join(", ")}, which ${off.length === 1 ? "is" : "are"} turned off`);
            this.registry = next;
            this.status.set(name, "registered");
            await this.tracked("loadPlugin", () => this.bringUp([added]));
            return { plugins: [name], commandsChanged: before !== this.payloadHash() };
        });
    }
    /** Removes a plugin while the bot runs: listeners off, handlers drained, onUnload, scoped resources released. */
    async remove(plugin) {
        return this.exclusive(async () => {
            const users = this.registry.dependents(plugin.name);
            if (users.length)
                throw new errors_1.FrameworkError("plugin_in_use", `Plugin ${plugin.name} can't be unloaded while ${users.join(", ")} depend${users.length === 1 ? "s" : ""} on it`);
            const before = this.payloadHash();
            const failures = await this.takeDown([plugin]);
            this.registry = new registry_1.PluginRegistry(this.registry.plugins.filter((p) => p !== plugin), { reservedCommands: this.rt.options.reservedCommands });
            this.disabled.delete(plugin.name);
            this.status.delete(plugin.name);
            this.services.delete(plugin.name);
            this.eventBus.removePlugin(plugin.name);
            this.scopes.forget(plugin.name);
            this.rt.removePluginMetrics?.(plugin.name);
            await this.rt.cooldowns.clear?.(`${plugin.name}#`);
            if (failures.length)
                this.fail("unloadPlugin", failures);
            return { plugins: [plugin.name], commandsChanged: before !== this.payloadHash() };
        });
    }
    /**
     * Replaces a plugin (or restarts it, without a replacement) while the bot
     * runs. Plugins that depend on it are taken down first and brought back up
     * after it, so they never see it half-loaded. The new definition is checked
     * before anything is torn down: a DefinitionError leaves everything running.
     */
    async reload(current, replacement) {
        return this.exclusive(async () => {
            const next = replacement ?? current;
            if ((0, types_1.isPlugin)(next) && next.name !== current.name)
                throw new errors_1.FrameworkError("invalid_definition", `reloadPlugin(${current.name}) was given plugin ${next.name}; use unloadPlugin() and loadPlugin() to rename`);
            const list = this.registry.plugins.map((p) => (p === current ? next : p));
            const registry = new registry_1.PluginRegistry(list, { reservedCommands: this.rt.options.reservedCommands });
            if (!this.disabled.has(current.name)) {
                const off = registry.dependencies(current.name).filter((d) => this.disabled.has(d));
                if (off.length)
                    throw new errors_1.FrameworkError("dependency_disabled", `Plugin ${current.name} would need ${off.join(", ")}, which ${off.length === 1 ? "is" : "are"} turned off`);
            }
            const before = this.payloadHash();
            const affected = (0, dependencies_1.withDependents)(this.registry.plugins, current.name);
            const failures = await this.takeDown(affected);
            this.registry = registry;
            const names = new Set(affected.map((p) => p.name));
            const fresh = registry.plugins.filter((p) => names.has(p.name));
            try {
                await this.bringUp(fresh);
            }
            catch (error) {
                failures.push(...(error instanceof errors_1.LifecycleError ? error.failures : [{ plugin: current.name, error }]));
            }
            if (failures.length)
                this.fail("reloadPlugin", failures);
            return { plugins: fresh.map((p) => p.name), commandsChanged: before !== this.payloadHash() };
        });
    }
    /** Waits for running handlers of the plugins (all when omitted), up to drainTimeoutMs. */
    async drain(names) {
        const idle = await this.scopes.idle(names, this.rt.options.drainTimeoutMs);
        if (!idle)
            this.rt.options.logger.warn(`Gave up waiting for running handlers after ${this.rt.options.drainTimeoutMs}ms; unloading anyway.`);
    }
    payloadHash() {
        return (0, registration_1.commandPayloadHash)([
            ...this.registry.allCommands().map((e) => (0, registration_1.buildCommand)(e.command).toJSON()),
            ...this.registry.allContextMenus().map((e) => (0, registration_1.buildContextMenu)(e.contextMenu).toJSON()),
        ]);
    }
    /** onLoad for the given plugins, dependencies first; records each one's status. */
    async loadStage(plugins) {
        for (const p of plugins)
            this.status.set(p.name, "registered");
        try {
            await (0, lifecycle_1.runStage)(plugins, "onLoad", async (p) => {
                const ctx = (0, contexts_1.lifecycleContext)(this.rt, p);
                await p.definition.onLoad?.(ctx);
                if (p.definition.provides) {
                    const provided = await p.definition.provides(ctx);
                    if (provided !== undefined)
                        this.services.set(p.name, provided);
                    else
                        this.services.delete(p.name);
                }
                this.status.set(p.name, "loaded");
            }, { skipDependents: true, alreadyFailed: this.failedNames() });
        }
        finally {
            for (const p of plugins) {
                if (this.statusOf(p.name) === "loaded")
                    this.attachOne(p);
                else {
                    this.status.set(p.name, "failed");
                    this.services.delete(p.name);
                    this.eventBus.removePlugin(p.name);
                    this.detachOne(p.name);
                    await this.scopes.dispose(p);
                }
            }
        }
    }
    async readyStage(plugins) {
        const client = this.readyClient;
        if (!client)
            return;
        const live = plugins.filter((p) => this.statusOf(p.name) === "loaded" || this.statusOf(p.name) === "registered");
        await (0, lifecycle_1.runStage)(live, "onReady", (p) => p.definition.onReady?.((0, contexts_1.eventContext)(this.rt, p, client)), { skipDependents: true, alreadyFailed: this.failedNames() });
    }
    /** onUnload for plugins that are up, dependents first; scoped resources are released even when onUnload throws. */
    async unloadStage(plugins) {
        const live = plugins.filter((p) => this.statusOf(p.name) === "loaded" || this.statusOf(p.name) === "registered").reverse();
        const rest = plugins.filter((p) => !live.includes(p));
        for (const p of rest)
            await this.scopes.dispose(p);
        await (0, lifecycle_1.runStage)(live, "onUnload", async (p) => {
            try {
                await p.definition.onUnload?.((0, contexts_1.lifecycleContext)(this.rt, p));
            }
            finally {
                this.status.set(p.name, "unloaded");
                this.services.delete(p.name);
                this.eventBus.removePlugin(p.name);
                await this.scopes.dispose(p);
            }
        }, { skipDependents: false });
    }
    /** Listeners off, running handlers drained, then onUnload. Returns the failures instead of throwing. */
    async takeDown(plugins) {
        for (const p of plugins)
            this.detachOne(p.name);
        await this.drain(plugins.map((p) => p.name));
        try {
            await this.unloadStage(plugins);
            return [];
        }
        catch (error) {
            return error instanceof errors_1.LifecycleError ? [...error.failures] : [{ plugin: plugins[0]?.name ?? "?", error }];
        }
    }
    /** onLoad (when the framework loaded already), onReady (when it is ready), listeners on. */
    async bringUp(plugins) {
        for (const p of plugins)
            this.status.set(p.name, "registered");
        if (!this.loadCalled) {
            for (const p of plugins)
                this.attachOne(p);
            return;
        }
        await this.loadStage(plugins);
        await this.readyStage(plugins.filter((p) => this.statusOf(p.name) === "loaded"));
    }
    failedNames() {
        return new Set([...this.status].filter(([, s]) => s === "failed").map(([n]) => n));
    }
    fail(stage, failures) {
        const error = new errors_1.LifecycleError(stage, failures);
        (0, diagnostics_1.recordLifecycleFailure)(this.lifecycleFailures, stage, error);
        throw error;
    }
    async tracked(stage, fn) {
        try {
            await fn();
        }
        catch (error) {
            (0, diagnostics_1.recordLifecycleFailure)(this.lifecycleFailures, stage, error);
            throw error;
        }
    }
}
exports.PluginHost = PluginHost;
