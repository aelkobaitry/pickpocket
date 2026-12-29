import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
  TestStep,
} from '@playwright/test/reporter'
export default class Steps implements Reporter {
  sums = new Map<string, Map<string, [number, number]>>()
  onStepEnd(test: TestCase, _r: TestResult, step: TestStep) {
    if (step.category === 'hook' || (step.steps.length > 0 && step.category !== 'expect')) return
    const key = `${test.parent.project()!.name} ${test.location.file.split('/').pop()}:${test.location.line} ${test.title.slice(0, 40)}`
    const at = `${step.location?.file.split('/').pop()}:${step.location?.line} ${step.title.slice(0, 70)}`
    const all = this.sums.get(key) ?? new Map()
    this.sums.set(key, all)
    const [ms, n] = all.get(at) ?? [0, 0]
    all.set(at, [ms + step.duration, n + 1])
  }
  onEnd(_: FullResult) {
    for (const [key, all] of this.sums) {
      const total = [...all.values()].reduce((s, [ms]) => s + ms, 0)
      if (total < 3000) continue
      console.log(`STEPS ${Math.round(total)} ${key}`)
      for (const [at, [ms, n]] of [...all].sort((a, b) => b[1][0] - a[1][0]).slice(0, 9))
        console.log(`   ${Math.round(ms)}ms x${n} ${at}`)
    }
  }
}
