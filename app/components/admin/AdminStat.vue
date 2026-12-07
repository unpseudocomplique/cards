<script setup lang="ts">
/** One headline number of the admin area. */
defineProps<{
  label: string
  value: string | number
  detail?: string
  icon?: string
}>()
</script>

<template>
  <UCard :ui="{ body: 'p-4 sm:p-4' }">
    <div class="flex items-center gap-1.5 text-xs font-medium text-muted">
      <UIcon
        v-if="icon"
        :name="icon"
        class="size-4 shrink-0"
      />
      <span class="truncate">{{ label }}</span>
    </div>
    <p class="mt-1 text-2xl font-semibold tabular-nums text-highlighted">
      {{ value }}
    </p>
    <p
      v-if="detail"
      class="mt-0.5 truncate text-xs text-dimmed"
    >
      {{ detail }}
    </p>
  </UCard>
</template>
