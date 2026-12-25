# Dialog

Own a small Vue wrapper around the native `dialog` element. The modal uses the browser's
top layer, inert background, native focus behavior, Escape cancellation, and dialog forms.
The scoped nested selectors contain editing points for your application's visual design.

This source package is experimental and unpublished:

```sh
node tools/commands/lib/build.ts npm/lib/dialog
vize lib --registry /path/to/vize/npm/lib/dialog pull dialog --with-examples
```

```vue
<Dialog v-model:open="open" label="Edit profile">
  <form method="dialog">
    <label>Name <input name="name"></label>
    <button type="submit" value="saved">Save</button>
  </form>
</Dialog>
```

Import `Dialog` from your local `components/dialog/dialog.vue`. Use `mode="non-modal"` when
the page should remain interactive, `prevent-escape` to prevent native cancellation, and
`close-on-backdrop` to opt into outside-pointer dismissal. A `cancel` listener can also call
`preventDefault`. The default slot exposes `close(returnValue?)` for explicit close controls.
Native form submission closes the dialog and its return value is emitted by `close`.

Native attributes and undeclared listeners are forwarded explicitly through `$attrs`.
The `label` prop supplies an accessible name; `aria-labelledby` can additionally associate
a visible heading. The component starts closed; an initially open model opens after mounting,
so server rendering does not require a DOM. Native controls determine the first focus target.
Unmounting closes the top layer and releases its scoped backdrop listener.

The optional example includes its Art and Musea `play`, including open, edit, native submit,
and focus restoration. Run `pnpm --dir npm/lib/dialog check` and `pnpm --dir npm/lib/dialog test`
for inference and native Chromium behavior, including keyboard and inert background checks.
