<script lang="ts">
  let { slot, color }: { slot: string; color?: string } = $props();
</script>

<span class="meal-slot-label" class:colored={!!color} style:--meal-color={color}>{slot}</span>

<style>
  .colored::before {
    content: '';
    display: inline-block;
    width: .55em;
    height: .55em;
    margin-inline-end: .35em;
    border-radius: 50%;
    background: var(--meal-color);
    vertical-align: .1em;
    print-color-adjust: exact;
  }
</style>
