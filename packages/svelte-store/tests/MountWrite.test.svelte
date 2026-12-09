<script lang="ts">
  import { useSelector } from '../src/index.svelte.js'
  import Child from './MountWriteChild.test.svelte'
  import {
    mountWriteSelector,
    mountWriteStore as store,
  } from './mountWriteStore.js'

  const value = useSelector(store, (state) =>
    mountWriteSelector.select(state.value),
  )
</script>

<!-- A child's effects run before its parent's, so this write lands before
     the parent's subscription exists. -->
<Child />

<p>Value: {value.current}</p>
