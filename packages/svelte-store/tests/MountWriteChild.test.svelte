<script lang="ts">
  import { mountWriteStore as store } from './mountWriteStore.js'

  $effect(() => store.setState(() => ({ value: 'written on mount' })))
</script>
