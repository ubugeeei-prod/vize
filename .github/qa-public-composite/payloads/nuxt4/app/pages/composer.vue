<script setup>
let { locale } = useI18n({
  useScope: "local",
  messages: { en: { welcome: "local welcome" } },
}), count = 7;
const translated = $t("welcome");
</script>
<template><p id="composer-result">{{ translated }}|{{ locale }}|{{ count }}</p></template>
