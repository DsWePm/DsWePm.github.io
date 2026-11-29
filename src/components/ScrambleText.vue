<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { scramble } from '../composables/scramble'

const props = withDefaults(defineProps<{
  text: string
  as?: string
  trigger?: 'mount' | 'visible' | 'hover' | 'manual'
  duration?: number
  delay?: number
}>(), { as: 'span', trigger: 'visible', duration: 900, delay: 0 })

const shown = ref(props.trigger === 'hover' ? props.text : props.text.replace(/\S/gu, '░'))
const el = ref<HTMLElement>()
let cancel = () => {}
let timer: ReturnType<typeof setTimeout> | undefined
let io: IntersectionObserver | undefined

function stop() {
  clearTimeout(timer)
  cancel()
}

function play() {
  stop()
  timer = setTimeout(() => {
    cancel = scramble(props.text, (s) => (shown.value = s), props.duration)
  }, props.delay)
}
defineExpose({ play })

onMounted(() => {
  if (props.trigger === 'mount') play()
  if (props.trigger === 'visible' && el.value) {
    io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { play(); io?.disconnect() } }, { threshold: 0.4 })
    io.observe(el.value)
  }
})
watch(() => props.text, play)
onBeforeUnmount(() => { stop(); io?.disconnect() })
</script>

<template>
  <component :is="as" ref="el" :aria-label="text" @mouseenter="trigger === 'hover' && play()">
    <span class="layers" aria-hidden="true">
      <span :class="{ hidden: shown !== text }">{{ text }}</span>
      <span v-if="shown !== text" class="noise">{{ shown }}</span>
    </span>
  </component>
</template>

<style scoped>
/* The real text defines the space and wrap points for the heading. */
.layers {
  position: relative;
  display: inline-block;
  max-inline-size: 100%;
}
.hidden { visibility: hidden; }
.noise {
  position: absolute;
  inset: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
}
</style>
