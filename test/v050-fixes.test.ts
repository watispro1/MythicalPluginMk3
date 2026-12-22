/** 0.5.0 regression tests for fixes outside the plugin lifecycle. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Scheduler, type ScheduledJobRecord, type SchedulerStore } from "../src/scheduler";

test("cancel() wins over a schedule whose store save was still in flight", async () => {
  const saved = new Map<string, ScheduledJobRecord>();
  let releaseSave: () => void = () => undefined;
  const store: SchedulerStore = {
    list: async () => [...saved.values()],
    save: async (r) => { await new Promise<void>((res) => (releaseSave = res)); saved.set(r.id, r); },
    remove: async (id) => void saved.delete(id),
  };
  const scheduler = new Scheduler({ store });
  let ran = false;
  const scheduling = scheduler.scheduleOnce("reminder", 0, () => void (ran = true));
  await scheduler.cancel("reminder");
  releaseSave();
  await scheduling;
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ran, false, "the cancelled job never runs");
  assert.equal(scheduler.has("reminder"), false);
  assert.equal(saved.has("reminder"), false, "and its record is gone from the store");
});

test("of two schedules of one id racing their saves, the later one wins", async () => {
  const releases: Array<() => void> = [];
  const store: SchedulerStore = { list: async () => [], save: () => new Promise<void>((res) => releases.push(res)), remove: async () => undefined };
  const scheduler = new Scheduler({ store });
  const ran: string[] = [];
  const first = scheduler.scheduleOnce("job", 0, () => void ran.push("first"));
  const second = scheduler.scheduleOnce("job", 0, () => void ran.push("second"));
  releases[1]!();
  await second;
  releases[0]!();
  await first;
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(ran, ["second"]);
});
