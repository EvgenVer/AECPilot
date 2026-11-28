// electron-vite's `?nodeWorker` import (its `node.d.ts`), for the planner's worker (T102).
declare module '*?nodeWorker' {
  import type { Worker, WorkerOptions } from 'node:worker_threads'
  export default function (options: WorkerOptions): Worker
}
