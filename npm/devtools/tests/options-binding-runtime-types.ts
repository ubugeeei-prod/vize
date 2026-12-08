// Native SFC fixtures resolve Vue through this dependency owner at runtime too.
export type { ComponentOptions, ComponentPublicInstance } from "vue";
export type VueRuntime = typeof import("vue");
