// Stand-in for next/server's after(): run the task now and let the test await it.
const pending: Promise<unknown>[] = ((globalThis as { __afterTasks?: Promise<unknown>[] }).__afterTasks ??= []);
export function after(task: () => Promise<unknown>) {
  pending.push(Promise.resolve().then(task));
}
export async function flushAfter() {
  while (pending.length) await Promise.all(pending.splice(0));
}
