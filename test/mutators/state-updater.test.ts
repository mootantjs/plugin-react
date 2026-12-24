import { listMutants } from 'mootant/testing'
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'
import { react } from '../../index'

const MUTATORS = { 'react/state-updater': 'on' } as const

const COUNT = 'const [count, setCount] = useState(0); '

const STOPWATCH = `function Stopwatch() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setSeconds(s => s + 1), 1000)
    return () => clearInterval(id)
  }, [])
  return <p>{seconds} s</p>
}`

const COUNTDOWN = `function Countdown() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const id = setTimeout(() => setCount(c => c + 1), 1000)
    return () => clearTimeout(id)
  }, [count])
  return count
}`

const RENEWED_REASON =
  'the effect starts the timer again whenever count changes and its cleanup cancels the old one, so count holds the latest state when it fires'

describe.concurrent('stateUpdater', () => {
  it.each([
    'useEffect(() => { setInterval(() => update(), 1000) }, [])',
    'function Clock() { const [count, setCount] = useState(0); useInterval(() => update(), 1000) }',
    'function handleClick() { setTimeout(() => update(), 500) }',
    'window.requestAnimationFrame(() => update())',
    'queueMicrotask(() => update())',
    'fetch(url).then(() => update())',
    'save().catch(() => update())',
    'promise.finally(() => update())',
    "window.addEventListener('load', function () { update() })",
    'stream.subscribe(() => update())',
    "socket.on('data', () => update())",
    'changes.observe(() => update())',
    'new Promise(resolve => { reader.onload = () => { update(); resolve() } })',
    'new Promise(async resolve => { await save(); update(); resolve() })',
    'async function like() { await save(); update() }',
    'async function like() { await save(); await notify(); update() }',
    'async function like() { await save(); await update() }',
    'async function like() { await save(); return { undo: () => update() } }',
    'async function like() { for await (let chunk of stream) { log(chunk) } update() }',
    'async function load() { await save(); return new Promise(() => update()) }',
    'function useCount() { const [count, setCount] = useState(0); const add = () => update(); return { count, add } }',
    'export default function useCount() { const [count, setCount] = useState(0); return [count, () => update()] }',
    'const useCount = () => { const [count, setCount] = useState(0); const add = useCallback(() => update(), [count]); return add }',
    'const useCount = function () { const [count, setCount] = useState(0); return useMemo(() => ({ count, add: () => update() }), [count]) }',
    'function Counter() { const [count, setCount] = useState(0); const add = () => update(); return <Count.Provider value={{ count, add }} /> }',
    'function Counter() { const [count, setCount] = useState(0); return <Count value={() => update()} /> }',
    'useImperativeHandle(ref, () => ({ add: () => update() }), [count])',
    'useImperativeHandle(ref, () => ({ add: () => update() }))',
    'const add = () => update(); useImperativeHandle(ref, () => ({ add }))',
    'function add() { for (let i = 0; i < 3; i++) update() }',
    'function add() { for (let file of files) { update() } }',
    'function add() { for (let key in files) { update() } }',
    'function add() { while (more()) update() }',
    'function add() { do { update() } while (more()) }',
    'async function add() { for (let file of files) await new Promise(() => update()) }',
    'function add() { files.forEach(file => update()) }',
    'function add() { files.forEach(file => { if (file.ok) update() }) }',
    'function add() { files?.map(function () { return update() }) }',
    'function add() { files.filter(file => update()) }',
    'function add() { files.reduce((total, file) => update(), 0) }',
    'function add() { Array.from(files, () => update()) }',
    'async function add() { await save(); files.forEach(file => update()) }',
    'function reset() { setCount(0); update() }',
    'function reset() { setCount(0); new Promise(() => update()) }',
    'function reset() { setCount(c => c - 1); setCount(0); update() }',
    'function reset() { (setCount as Setter)(initial); update() }',
    'function reset() { setCount(); update() }',
    'function reset() { Array.from(files, setCount); update() }',
    'function reset() { setCount(_ => 0); update() }',
    'function reset() { setCount(0); if (more) update() }',
    'function reset() { setCount(0); if (done) return; update() }',
    'function pick(key) { setCount(0); switch (key) { case 1: update() } }',
    'function pick(key) { switch (key) { case 1: setCount(0); update() } }',
    'function reset() { files.forEach(() => setCount(0)); update() }',
    'function reset() { (() => { setCount(0) })(); update() }',
    'function reset() { startTransition(() => setCount(0)); update() }',
    'function reset() { flushSync(() => setCount(0)); update() }',
    'function reset() { new Promise(resolve => { setCount(0); resolve() }); update() }',
    'function reset() { startTransition(async () => { setCount(0); await save() }); update() }',
    'useCallback(() => update(), [])',
    'React.useMemo(() => () => update(), [setCount])',
    'useCallback(() => update(), deps)',
    'useImperativeHandle(ref, () => ({ add: () => update() }), [])',
    'useCallback(debounce(() => update()), [])',
    'React.useCallback(debounce((() => update()) as Handler) as Handler, [other])',
    'const [timer] = useState({ run: () => update() })',
    'const [timer] = React.useState(() => new Timer(() => update()))',
    'const [timer] = useState(() => ({ run: () => update() }))',
    'const [timer] = useReducer(reduce, { run: () => update() })',
    'const [timer] = useReducer(reduce, 1000, () => ({ run: () => update() }))',
    'const ref = useRef(() => update())',
    'const add = useRef(debounce(() => update())).current',
    'const ref = useRef(() => update()); useEffect(() => { ref.current && ref.current() })',
    'const ref = useRef({ add: () => update() }); const add = () => { last = ref.current }',
    'const ref = useRef({ add: () => update() }); export { ref }',
    'useCallback(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])',
    'useEffect(() => { function tick() { update() } return tick }, [])',
    'React.useLayoutEffect(() => () => update(), [])',
    'useInsertionEffect(() => { let tick = () => update() }, [])',
    'useEffect(() => { startTransition(() => { ref.current = () => update() }) }, [])',
    'useEffect(() => { setCount(c => c * 2); socket.onmessage = () => update() }, [])',
    'const tick = useEffectEvent(async () => { await save(); update() }); useEffect(() => { tick() }, [])',
    '<button onClick={() => setTimeout(() => update())} />',
    '<button onClick={() => measure(() => update())} />',
    'function read(file) { let reader = new FileReader(); reader.onload = () => update() }',
    'function remove(id) { mutate(id, { onSuccess: () => update() }) }',
    'function start() { save = debounce(() => update()) }',
    'function add() { new Reader(() => update()) }',
    'function add() { files.forEach(file => upload(file, () => update())) }',
    'function add() { startTransition(() => { save(() => update()) }) }',
    'async function open() { await load(); show(<button onClick={() => update()} />) }',
    'function open() { show(cloneElement(dialog, { onClose: () => update() })) }',
    'const [action, setAction] = useState(null); function open() { setAction(() => () => update()) }',
    'const save = useCallback(() => send(() => update()), [count]); <button onClick={save} />',
    'let [, start] = useTransition(); start = run; function add() { start(() => update()) }',
    'var [, start] = useTransition(); function add() { start(() => update()) }',
    'const [start] = useTransition(); function add() { start(() => update()) }',
    'const [, start] = useOther(); function add() { start(() => update()) }',
    'function add() { for (const [, start] of pairs) start(() => update()) }',
    'useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [])',
    'useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, deps)',
    'useEffect(() => { const id = setInterval(() => update(), 1000); return () => clearInterval(id) }, [count])',
    "useEffect(() => { const resize = () => update(); addEventListener('resize', resize); return () => removeEventListener('resize', resize) }, [count])",
    'useEffect(() => store.subscribe(() => update()), [count])',
    'useEffect(() => { setTimeout(() => update()) }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()) }, [count])',
    'useEffect(() => { let id = setTimeout(() => update()); id = 0; return () => clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); if (paused) return; return () => clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(other) }, [count])',
    'useEffect(() => { const id = requestAnimationFrame(() => update()); return () => clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return cleanup }, [count])',
    'useEffect(() => { const id = setTimeout(() => { button.onclick = () => update() }); return () => clearTimeout(id) }, [count])',
    'function add() { for (let file of files) startTransition(() => update()) }',
    'function add() { files.forEach(file => startTransition(() => update())) }',
    'async function add() { await save(); startTransition(() => update()) }',
    'function reset() { setCount(0); startTransition(() => update()) }',
    'function add() { for (let file of files) startTransition(async () => update()) }',
    'function add() { startTransition(async () => { await save(); update() }) }',
    'function add() { startTransition(async () => { update(); await save() }) }',
    'function add() { startTransition(async () => { startTransition(() => update()); await save() }) }',
    'useEffect(() => { const id = setTimeout(() => { for (let x of xs) startTransition(() => update()) }); return () => clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(async () => { await save(); startTransition(() => update()) }); return () => clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(() => startTransition(async () => { await save(); update() })); return () => clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(() => startTransition(async () => { update(); await save() })); return () => clearTimeout(id) }, [count])',
    'const [, start] = useTransition(); function add() { for (let file of files) start(() => update()) }',
    'const [pending, start] = React.useTransition(); async function add() { await save(); start(() => update()) }',
    'const [, start] = useTransition(); function reset() { setCount(0); start(() => update()) }',
    'useEffect(() => { const id = requestAnimationFrame(function step() { update(); requestAnimationFrame(step) }); return () => cancelAnimationFrame(id) }, [count])',
    "useEffect(() => { const id = setTimeout(function tick() { update(); window.addEventListener('focus', tick) }); return () => clearTimeout(id) }, [count])",
    'useEffect(() => { const id = setTimeout(() => { setTimeout(focus); update() }); return () => clearTimeout(id) }, [count])',
    'useEffect(function run() { const id = setTimeout(() => { update(); run() }); return () => clearTimeout(id) }, [count])',
    'useEffect(() => { outer: { const id = setTimeout(() => update()); if (count > 3) break outer; return () => clearTimeout(id) } }, [count])',
    'useEffect(() => { for (let x of xs) { const id = setTimeout(() => update()); if (x) break; return () => clearTimeout(id) } }, [count])',
    'useEffect(() => { for (const id = setTimeout(() => update()); ; ) { return () => clearTimeout(id) } }, [count])',
    'useEffect(() => { try { const id = setTimeout(() => update()); return () => clearTimeout(id) } finally { log() } }, [count])',
    'useEffect(() => { if (paused) { return } else if (slow) { const id = setTimeout(() => update()); return () => clearTimeout(id) } }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return () => { if (xs.length) clearTimeout(id) } }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return () => { const later = () => clearTimeout(id) } }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return () => { if (done) return; clearTimeout(id) } }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return () => { if (failed) throw error; clearTimeout(id) } }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return function* () { clearTimeout(id) } }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return async () => clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout() }, [count])',
    'useEffect(() => { const id = setTimeout(() => update(), 1000); const iv = setInterval(() => setCount(0), 100); return () => { clearTimeout(id); clearInterval(iv) } }, [count])',
    'useEffect(() => { const a = setTimeout(() => update(), 100); const b = setTimeout(() => setCount(0), 200); return () => { clearTimeout(a); clearTimeout(b) } }, [count])',
    'useEffect(() => { setCount(0); const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])',
    'useEffect(() => { const iv = setInterval(() => setCount(0), 100); return () => clearInterval(iv) }, []); useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(run, 0, () => update()); return () => clearTimeout(id) }, [count])',
    'const reset = useCallback(() => setCount(0), []); useEffect(() => { const iv = setInterval(reset, 100); return () => clearInterval(iv) }, [reset]); useEffect(() => { const id = setTimeout(() => update(), 1000); return () => clearTimeout(id) }, [count])',
    'const actions = useMemo(() => ({ reset: () => setCount(0) }), []); useEffect(() => actions.listen(), [actions]); useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])',
    'const onTick = useEffectEvent(() => setCount(0)); useEffect(() => { const iv = setInterval(() => onTick(), 100); return () => clearInterval(iv) }, []); useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])',
    'function tick() { setCount(0) } useEffect(() => { const iv = setInterval(() => tick(), 100); return () => clearInterval(iv) }, []); useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])',
    'const start = () => { const iv = setInterval(() => setCount(0), 100); return () => clearInterval(iv) }; useEffect(start, []); useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])',
    'function reset() { setCount(0) } export { reset }; useEffect(() => { const id = setTimeout(() => update()) }, [count])',
  ])('reads captured state in %s', async body => {
    let code = COUNT + body.replace('update()', 'setCount(c => c + 1)')
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('c => c + 1', 'count + 1')])
  })

  it.each([
    'const tick = () => update(); useEffect(() => { const id = setInterval(tick, 1000); return () => clearInterval(id) }, [])',
    'const tick = () => update(); useEffect(() => { const id = setInterval(tick, 1000); return () => clearInterval(id) }, [tick])',
    'function tick() { update() } useEffect(() => { setInterval(() => tick(), 1000) }, [])',
    'function tick(): void; function tick(step?: number) { update() } setInterval(tick, 1000)',
    'const tick = function () { update() }; <button onClick={() => setTimeout(tick)} />',
    "const move = () => update(); const press = () => window.addEventListener('pointermove', move)",
    "const add = () => update(); useEffect(() => { socket.on('data', add); return () => socket.off('data', add) }, [add])",
    'const add = () => update(); fetch(url).then(add, log)',
    'const add = () => update(); const load = async () => { await save(); add() }',
    'const add = file => update(); const load = async () => { add(await read()) }',
    'const add = () => update(); const load = async () => { await save(); startTransition(add) }',
    'const add = () => update(); const load = async () => { add(); await save() }; startTransition(load)',
    'const add = () => update(); new Promise(async resolve => { await save(); add() })',
    'const add = () => update(); function all() { files.forEach(add) }',
    'const add = () => update(); function all() { for (const file of files) add() }',
    'const add = () => update(); function all() { while (more()) { if (ready) add?.() } }',
    'const add = () => update(); function all() { for (const file of files) startTransition(add) }',
    'const add = () => update(); const later = add as Handler; setTimeout(later)',
    'const add = () => update(); const run = () => add(); setTimeout(run)',
    'const add = useCallback(() => update(), [count]); useEffect(() => { setInterval(add, 1000) }, [add])',
    'const add = () => update(); const stable = useCallback(add, [])',
    'const add = () => update(); const stable = useCallback(() => add(), [other])',
    'const add = () => update(); const later = useCallback(debounce(add), [])',
    'const add = () => update(); const ref = useRef(add)',
    'const add = () => update(); const latest = useRef(add); latest.current = add',
    'const latest = useRef(); latest.current = () => update()',
    'const latest = useRef({}); latest.current.add = () => update()',
    'const add = () => update(); function pick() { last = add; run(add) }',
    'const add = () => { update(); queue.push(add) }; <button onClick={add} />',
    'const add = () => { send(() => update()) }; const run = () => add(); <button onClick={run} />',
    'const add = () => update(); const stable = useCallback(add, [add]); setInterval(stable, 1000)',
    'const add = () => update(); const stable = useCallback(add, [add]); function addTwo() { stable(); stable() }',
    'const add = () => update(); useEffect(() => { ref.current = add })',
    'const add = () => update(); useEffect(() => { add(); ref.current = () => add() }, [])',
    'const add = () => update(); useEffect(() => () => add(), [])',
    'const add = () => update(); new Promise(resolve => { reader.onload = add })',
    'function add(n) { if (n > 1) add(n - 1); update() }',
    'function add(n) { if (n > 1) more(n); update() } function more(n) { add(n - 1) }',
    'const step = () => { update(); requestAnimationFrame(step) }; useEffect(() => { requestAnimationFrame(step) }, [])',
    'function add() { update() } function addTwo() { add(); add() }',
    'function add() { update() } function addTwo() { add(); if (twice) { add() } }',
    'function add() { update() } function run() { add() } function addTwo() { add(); run() }',
    'function add() { update() } function restart() { setCount(0); add() }',
    'function add() { update() } async function restart() { setCount(0); await add() }',
    'function add() { update() } function restart() { setCount(0); if (more) return add() }',
    'function add() { update() } function restart() { setCount(c => c * 2); startTransition(() => add()) }',
    'function add() { update() } function restart() { startTransition(() => setCount(0)); add() }',
    'function add() { update() } function pick(key) { switch (key) { case 1: add(); add() } }',
    'function add() { update() } function run() { add() } function all() { run(); add() }',
    'const reset = () => setCount(0); <button onClick={() => { reset(); update() }} />',
    'const reset = useCallback(() => setCount(0), []); const clear = () => reset(); function restart() { clear(); update() }',
    'function reset() { setCount(0) } function restart() { reset(); if (more) update() }',
    'function reset() { setCount(0) } function restart() { reset(); startTransition(() => update()) }',
    'async function load() { setCount(0); await read() } function restart() { load(); update() }',
    'function reset() { setCount(0) } async function load() { await reset() } function restart() { load(); update() }',
    'function reset() { startTransition(() => setCount(0)) } function restart() { reset(); update() }',
    'function reset() { setCount(0) } function restart() { startTransition(reset); update() }',
    'function reset() { setCount(0) } function restart() { files.forEach(file => { if (file.ok) reset() }); update() }',
    'function reset() { setCount(0) } function clear() { files.forEach(reset) } function restart() { clear(); update() }',
    'function restart() { files.forEach(setCount); update() }',
    'const set = setCount; function restart() { set(0); update() }',
    'function reset() { setCount(0) } function restart() { startTransition(() => { setCount(c => c * 2); reset() }); update() }',
    'function double() { setCount(c => c * 2) } function restart() { double(); update() }',
    'function reset() { setCount(0) } function restart() { new Promise(reset); update() }',
    'function reset() { setCount(0); return true } function restart() { const done = reset(); update() }',
    'function reset() { setCount(0); return true } function restart() { if (reset()) log(); update() }',
    'const tick = useEffectEvent(() => update()); useEffect(() => { setInterval(() => tick(), 1000) }, [])',
    "const tick = React.useEffectEvent(() => update()); useEffect(() => { socket.on('data', tick) }, [])",
    'const add = () => update(); const tick = useEffectEvent(add); useEffect(() => store.subscribe(tick), [])',
    'const tick = useEffectEvent(() => update()); useEffect(() => { for (const file of files) tick() }, [])',
    'const tick = useEffectEvent(() => update()); useEffect(() => { socket.onmessage = () => tick() }, [])',
    'const tick = useEffectEvent(() => update()); useEffect(() => { for (const file of files) read(file).then(() => tick()) }, [])',
    'const tick = useEffectEvent(() => update()); useEffect(() => { const step = () => { tick(); requestAnimationFrame(step) }; step() }, [])',
    'const tick = useEffectEvent(() => update()); useEffect(() => { const later = () => { setTimeout(tick) }; const both = () => { later(); tick() }; setCount(0); both() }, [])',
    'const open = useEffectEvent(() => { socket.onmessage = () => update() }); useEffect(() => { setTimeout(open) }, [])',
    'const tick = useEffectEvent(() => update()); useEffect(() => { setCount(0); setTimeout(tick, 1000) }, [])',
    'const tick = useEffectEvent(() => update()); useEffect(() => { load().then(tick).finally(tick) }, [])',
    'const end = useEffectEvent(() => update()); const start = useEffectEvent(() => setCount(0)); useEffect(() => { const load = async () => { try { await read(); start() } finally { end() } }; load() }, [])',
    'const add = () => update(); const tick = useEffectEvent(() => add()); const both = () => { if (ready) tick(); else add() }; useEffect(() => { setTimeout(both) }, [])',
    'const tick = () => update(); useEffect(() => { const id = setTimeout(tick); return () => clearTimeout(id) }, [])',
    'const tick = () => update(); useEffect(() => { const id = setTimeout(tick); return () => clearTimeout(id) }, [other])',
    'const tick = () => update(); useEffect(() => { const a = setTimeout(tick, 1); const b = setTimeout(tick, 2); return () => { clearTimeout(a); clearTimeout(b) } }, [count])',
    'const tick = () => update(); useEffect(() => { tick(); const id = setTimeout(tick); return () => clearTimeout(id) }, [count])',
    'const tick = () => { update(); setTimeout(focus) }; useEffect(() => { const id = setTimeout(tick); return () => clearTimeout(id) }, [count])',
    'const tick = () => update(); useEffect(() => { const id = setTimeout(() => { tick(); setTimeout(focus) }); return () => clearTimeout(id) }, [count])',
    'const tick = function step() { update(); again(step) }; useEffect(() => { const id = setTimeout(tick); return () => clearTimeout(id) }, [count])',
    'const tick = () => update(); useEffect(() => { const id = setTimeout(tick); return () => clearTimeout(id) }, [count]); <button onClick={() => setTimeout(tick)} />',
  ])('follows the name of a function in %s', async body => {
    let code = COUNT + body.replace('update()', 'setCount(c => c + 1)')
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('c => c + 1', 'count + 1')])
  })

  it.each([
    ['count', 'c => c + 1', 'count + 1'],
    ['count', '(c => c + 1)', 'count + 1'],
    ['count', '(c => (record(c), c + 1))', '(record(count), count + 1)'],
    ['count', 'c => c + c', 'count + count'],
    ['count', 'count => count + 1', 'count + 1'],
    [
      'count',
      'prev => (prev as typeof prev) + 1',
      '(prev => (prev as typeof prev) + 1)(count)',
    ],
    [
      'form',
      'prev => copy<typeof prev.data>(prev.data)',
      '(prev => copy<typeof prev.data>(prev.data))(form)',
    ],
    ['count', 'prev => prev as typeof initial', 'count as typeof initial'],
    ['count', 'prev => typeof prev', 'typeof count'],
    [
      'items',
      'prev => prev.map(prev => prev as typeof prev)',
      'items.map(prev => prev as typeof prev)',
    ],
    ['handler', '_ => () => run()', '() => run()'],
    ['fn', '_ => { return () => run() }', '(_ => { return () => run() })(fn)'],
    [
      'fn',
      'function (x) { return function () { return 1 } }',
      '(function (x) { return function () { return 1 } })(fn)',
    ],
    ['fn', '_ => (opt ? () => 1 : () => 2)', 'opt ? () => 1 : () => 2'],
    ['fn', '_ => opt && (() => 1)', 'opt && (() => 1)'],
    ['fn', '_ => (log(), () => 1)', '(log(), () => 1)'],
    ['fn', '_ => (cache = () => 1)', 'cache = () => 1'],
    ['fn', '_ => class {}', 'class {}'],
    [
      'fn',
      '_ => { const f = () => run(); return f }',
      '(_ => { const f = () => run(); return f })(fn)',
    ],
    [
      'fn',
      '_ => { function f() { run() } return f }',
      '(_ => { function f() { run() } return f })(fn)',
    ],
    [
      'node',
      'cur => (cur === next() ? cur : next())',
      'node === next() ? node : next()',
    ],
    [
      'count',
      'function (c) { return arguments[0] + 1 }',
      '(function (c) { return arguments[0] + 1 })(count)',
    ],
    [
      'count',
      'function (c) { return [0].map(() => arguments[0])[0] }',
      '(function (c) { return [0].map(() => arguments[0])[0] })(count)',
    ],
    ['node', 'cur => (cur === el ? cur : other)', 'node === el ? node : other'],
    ['node', 'cur => (cur === el ? el : cur)', 'node === el ? el : node'],
    ['node', 'cur => (cur == el ? cur : el)', 'node == el ? node : el'],
    ['node', 'cur => (cur ? cur : el)', 'node ? node : el'],
    [
      'node',
      'cur => (cur.id === el.id ? cur : el)',
      'node.id === el.id ? node : el',
    ],
    ['items', 'prev => [...prev, item]', '[...items, item]'],
    ['form', 'f => ({ ...f, name })', '{ ...form, name }'],
    ['form', 'prev => ({ prev })', '{ prev: form }'],
    ['open', 'o => !o', '!open'],
    [
      'node',
      'prev => ({ ...prev, jsx: <prev.Icon /> })',
      '(prev => ({ ...prev, jsx: <prev.Icon /> }))(node)',
    ],
    ['node', 'Prev => <Prev />', '(Prev => <Prev />)(node)'],
    ['node', 'prev => <Icon data={prev} />', '<Icon data={node} />'],
    [
      'pos',
      '({ x, y }) => ({ x: x + 1, y })',
      '(({ x, y }) => ({ x: x + 1, y }))(pos)',
    ],
    [
      'items',
      'prev => { return prev.slice() }',
      '(prev => { return prev.slice() })(items)',
    ],
    [
      'count',
      'function (c) { return c + 1 }',
      '(function (c) { return c + 1 })(count)',
    ],
    ['count', 'c => ++c', '(c => ++c)(count)'],
    ['items', 'prev => prev.map(p => p.id)', 'items.map(p => p.id)'],
    [
      'items',
      'prev => prev.map(p => prev[p.id])',
      'items.map(p => items[p.id])',
    ],
    [
      'items',
      'prev => prev.map(prev => prev.id)',
      'items.map(prev => prev.id)',
    ],
    [
      'items',
      'prev => prev.map(items => prev[items])',
      '(prev => prev.map(items => prev[items]))(items)',
    ],
  ])(
    'applies the updater of %s written as %s',
    async (name, updater, replacement) => {
      let prefix = `const [${name}, set] = useState(); setTimeout(() => set(`
      let mutants = await listMutations(`${prefix}${updater}))`, {
        mutators: MUTATORS,
      })

      expect(mutants).toStrictEqual([`${prefix}${replacement}))`])
    },
  )

  it.each([
    "import { useState } from 'react'; const [count, setCount] = useState(0)",
    "import { useState as state } from 'react'; let [count, setCount] = state(0)",
    "import React from 'react'; const [count, setCount] = React.useState(0)",
    "import * as R from 'react'; const [count, setCount] = R.useState(0)",
    'const [count, setCount] = React.useState(0)',
    'const [count, setCount] = useState(0)',
  ])('recognizes %s through TypeScript wrappers', async declaration => {
    let code = `${declaration}; setTimeout(() => (setCount as Setter)((c => c + 1) as Updater))`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([
      code.replace('(c => c + 1) as Updater', 'count + 1'),
    ])
  })

  it('recognizes an aliased effect', async () => {
    let prefix = "import { useEffect as effect } from 'react'; "
    let code = `${prefix}${COUNT}effect(() => () => setCount(c => c + 1), [])`
    let mutants = await listMutations(code, { mutators: MUTATORS })
    expect(mutants).toStrictEqual([code.replace('c => c + 1', 'count + 1')])
  })

  it.each([
    'const [count, setCount] = useReducer(reduce, 0)',
    'const [count, setCount] = useAtom(atom)',
    'const [count, setCount] = useCustom()',
    'const [count, setCount] = useLocalStorage()',
    'const [count, setCount] = useOtherState()',
    'const [, setCount] = useState(0)',
    'const [{ count }, setCount] = useState(initial)',
    'const [setCount, count] = useState(0)',
    'const setCount = props.setCount',
    'let [count, setCount] = useState(0); count = 1',
    'let [count, setCount] = useState(0); setCount = setOther',
    "import { useState } from 'other'; const [count, setCount] = useState(0)",
    'let useState = other; const [count, setCount] = useState(0)',
  ])('ignores an unknown or reassigned pair in %s', async declaration => {
    let code = `${declaration}; setTimeout(() => setCount(c => c + 1))`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([])
  })

  it.each([
    'setCount()',
    'setCount(...args)',
    'setCount(increment)',
    'setCount(c => c + 1, extra)',
    'setCount(() => 1)',
    'setCount((c, step) => c + step)',
    'setCount(async c => c + 1)',
    'setCount(function* (c) { yield c + 1 })',
    'setCount(function (this: void) { return 0 })',
    'setCount(function (this: void, c) { return c + 1 })',
    'this.setState(c => c + 1)',
    'function run(count) { setCount(c => c + 1) }',
    'let count = 0; setCount(c => c + 1)',
    'function run(setCount) { setCount(c => c + 1) }',
  ])('does not propose a change for %s', async body => {
    let { mutants, skipped } = await listMutants({
      code: `${COUNT}setTimeout(() => { ${body} })`,
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toStrictEqual([])
  })

  it.each([
    '<button onClick={() => update()} />',
    'function increment() { update() }',
    'function increment() { update(); setCount(0) }',
    'function increment() { send(setCount); update() }',
    'function increment() { const reset = () => setCount(0); update() }',
    'function increment() { type Set = typeof setCount; update() }',
    'export { setCount }; update()',
    'function increment() { setCount(update()) }',
    'function reset() { setCount((setCount(0), update(), 1)) }',
    'function reset() { ready && setCount(0); update() }',
    'function pick(key) { if (key) { setCount(0) } else { update() } }',
    'function pick(key) { if (key === 1) setCount(0); else if (key === 2) update() }',
    'function pick(key) { key ? setCount(0) : update() }',
    'function pick(key) { if (key) { setCount(0); return } update() }',
    'function pick(key) { if (key) return setCount(0); update() }',
    'function pick(key) { switch (key) { case 0: setCount(0); break; case 1: update() } }',
    'function pick(key) { switch (key) { case 0: { setCount(0); break } case 1: { update() } } }',
    'async function increment() { await update() }',
    'async function increment() { update(); await save() }',
    'function increment() { async function nested() { await save() } update() }',
    'function increment() { for (let file of files) log(file); update() }',
    'function increment() { files.forEach(async file => { setCount(await read(file)) }); update() }',
    'function useCount() { const [count, setCount] = useState(0); return (<button onClick={() => update()} />) }',
    'function Counter() { const [count, setCount] = useState(0); return createElement("button", { onClick: () => update() }) }',
    'export default function () { const [count, setCount] = useState(0); return { add: () => update() } }',
    'function useCount() { const [count, setCount] = useState(0); const options = { add: () => update() }; return options }',
    'function useCount() { const [count, setCount] = useState(0); useEffect(() => update()); return count }',
    'useEffect(() => update(), [])',
    'useCallback(() => update(), [count])',
    'useMemo(() => () => update(), [other, (count as number)])',
    'useCallback(() => update())',
    'useImperativeHandle(ref, () => update())',
    'useMemo(() => new Chart({ onClick: () => update() }), [count])',
    'useCallback(debounce(() => update()), [count])',
    'const [timer] = useTimer(() => ({ run: () => update() }))',
    'new Widget(() => update())',
    'function Clock() { const [count, setCount] = useState(0); useMutation({ onSuccess: () => update() }) }',
    'thenNow(() => update())',
    'fns[key](() => update())',
    'for (let i = 0; i < 2; i++) { let handle = () => update() }',
    'items.map(item => <button onClick={() => update()} />)',
    'const rows = () => items.map(item => <button onClick={() => update()} />)',
    'tasks.run(() => update())',
    'lodash.map(files, () => update())',
    'Iterable.from(files, () => update())',
    'new Promise(resolve => { update(); resolve() })',
    'function load() { return new Promise(resolve => { update(); resolve() }) }',
    'function load() { return new Promise(async resolve => { update(); resolve() }) }',
    'async function load() { await new Promise(() => update()) }',
    'useEffect(() => { new Promise(() => update()) }, [])',
    'useEffect(() => { startTransition(() => update()) }, [])',
    'function add() { new Promise(() => startTransition(() => update())) }',
    'function add() { startTransition(async () => { await save() }); update() }',
    'const [, start] = useTransition(); function add() { start(() => update()) }',
    'function add() { flushSync(() => update()) }',
    'function add() { ReactDOM.unstable_batchedUpdates(() => update()) }',
    'const [open, setOpen] = useState(false); function show() { setOpen(() => { update(); return true }) }',
    'function add() { return () => update() }',
    'function add() { last = () => update() }',
    '<Downshift>{({ getButtonProps }) => <button {...getButtonProps({ onClick: () => update() })} />}</Downshift>',
    'const getButtonProps = ({ onClick }) => ({ onClick: callAll(onClick, () => update()) })',
    'Children.map(children, child => cloneElement(child, { onToggle: () => update() }))',
    '<Popover trigger={() => React.createElement("button", { onClick: () => update() })} />',
    'async function add() { update(); for await (let chunk of stream) { log(chunk) } }',
    'async function add() { for await (let chunk of read(update())) { log(chunk) } }',
    'useEffect(() => { (() => { update() })() }, [])',
    'const add = () => update(); <button onClick={add} />',
    'const add = () => update(); <button onClick={() => { if (ready) add() }} />',
    'const add = () => update(); items.map(item => <Row key={item} onAdd={add} />)',
    'const row = () => <button onClick={() => update()} />; items.map(row)',
    'const add = useCallback(() => update(), [count]); <button onClick={add} />',
    'const add = () => update(); const stable = useCallback(add, [add]); <button onClick={stable} />',
    'const add = () => update(); useEffect(() => { add() }, [])',
    'const add = () => update(); useEffect(add, [])',
    'const add = () => update(); new Promise(add)',
    'const add = () => update(); startTransition(add)',
    'const add = async () => { update(); await save() }; startTransition(() => { add() })',
    'useEffect(() => { const add = () => update(); add() }, [])',
    'function add() { update() } export { add }',
    'function add() { update() } type Add = typeof add',
    'function add() { update() } function pick(key) { if (key) add(); else add() }',
    'function add() { update() } function pick(key) { if (key) { setCount(0); return } add() }',
    'function add() { update() } function pick(key) { switch (key) { case 0: setCount(0); break; case 1: add() } }',
    'function add() { update() } function pick() { add(); setCount(0) }',
    'function reset() { setCount(0) } function pick() { update(); reset() }',
    'function reset() { setCount(0) } function pick(key) { if (key) reset(); else update() }',
    'function reset() { setCount(0) } function pick(key) { if (key) files.forEach(reset); else update() }',
    'function reset() { setCount(0) } function pick() { files.forEach(async file => { await save(file); reset() }); update() }',
    'function reset() { setCount(0) } function pick(key) { if (key === 1) { reset() } if (key === 2) { update() } }',
    'function reset() { setCount(0) } function pick(key) { switch (key) { case 0: reset(); break; case 1: update() } }',
    'function later() { setTimeout(() => setCount(0)) } function pick() { later(); update() }',
    'async function load() { await read(); setCount(0) } function pick() { load(); update() }',
    'async function load() { setCount(await read()) } function pick() { load(); update() }',
    'function load() { startTransition(async () => { await read(); setCount(0) }) } function pick() { load(); update() }',
    'function clear() { setOther(0) } function pick() { clear(); update() }',
    'function add() { update() } function pick() { log(); ready = add; add() }',
    'function add() { update() } function pick(key) { (key ? add : log)() }',
    'function add() { update() } async function pick() { add(); await save() }',
    'const add = () => { update(); last = add }; <button onClick={add} />',
    'const props = {}; props.onClick = () => update()',
    'const add = () => update(); const later = useCallback(debounce(add), [add])',
    'const tick = useEffectEvent(() => update()); useEffect(() => { tick() }, [])',
    'const tick = useEffectEvent(() => update()); useEffect(() => { setTimeout(() => tick(), 1000) }, [])',
    'const tick = useEffectEvent(() => update()); const run = () => tick(); useEffect(() => { setTimeout(run) }, [])',
    'const tick = useEffectEvent(() => update()); useEffect(() => { fetch(url).then(tick) }, [])',
    'const tick = useEffectEvent(() => update()); useEffect(() => { const load = async () => { await save(); tick() }; load() }, [])',
  ])('skips a fresh read in %s', async body => {
    let { mutants, skipped } = await listMutants({
      code: COUNT + body.replace('update()', 'setCount(c => c + 1)'),
      filename: 'counter.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      {
        reason:
          'the updater runs before the next render, while count still holds the latest state',
        rule: 'react/fresh-state',
        category: 'equivalent',
        heuristic: true,
        by: null,
      },
    ])
  })

  it('accepts a return outside a function', async () => {
    let { mutants, skipped } = await listMutants({
      code: 'const [count, setCount] = useState(0); return () => setCount(c => c + 1)',
      filename: 'example.jsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/fresh-state' }])
  })

  it.each([
    'useEffect(() => { if (count === 0) return; const id = setTimeout(() => update(), 1000); return () => clearTimeout(id) }, [count])',
    'React.useLayoutEffect(() => { const frame = window.requestAnimationFrame(() => update()); return () => window.cancelAnimationFrame(frame) })',
    'useEffect(() => { const timer = window.setTimeout(() => startTransition(() => { update() }), delay); return () => window.clearTimeout(timer) }, [count, delay])',
    'useEffect(() => { if (running) { const id = setTimeout(() => update()) as unknown as number; return function () { clearTimeout(id) } } }, [running, (count as number)])',
    'useEffect(() => { if (paused) { return } else { const id = setTimeout(() => update()); return () => clearTimeout(id) } }, [count, paused])',
    'useEffect(() => { const id = setTimeout(() => update()); return () => { if (id) clearTimeout(id) } }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return () => id && clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(function tick() { update() }); return () => void clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return () => { ref.current = false; { clearTimeout(id) } } }, [count])',
    'useEffect(() => { const id = setTimeout(() => startTransition(async () => update())); return () => clearTimeout(id) }, [count])',
    'function reset() { setCount(0) } useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])',
    'export default function () { setCount(0) } useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])',
    'const reset = useCallback(() => setCount(0), []); useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count, reset])',
    'const reset = () => setCount(0); useEffect(() => { const id = setTimeout(() => { update(); reset() }); return () => clearTimeout(id) }, [count])',
    'const tick = () => update(); useEffect(() => { const id = setTimeout(tick, 1000); return () => clearTimeout(id) }, [count])',
    'function tick() { update() } useEffect(() => { const id = setTimeout(tick, 1000); return () => clearTimeout(id) }, [tick])',
    'function tick() { update() } useEffect(() => { const id = setTimeout(() => tick(), 1000); return () => clearTimeout(id) })',
    'const tick = useCallback(() => update(), [count]); useEffect(() => { const id = setTimeout(tick, 1000); return () => clearTimeout(id) }, [tick])',
    'const tick = () => update(); const run = () => tick(); useEffect(() => { const id = setTimeout(run, 1000); return () => clearTimeout(id) }, [run])',
    'const tick = () => update(); <button onClick={tick} />; useEffect(() => { const id = setTimeout(tick, 1000); return () => clearTimeout(id) }, [count])',
    'useEffect(() => { const tick = () => update(); const id = setTimeout(tick, 1000); return () => clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(() => new Promise(() => update())); return () => clearTimeout(id) }, [count])',
    'const [, start] = useTransition(); useEffect(() => { if (count === 0) return; const id = setTimeout(() => start(() => update()), 1000); return () => clearTimeout(id) }, [count])',
    'function reset() { setCount(0) } export { reset }; useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])',
    "function reset() { setCount(0) } declare module './other' { export { reset } } useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])",
    'function reset() { setCount(0) } @register(reset) class Box {} useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count])',
    'useEffect(() => { const id = setTimeout(() => update()); return () => clearTimeout(id) }, [count]); export { setCount }',
  ])('skips a timer that its effect renews in %s', async body => {
    let { mutants, skipped } = await listMutants({
      code: COUNT + body.replace('update()', 'setCount(c => c + 1)'),
      filename: 'counter.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      {
        rule: 'react/fresh-state',
        reason: RENEWED_REASON,
        category: 'equivalent',
        heuristic: true,
        by: null,
      },
    ])
  })

  it.each([
    'export { Countdown }',
    'export { Countdown as default }',
    'export type { Countdown as View }',
    "declare module './view' { export { Countdown } }",
  ])('skips the renewed timer of a component named in %s', async exported => {
    let { mutants, skipped } = await listMutants({
      code: `${COUNTDOWN}\n${exported}`,
      filename: 'countdown.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      { rule: 'react/fresh-state', reason: RENEWED_REASON, line: 4 },
    ])
  })

  it('keeps the timer of an exported component that no cleanup cancels', async () => {
    let { mutants, skipped } = await listMutants({
      code: `${COUNTDOWN.replace('return () => clearTimeout(id)', 'log(id)')}\nexport { Countdown }`,
      filename: 'countdown.tsx',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toMatchObject([{ replacement: 'count + 1', line: 4 }])
    expect(skipped).toStrictEqual([])
  })

  it.each([
    ['count', 'c => 0', '0'],
    ['items', '_prev => next', 'next'],
    ['count', '_ => arguments[0]', 'arguments[0]'],
    ['count', 'prev => 0 as typeof prev', '(prev => 0 as typeof prev)(count)'],
    ['count', 'c => { log(); return 0 }', '(c => { log(); return 0 })(count)'],
    [
      'count',
      'function (c) { return 0 }',
      '(function (c) { return 0 })(count)',
    ],
    [
      'count',
      'function (c) { return opt.arguments }',
      '(function (c) { return opt.arguments })(count)',
    ],
    [
      'count',
      'function (c) { return [0].map(function () { return arguments[0] })[0] }',
      '(function (c) { return [0].map(function () { return arguments[0] })[0] })(count)',
    ],
    [
      'count',
      'function (c) { type Args = typeof arguments; return 0 }',
      '(function (c) { type Args = typeof arguments; return 0 })(count)',
    ],
    [
      'count',
      'function (c) { return 0 as unknown as typeof arguments }',
      '(function (c) { return 0 as unknown as typeof arguments })(count)',
    ],
    [
      'fn',
      '_ => { let f = () => 1; f = null; return f }',
      '(_ => { let f = () => 1; f = null; return f })(fn)',
    ],
    [
      'fn',
      '_ => { const v = run(); return v }',
      '(_ => { const v = run(); return v })(fn)',
    ],
    ['node', 'cur => (cur === el ? cur : el)', 'node === el ? node : el'],
    ['node', 'cur => (el === cur ? cur : el)', 'el === node ? node : el'],
    ['node', 'cur => cur !== el ? el : cur', 'node !== el ? el : node'],
    [
      'node',
      'cur => ((el as Node) !== cur ? el : cur) as Node',
      '((el as Node) !== node ? el : node) as Node',
    ],
    [
      'node',
      'cur => (cur === ref.current ? cur : ref.current)',
      'node === ref.current ? node : ref.current',
    ],
    [
      'node',
      'cur => (cur === null ? cur : null)',
      'node === null ? node : null',
    ],
  ])(
    'skips an updater of %s that ignores the state: %s',
    async (name, updater, replacement) => {
      let { mutants, skipped } = await listMutants({
        code: `const [${name}, set] = useState(); setTimeout(() => set(${updater}))`,
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
      })

      expect(mutants).toStrictEqual([])
      expect(skipped).toMatchObject([
        {
          reason:
            'the updater returns the same value whatever state it receives',
          rule: 'react/ignored-previous',
          category: 'equivalent',
          heuristic: true,
          replacement,
          by: null,
        },
      ])
    },
  )

  it('prefers the ignored state to a fresh read in a click handler', async () => {
    let { mutants, skipped } = await listMutants({
      code: 'const [node, setNode] = useState(null); function attach(el) { setNode(cur => (cur === el ? cur : el)) }',
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([{ rule: 'react/ignored-previous' }])
  })

  it.each([
    ['_ => () => run()', '() => run()'],
    ['_ => { return () => run() }', '(_ => { return () => run() })(fn)'],
    ['f => () => f()', '() => fn()'],
    ['_ => attach', 'attach'],
  ])(
    'keeps the updater %s that returns a function in a click handler',
    async (updater, replacement) => {
      let { mutants, skipped } = await listMutants({
        code: `const [fn, setFn] = useState(); function attach() { setFn(${updater}) }`,
        plugins: { react },
        mutators: MUTATORS,
        skipped: true,
      })

      expect(mutants).toMatchObject([{ replacement }])
      expect(skipped).toStrictEqual([])
    },
  )

  it('mutates every updater after the first one in a click handler', async () => {
    let { mutants, skipped } = await listMutants({
      code: `${COUNT}function addThree() {
  setCount(c => c + 1)
  setCount(c => c + 1)
  setCount(c => c + 1)
}`,
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants.map(mutant => mutant.line)).toStrictEqual([3, 4])
    expect(skipped).toMatchObject([{ rule: 'react/fresh-state', line: 2 }])
  })

  it.each([
    'files.forEach(() => setCount(c => c * 2)); update()',
    'startTransition(() => setCount(c => c * 2)); update()',
    'flushSync(() => setCount(c => c * 2)); update()',
    '(() => { setCount(c => c * 2) })(); update()',
    '(async () => { await setCount(c => c * 2) })(); update()',
    'setCount(c => c * 2); (() => { update() })()',
  ])('mutates the last updater in %s', async body => {
    let { mutants } = await listMutants({
      code: `${COUNT}function add() { ${body.replace('update()', 'setCount(c => c + 1)')} }`,
      plugins: { react },
      mutators: MUTATORS,
    })

    expect(mutants.at(-1)).toMatchObject({ replacement: 'count + 1' })
  })

  it.each([
    'findLastIndex',
    'reduceRight',
    'findIndex',
    'findLast',
    'flatMap',
    'forEach',
    'filter',
    'reduce',
    'every',
    'find',
    'some',
    'map',
  ])('counts an update in a callback of %s as an earlier one', async method => {
    let code = `${COUNT}function add() { files.${method}(() => setCount(0)); setCount(c => c + 1) }`
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual([code.replace('c => c + 1', 'count + 1')])
  })

  it.each([
    'if (more) setCount(c => c * 2); else update()',
    'if (more) { setCount(c => c * 2); return } update()',
    'more ? setCount(c => c * 2) : update()',
    'switch (key) { case 1: setCount(c => c * 2); break; case 2: update() }',
  ])('skips updaters that exclude each other in %s', async body => {
    let { mutants, skipped } = await listMutants({
      code: `${COUNT}function add() { ${body.replace('update()', 'setCount(c => c + 1)')} }`,
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })

    expect(mutants).toStrictEqual([])
    expect(skipped).toMatchObject([
      { rule: 'react/fresh-state', replacement: 'count * 2' },
      { rule: 'react/fresh-state', replacement: 'count + 1' },
    ])
  })

  it('counts a surrounding value update only after its arguments', async () => {
    let { mutants, skipped } = await listMutants({
      code: `${COUNT}function increment() {
  setCount((
    setCount(c => c + 1),
    setCount(c => c + 2),
    0
  ))
  setCount(c => c + 3)
}
function another() { setCount(c => c + 4) }`,
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })
    expect(mutants).toMatchObject([{ replacement: 'count + 3' }])
    expect(skipped?.map(skip => [skip.line, skip.rule])).toStrictEqual([
      [3, 'react/fresh-state'],
      [4, 'react/fresh-state'],
      [9, 'react/fresh-state'],
    ])
  })

  it('tracks setters of different state variables independently', async () => {
    let { mutants, skipped } = await listMutants({
      code: `${COUNT}const [total, setTotal] = useState(0)
function increment() {
  setCount(0)
  setCount(c => c + 1)
  setTotal(t => t + 2)
}`,
      plugins: { react },
      mutators: MUTATORS,
      skipped: true,
    })
    expect(mutants).toMatchObject([{ replacement: 'count + 1' }])
    expect(skipped).toMatchObject([{ rule: 'react/fresh-state', line: 5 }])
  })

  it.each([
    'for (let file of files) { updates }',
    'setTimeout(() => { updates })',
  ])('still mutates both updaters in %s', async body => {
    let code =
      COUNT +
      body.replace('updates', 'setCount(c => c + 1); setCount(c => c + 2)')
    let mutants = await listMutations(code, { mutators: MUTATORS })

    expect(mutants).toStrictEqual(
      [
        code.replace('c => c + 1', 'count + 1'),
        code.replace('c => c + 2', 'count + 2'),
      ].toSorted(),
    )
  })

  it.each(['counter.jsx', 'counter.tsx'])(
    'places a change in %s',
    async filename => {
      let { mutants } = await listMutants({
        code: `${COUNT}<button onClick={() => setTimeout(() => setCount(c => c + 1))} />`,
        plugins: { react },
        mutators: MUTATORS,
        filename,
      })

      expect(mutants).toMatchObject([
        { replacement: 'count + 1', original: 'c => c + 1' },
      ])
    },
  )

  it.each([
    { returnsUndefined: false, preset: 'recommended' },
    { returnsUndefined: true, preset: 'strict' },
  ])(
    'keeps the arithmetic mutants in $preset',
    async ({ returnsUndefined, preset }) => {
      let { mutants, skipped } = await listMutants({
        filename: 'stopwatch.tsx',
        plugins: { react },
        mutators: MUTATORS,
        extends: [preset],
        code: STOPWATCH,
        skipped: true,
      })

      let changes = mutants.map(({ replacement, original }) => [
        original,
        replacement,
      ])
      expect(changes).toContainEqual(['s => s + 1', 'seconds + 1'])
      expect(changes).toContainEqual(['s + 1', 's - 1'])
      expect(changes).toContainEqual(['1', '2'])
      expect(
        changes.some(
          ([before, after]) => before === 's + 1' && after === 'undefined',
        ),
      ).toBe(returnsUndefined)
      expect(skipped).not.toContainEqual(
        expect.objectContaining({
          mutator: 'react/state-updater',
          rule: 'duplicate',
        }),
      )
    },
  )
})
