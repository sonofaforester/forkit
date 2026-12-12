<script lang="ts">
  let { metric, disabled = false, change }: { metric: boolean; disabled?: boolean; change: (metric: boolean) => Promise<boolean> } = $props();

  async function toggle(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    if (!await change(input.checked)) input.checked = metric;
  }
</script>

<label class="check-label touch-check"><input type="checkbox" checked={metric} {disabled} onchange={toggle} /> Show metric amounts</label>
