import type { Plugin } from 'mootant'

import { forwardedRef as forwardedReference } from './mutators/forwarded-ref'
import { effectDependencies } from './mutators/effect-dependencies'
import { storeSubscription } from './mutators/store-subscription'
import { suspenseFallback } from './mutators/suspense-fallback'
import { controlledInput } from './mutators/controlled-input'
import { contextProvider } from './mutators/context-provider'
import { elementRemount } from './mutators/element-remount'
import { errorBoundary } from './mutators/error-boundary'
import { stateSnapshot } from './mutators/state-snapshot'
import { childrenSlot } from './mutators/children-slot'
import { pendingState } from './mutators/pending-state'
import { derivedState } from './mutators/derived-state'
import { leakedRender } from './mutators/leaked-render'
import { stateUpdater } from './mutators/state-updater'
import { eventHandler } from './mutators/event-handler'
import { effectEvent } from './mutators/effect-event'
import { elementKey } from './mutators/element-key'
import { flushSync } from './mutators/flush-sync'
import { useId } from './mutators/use-id'

/**
 * Mutators for React code. Both presets use relative ids so they work under any
 * namespace the plugin is registered with.
 */
export let react: Plugin = {
  skipRules: {
    'stable-dependencies': { category: 'equivalent', heuristic: true },
    'no-suspending-child': { category: 'equivalent', heuristic: true },
    'conditional-fallback': { category: 'subsumed', heuristic: false },
    'single-use-fallback': { category: 'subsumed', heuristic: true },
    'no-throwing-child': { category: 'equivalent', heuristic: true },
    'stateless-element': { category: 'equivalent', heuristic: true },
    'idempotent-effect': { category: 'equivalent', heuristic: true },
    'dependency-removals': { category: 'subsumed', heuristic: true },
    'index-derived-key': { category: 'equivalent', heuristic: true },
    'same-render-calls': { category: 'equivalent', heuristic: true },
    'own-changes-only': { category: 'equivalent', heuristic: true },
    'ignored-previous': { category: 'equivalent', heuristic: true },
    'empty-subscribe': { category: 'equivalent', heuristic: true },
    'single-use-class': { category: 'subsumed', heuristic: true },
    'local-subscribe': { category: 'subsumed', heuristic: true },
    'self-comparison': { category: 'subsumed', heuristic: true },
    'constant-list': { category: 'equivalent', heuristic: true },
    'empty-handler': { category: 'equivalent', heuristic: true },
    'known-false': { category: 'equivalent', heuristic: false },
    'stable-reads': { category: 'equivalent', heuristic: true },
    'opaque-component': { category: 'noise', heuristic: true },
    'local-handler': { category: 'subsumed', heuristic: true },
    'fresh-state': { category: 'equivalent', heuristic: true },
    'endless-render': { category: 'timeout', heuristic: true },
    'index-key': { category: 'equivalent', heuristic: false },
    'equal-keys': { category: 'subsumed', heuristic: true },
  },
  presets: {
    recommended: {
      mutators: {
        './effect-dependencies': 'on',
        './store-subscription': 'on',
        './suspense-fallback': 'on',
        './controlled-input': 'on',
        './context-provider': 'on',
        './error-boundary': 'on',
        './state-snapshot': 'on',
        './forwarded-ref': 'on',
        './children-slot': 'on',
        './pending-state': 'on',
        './leaked-render': 'on',
        './state-updater': 'on',
        './event-handler': 'on',
        './effect-event': 'on',
        './element-key': 'on',
        './flush-sync': 'on',
      },
      description: 'Low-noise mutators for React hooks and JSX.',
    },
    strict: {
      mutators: {
        './element-key': ['on', { components: 'all' }],
        './element-remount': 'on',
        './derived-state': 'on',
        './use-id': 'on',
      },
      description:
        'Recommended mutators plus derived state, keys on imported list components, remounts and shared ids.',
      extends: ['./recommended'],
    },
  },
  mutators: {
    'effect-dependencies': effectDependencies,
    'store-subscription': storeSubscription,
    'suspense-fallback': suspenseFallback,
    'controlled-input': controlledInput,
    'forwarded-ref': forwardedReference,
    'context-provider': contextProvider,
    'element-remount': elementRemount,
    'error-boundary': errorBoundary,
    'state-snapshot': stateSnapshot,
    'children-slot': childrenSlot,
    'pending-state': pendingState,
    'leaked-render': leakedRender,
    'derived-state': derivedState,
    'state-updater': stateUpdater,
    'event-handler': eventHandler,
    'effect-event': effectEvent,
    'element-key': elementKey,
    'flush-sync': flushSync,
    'use-id': useId,
  },
}
