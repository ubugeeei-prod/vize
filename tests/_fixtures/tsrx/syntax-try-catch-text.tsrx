export function Example({ cleanup }: { cleanup: string }) @{
	<div>@try { <i /> } @catch (err) { <b /> } @finally {cleanup}</div>
}
