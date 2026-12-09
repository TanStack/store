import { createStore } from '@tanstack/store'

export const mountWriteStore = createStore({ value: 'initial' })

export const mountWriteSelector = {
  select: (value: string) => value,
}
