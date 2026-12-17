// Stands in for the vize Node launcher and reports how it was started.
process.stdout.write(`node launcher: ${process.argv.slice(2).join(" ")}`);
