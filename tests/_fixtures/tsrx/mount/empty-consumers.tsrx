export function EmptyConsumers({ rows, label }: { rows: { id: number; text: string }[]; label: string }) @{
	<main>
		@for (const row of rows; key row.id) {
			<p>{row.text}</p>
		} @empty {
			<section title={label}>
				<svg><title>{label}</title><circle cx="1" cy="2" r="3" /></svg>
				<Badge text={label} />
				<p>{label.length}</p>
			</section>
		}
		<aside title={label}>{label}</aside>
	</main>
}

function Badge({ text }: { text: string }) @{
	<b>{text}</b>
}
