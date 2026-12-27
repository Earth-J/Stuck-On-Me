import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    target: ['es2020', 'safari15'],
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/three/build/three.core')) return 'three-core'
          if (id.includes('/three/build/three.module')) return 'three-render'
        },
      },
    },
  },
})
