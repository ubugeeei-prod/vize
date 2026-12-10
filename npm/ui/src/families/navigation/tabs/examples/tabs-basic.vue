<!-- Product tabs with manual keyboard activation and a disabled tab. -->
<script setup lang="ts">
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from "../tabs.ts";
</script>

<template>
  <p>Use the arrow keys to move between tabs, then press Enter or Space to show a panel.</p>
  <TabsRoot default-value="overview" activation-mode="manual">
    <TabsList aria-label="Product sections">
      <TabsTrigger value="overview">Overview</TabsTrigger>
      <TabsTrigger value="specs">Specifications</TabsTrigger>
      <TabsTrigger value="reviews" disabled>Reviews</TabsTrigger>
    </TabsList>
    <TabsContent value="overview">A lightweight jacket for everyday wear.</TabsContent>
    <TabsContent value="specs">Water resistant, 320 g, machine washable.</TabsContent>
    <TabsContent value="reviews">Reviews are coming soon.</TabsContent>
  </TabsRoot>
</template>
