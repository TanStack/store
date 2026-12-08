<script lang="ts">
  import { useSelector } from '../src/index.svelte.js'
  import Child from './MountWriteChild.test.svelte'
  import { mountWriteStore as store } from './mountWriteStore.js'

  const value = useSelector(store, (state) => state.value)
</script>

<!-- A child's effects run before its parent's, so this write lands before
     the parent's subscription exists. -->
<Child write={() => store.setState(() => ({ value: 'written on mount' }))} />

<p>Value: {value.current}</p>
