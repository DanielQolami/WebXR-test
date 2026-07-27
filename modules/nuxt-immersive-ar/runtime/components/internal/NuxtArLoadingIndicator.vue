<script setup lang="ts">
interface Props {
  label: string;
  announce?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  announce: true,
});
</script>

<template>
  <div
    :class="$style.layer"
    :role="props.announce ? 'status' : undefined"
    :aria-live="props.announce ? 'polite' : undefined"
    :aria-label="props.announce ? props.label : undefined"
    data-nuxt-ar-loading
  >
    <span :class="$style.content">
      <span
        :class="$style.spinner"
        aria-hidden="true"
      />
      <span :aria-hidden="props.announce ? 'true' : undefined">
        {{ props.label }}
      </span>
    </span>
  </div>
</template>

<style module>
.layer {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: grid;
  place-items: center;
  padding: 1rem;
  pointer-events: none;
}

.content {
  display: inline-flex;
  align-items: center;
  gap: 0.7rem;
  max-width: min(100%, 28rem);
  padding: 0.72rem 0.9rem;
  border: 1px solid rgb(255 255 255 / 18%);
  border-radius: 999px;
  color: #f4fbff;
  background: rgb(5 14 24 / 86%);
  box-shadow: 0 14px 40px rgb(0 0 0 / 32%);
  font: 650 0.88rem/1.3 system-ui, sans-serif;
  text-align: center;
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

.spinner {
  flex: 0 0 auto;
  width: 1.2rem;
  height: 1.2rem;
  border: 0.18rem solid rgb(117 243 200 / 28%);
  border-top-color: #75f3c8;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(1turn);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spinner {
    animation: none;
  }
}
</style>
