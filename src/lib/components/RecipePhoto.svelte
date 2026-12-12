<script lang="ts">
  import { isUploadedRecipePhoto } from '$lib/client/recipe-photo-cache';

  let { source, cached, online, save, thumbnail = false }: {
    source: string;
    cached?: ArrayBuffer;
    online: boolean;
    save?: (source: string, image: Blob) => Promise<void>;
    thumbnail?: boolean;
  } = $props();
  let downloaded = $state<{ source: string; image: Blob }>();
  let objectUrl = $state('');
  let failed = $state(false);
  let failedThumbnail = $state('');
  const uploaded = $derived(isUploadedRecipePhoto(source));
  const image = $derived(cached ? new Blob([cached], { type: 'image/jpeg' }) : downloaded?.source === source ? downloaded.image : undefined);

  $effect(() => {
    const url = source;
    if (!uploaded || cached || !online || thumbnail) return;
    const controller = new AbortController();
    failed = false;
    void fetch(url, { cache: 'no-store', redirect: 'error', signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error('Photo unavailable.');
      const photo = await response.blob();
      if (photo.type !== 'image/jpeg' || !photo.size || photo.size > 262144) throw new Error('Photo unavailable.');
      if (controller.signal.aborted) return;
      downloaded = { source: url, image: photo };
      await save?.(url, photo);
    }).catch(() => { if (!controller.signal.aborted) failed = true; });
    return () => controller.abort();
  });

  $effect(() => {
    if (!image) { objectUrl = ''; return; }
    const url = URL.createObjectURL(image);
    objectUrl = url;
    return () => URL.revokeObjectURL(url);
  });
</script>

{#if thumbnail}
  {@const address = objectUrl || source}
  {#if (objectUrl || online) && failedThumbnail !== address}
    <img class="meal-thumbnail" src={address} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={() => failedThumbnail = address} />
  {/if}
{:else if !uploaded || objectUrl}
  <img class="detail-image" src={uploaded ? objectUrl : source} alt="" referrerpolicy="no-referrer" />
{:else if !online}
  <small>Open this photo while online to save it for offline viewing.</small>
{:else if failed}
  <small>Photo unavailable.</small>
{/if}
