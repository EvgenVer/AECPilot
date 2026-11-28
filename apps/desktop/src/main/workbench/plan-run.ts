// Runs the planner in a worker thread (task T102, decision 0025). electron-vite builds
// `plan-worker.ts` as its own file from the `?nodeWorker` import; the worker lives for
// one plan and is gone after it.

import type { PlanInput, PlanResult } from './plan-pure'
import createPlanWorker from './plan-worker?nodeWorker'

/** A plan that takes longer than this is stopped: the input is wrong, not large. */
const PLAN_TIMEOUT_MS = 30_000

export function runPlan(input: PlanInput): Promise<PlanResult> {
  return new Promise((resolve, reject) => {
    const worker = createPlanWorker({ workerData: input })
    const timer = setTimeout(() => {
      void worker.terminate()
      reject(new Error('the plan took too long'))
    }, PLAN_TIMEOUT_MS)
    worker.once('message', (result: PlanResult) => {
      clearTimeout(timer)
      void worker.terminate()
      resolve(result)
    })
    worker.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    worker.once('exit', (code) => {
      clearTimeout(timer)
      if (code !== 0) reject(new Error(`the planner stopped with code ${code}`))
    })
  })
}
