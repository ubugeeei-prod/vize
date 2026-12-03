const { requireResultOutputs } = await import(process.argv[2]);
requireResultOutputs(JSON.parse(process.argv[3]), "source");
