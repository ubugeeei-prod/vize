<script setup>
const { [$t("composerField")]: selected } = useI18n({
  useScope: "local",
  messages: { en: { composerField: "locale" } },
});
</script>
<template><p id="computed-result">{{ selected }}</p></template>
