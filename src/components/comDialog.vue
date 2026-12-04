<template>
  <Teleport to="#app">
    <Transition>
      <div
        v-if="show"
        class="absolute z-50 bg-[var(--ui-overlay)] flex items-center justify-center rounded-[var(--radius)] overflow-hidden"
        style="inset: var(--shadow-gap)"
        @click.self="close"
      >
        <div
          :style="{
            width,
            height
          }"
          class="dialog-content max-h-200"
        >
          <div class="flex items-center justify-between p-[10px_8px]">
            <div class="text-[16px] font-500 text-[var(--ui-fg)] pl-[12px]">
              {{ title }}
            </div>
            <div class="flex items-center">
              <slot name="close" />
              <div
                v-if="slotExist('close')"
                class="common-transparent group cursor-pointer w-7 h-7 rounded-lg flex items-center justify-center hover:!bg-[#e5484d]"
                @click="clear"
              >
                <X
                  class="stroke-current! text-[var(--ui-fg)] transition-colors group-hover:text-white"
                  :size="16"
                />
              </div>
            </div>
          </div>
          <div class="w-full h-[calc(100%-48px)]">
            <slot name="content" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { X } from '@lucide/vue'

interface ComDialogProps {
  isClose?: boolean
  title?: string
  width?: string
  height?: string
}

const show = defineModel<boolean>({ required: true })

const props = withDefaults(defineProps<ComDialogProps>(), {
  isClose: false,
  title: '',
  width: '480px',
  height: 'auto'
})

const emit = defineEmits(['close'])

const slots = useSlots()

const slotExist = (name: string): boolean => {
  return !slots[name]
}

const close = (): void => {
  if (props.isClose) return
  show.value = false
}

const clear = (): void => {
  show.value = false
  emit('close')
}
</script>

<style scoped lang="scss">
.v-enter-active,
.v-leave-active {
  transition: opacity 0.15s ease;
}

.v-enter-from,
.v-leave-to {
  opacity: 0;
}

.dialog-content {
  background: linear-gradient(180deg, var(--ui-panel-a), var(--ui-panel-b));
  border-radius: 14px;
  box-shadow:
    var(--ui-panel-shadow),
    0 0 0 1px var(--ui-window-border);
}
</style>
