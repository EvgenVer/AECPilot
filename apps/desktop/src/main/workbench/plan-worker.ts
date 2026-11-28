// The planner's worker thread (task T102, decision 0025): the plan is counted off the
// main process's thread, so the windows never freeze on a large project.

import { parentPort, workerData } from 'node:worker_threads'

import { planSchedule, type PlanInput } from './plan-pure'

parentPort?.postMessage(planSchedule(workerData as PlanInput))
