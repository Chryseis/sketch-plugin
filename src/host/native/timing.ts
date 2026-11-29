import { setTimeout, clearTimeout } from '@skpm/timers'
import { Cancellation, CancelledError } from '../../core/upload/rules'
export function wait(ms: number, cancellation: Cancellation): Promise<void> {
  cancellation.check()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsubscribe()
      resolve()
    }, ms)
    const unsubscribe = cancellation.subscribe(() => {
      clearTimeout(timer)
      reject(new CancelledError())
    })
  })
}
