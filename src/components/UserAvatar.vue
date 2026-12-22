<script setup lang="ts">
import { computed } from 'vue'
import { initialsOf } from '../lib/user'

// Avatar redondo: la foto si existe; si no, las iniciales sobre un fondo de color.
// El tamaño y el cuerpo de letra los pone quien lo usa con `class`
// (p. ej. class="h-9 w-9 text-xs"): Vue lo aplica a la raíz que se pinte.
const props = withDefaults(
  defineProps<{
    src?: string | null
    /** Nombre visible: es el alt de la foto y de él salen las iniciales. */
    name: string
    /** Alt distinto del nombre (null para no ponerlo). */
    alt?: string | null
    /** Iniciales ya calculadas, cuando no valen las que salen de `name`. */
    initials?: string
    tone?: 'emerald' | 'stone'
  }>(),
  { src: null, tone: 'emerald' },
)

const TONES = {
  emerald: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400',
  stone: 'bg-stone-200 text-stone-600 dark:bg-stone-700 dark:text-stone-300',
} as const

const imgAlt = computed(() => (props.alt === undefined ? props.name : props.alt))
const text = computed(() => props.initials ?? initialsOf(props.name))
</script>

<template>
  <img
    v-if="src"
    loading="lazy"
    decoding="async"
    :src="src"
    :alt="imgAlt ?? undefined"
    class="rounded-full object-cover"
    referrerpolicy="no-referrer"
  />
  <span v-else class="flex items-center justify-center rounded-full font-semibold" :class="TONES[tone]">
    {{ text }}
  </span>
</template>
