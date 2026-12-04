/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}

declare module '*.yaml' {
  const value: Record<string, any>
  export default value
}

declare module '*.bin?url' {
  const src: string
  export default src
}

declare module '*.mp4?url' {
  const src: string
  export default src
}
