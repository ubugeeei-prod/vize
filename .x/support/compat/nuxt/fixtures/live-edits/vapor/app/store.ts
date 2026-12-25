import { ref } from "vue";

// Both renderers read and write this; two copies of Vue would not share it.
export const store = ref(0);
