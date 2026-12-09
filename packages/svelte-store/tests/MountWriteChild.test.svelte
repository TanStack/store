<script lang="ts">
  const props: { write: () => void } = $props()

  $effect(() => props.write())
</script>
