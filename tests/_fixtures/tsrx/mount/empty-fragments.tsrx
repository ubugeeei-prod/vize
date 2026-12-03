export function EmptyFragments({ items, label }: { items: string[]; label: string }) @{
	<main>
		@for (const item of items; key item) {
			<p>{item}</p>
		} @empty {
			<><p class="empty">{label}</p><span>{label.length}</span></>
		}
		<aside>{label}</aside>
	</main>
}

export function EmptyComponents({ items, label }: { items: string[]; label: string }) @{
	<main>
		@for (const item of items; key item) {
			<p>{item}</p>
		} @empty {
			<><Badge text={label} /><Badge text="waiting" /></>
		}
		<aside>{label}</aside>
	</main>
}

function Badge({ text }: { text: string }) @{
	<b>{text}</b>
}

export function EmptyConditional({ items, alternate, label }: { items: string[]; alternate: boolean; label: string }) @{
	<main>
		@for (const item of items; key item) {
			<p>{item}</p>
		} @empty {
			@if (alternate) {
				<p>{label}</p>
			} @else {
				<b>{label}</b>
			}
		}
	</main>
}

export function EmptyText({ items, label }: { items: string[]; label: string }) @{
	<main>
		@for (const item of items; key item) {
			<p>{item}</p>
		} @empty {
			<>waiting: {label}</>
		}
	</main>
}
