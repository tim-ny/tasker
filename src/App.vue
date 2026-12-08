<script setup lang="ts">
import { RouterView } from "vue-router";
</script>

<template>
  <!-- UApp provides Nuxt UI's toast / tooltip / modal providers. -->
  <UApp :toaster="{ position: 'top-center' }">
    <RouterView />
  </UApp>
</template>
