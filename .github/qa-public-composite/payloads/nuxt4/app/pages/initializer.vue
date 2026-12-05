<script setup>
const { locale, t: localT } = useI18n({
  useScope: "local",
  messages: { en: { localLabel: $t("welcome") } },
});
const translated = localT("localLabel");
</script>
<template><p id="initializer-result">{{ translated }}|{{ locale }}</p></template>
