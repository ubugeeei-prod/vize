<template>
  😀
  <div class="text-sm p-[16px] flex-grow flex" :class="tw('text-sm p-[16px] flex')">Card</div>
  <div :class="{ 'hover:flex-grow': active, 'p-[16px]': !active }" />
</template>
