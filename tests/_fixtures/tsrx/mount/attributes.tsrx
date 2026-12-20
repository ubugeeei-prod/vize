export function Field({ name, value, disabled, tone }: {
	name: string;
	value: string;
	disabled: boolean;
	tone: string;
}) @{
	const id = `field-${name}`;

	<div class={tone} data-name={name}>
		<label for={id}>{name}</label>
		<input required data-enabled data-empty="" id={id} type="text" value={value} disabled={disabled} />
		<output aria-live="polite" title={value.length > 3 ? 'long' : undefined}>{value}</output>
	</div>
}

export function Caption({ label, extra }: { label: string; extra: object }) @{
	<div style="color: r&#101;d" style={extra} title="Tom &amp; Jerry" data-named="&CounterClockwiseContourIntegral;" data-value="&quot;hi&quot; &lt;x&gt; &amp;lt; &#33; &#x1F600;" data-lines='one
    two'>
		Fish &amp; chips &lt;3 &#33; &#x1F600; &amp;lt; &copy; &CounterClockwiseContourIntegral; {label}
	</div>
}
