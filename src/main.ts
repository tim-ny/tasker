import { createApp } from 'vue'
import { createPinia } from 'pinia'
// Nuxt UI standalone Vue plugin: injects the runtime theme (color palette
// `--ui-color-*`, components, icons, head) that Nuxt would wire in a Nuxt app.
import ui from '@nuxt/ui/vue-plugin'

import './assets/main.css'
import App from './App.vue'
import router from './router'
import { registerServiceWorker } from './lib/pwa'

const app = createApp(App)

app.use(createPinia())
app.use(router)
app.use(ui)

app.mount('#app')
registerServiceWorker()
